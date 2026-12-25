// OneInbox HTTP server: API routes, WhatsApp webhook, uploads, and the built web UI.
import express from 'express';
import multer from 'multer';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createStore } from './store.js';
import { createDemoInbox } from './lib/demo.js';
import { TelegramService, TelegramError } from './lib/telegram.js';
import { WhatsAppService, WhatsAppError, WA_WINDOW_CLOSED_TEXT, verifyWhatsAppSignature } from './lib/whatsapp.js';
import { mapWhatsAppWebhook, waWindowState, isImageMime, extensionForMime } from './lib/map.js';

const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
const MAX_TEXT_CHARS = 4096;
const PUBLIC_DEMO_TEXT = 'This is the public demo. Demo mode stays on and account setup is turned off here.';

function envFlag(name) {
  return ['1', 'true', 'yes', 'on'].includes(String(process.env[name] || '').trim().toLowerCase());
}

function safeEqual(a, b) {
  const left = Buffer.from(String(a), 'utf8');
  const right = Buffer.from(String(b), 'utf8');
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

/** Write a received or outgoing file into the local uploads folder with a safe random name. */
export function saveUpload(uploadsDir, buffer, mime, originalName = '') {
  fs.mkdirSync(uploadsDir, { recursive: true });
  const fromMime = extensionForMime(mime, '');
  const ext = fromMime !== 'bin' ? fromMime : extensionForMime('', originalName);
  const storedName = `${crypto.randomUUID()}.${ext}`;
  fs.writeFileSync(path.join(uploadsDir, storedName), buffer);
  return { url: `/uploads/${storedName}`, fileName: storedName, name: originalName || storedName };
}

export function createApp({ rootDir, dataDir, startPoller = true, fetchImpl = fetch, publicDemo = envFlag('PUBLIC_DEMO') } = {}) {
  const uploadsDir = path.join(dataDir, 'uploads');
  const store = createStore(path.join(dataDir, 'oneinbox.db'));
  const demoInbox = createDemoInbox();
  const demoAssetsDir = path.join(rootDir, 'server', 'assets', 'demo');
  const distDir = path.join(rootDir, 'dist');

  const whatsapp = new WhatsAppService({ store, uploadsDir, saveUpload, fetchImpl });
  const realtime = new Set();

  const telegram = new TelegramService({
    store,
    uploadsDir,
    saveUpload,
    fetchImpl,
    onStored: () => {
      for (const res of realtime) res.write('event: update\ndata: {}\n\n');
    }
  });

  const app = express();
  app.disable('x-powered-by');

  app.use(
    express.json({
      limit: '3mb',
      verify: (req, _res, buf) => {
        req.rawBody = buf;
      }
    })
  );

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 }
  });

  /* ----------------------------- helpers ----------------------------- */

  // Public demo: demo mode is locked on, and account setup and the webhook are refused.
  const demoEnabled = () => publicDemo || store.getSetting('demo_enabled', null) !== '0';

  function refuseInPublicDemo(_req, res) {
    return res.status(403).json({ error: PUBLIC_DEMO_TEXT, code: 'public_demo' });
  }

  function buildState() {
    const tgToken = store.getSetting('telegram_bot_token', 'TELEGRAM_BOT_TOKEN').trim();
    const wa = whatsapp.config();
    return {
      demo: { enabled: demoEnabled(), publicDemo },
      connections: {
        telegram: {
          configured: Boolean(tgToken),
          username: store.getSetting('telegram_bot_username', null).trim() || null,
          polling: telegram.isPolling(),
          lastError: telegram.getLastError(),
          lastSyncAt: telegram.getLastSyncAt()
        },
        whatsapp: {
          configured: Boolean(wa.phoneNumberId && wa.accessToken),
          displayPhoneNumber: wa.displayPhoneNumber || null,
          verifiedName: wa.verifiedName || null,
          verifyToken: wa.verifyToken || null,
          appSecretSet: Boolean(wa.appSecret),
          apiVersion: wa.apiVersion,
          webhookPath: '/webhook/whatsapp',
          lastError: whatsapp.getLastError()
        }
      }
    };
  }

  function collectChats(query = '') {
    const real = store.listChats(query);
    const demo = demoEnabled() ? demoInbox.list(query) : [];
    return [...real, ...demo].sort(
      (a, b) => Date.parse(b.lastMessage?.createdAt || 0) - Date.parse(a.lastMessage?.createdAt || 0)
    );
  }

  function loadConversation(rawId) {
    const id = String(rawId ?? '');
    if (id.startsWith('demo-')) {
      if (!demoEnabled()) return null;
      const chat = demoInbox.get(id);
      if (!chat) return null;
      return {
        chat: {
          id: chat.id,
          platform: chat.platform,
          name: chat.name,
          username: chat.username,
          unreadCount: chat.unreadCount,
          demo: true,
          window: chat.platform === 'whatsapp' ? demoInbox.windowState(chat.id) : null
        },
        messages: demoInbox.getMessages(chat.id)
      };
    }
    if (!/^\d+$/.test(id)) return null;
    const chat = store.getChat(Number(id));
    if (!chat) return null;
    return {
      chat: {
        id: chat.id,
        platform: chat.platform,
        name: chat.name,
        username: chat.username || null,
        unreadCount: chat.unread_count,
        demo: false,
        window: chat.platform === 'whatsapp' ? waWindowState(chat.last_inbound_at) : null
      },
      messages: store.listMessages(chat.id)
    };
  }

  function localAttachmentFromUpload(file) {
    const mime = file.mimetype || 'application/octet-stream';
    const saved = saveUpload(uploadsDir, file.buffer, mime, file.originalname || '');
    return {
      type: isImageMime(mime) ? 'image' : 'file',
      url: saved.url,
      fileName: file.originalname || saved.fileName,
      mimeType: mime,
      size: file.size ?? file.buffer.length
    };
  }

  /** Store incoming WhatsApp webhook messages and kick off media downloads in the background. */
  function ingestWhatsAppPayload(payload) {
    const cfg = whatsapp.config();
    const events = mapWhatsAppWebhook(payload, { phoneNumberId: cfg.phoneNumberId || undefined });
    const results = [];
    for (const ev of events) {
      const att = ev.message.attachment;
      const stored = store.upsertIncomingMessage({
        ...ev,
        message: { ...ev.message, attachment: att ? { ...att, url: null } : null }
      });
      results.push(stored);
      if (!stored.duplicate && att?.mediaId) {
        const messageId = stored.messageId;
        whatsapp
          .downloadIncomingMedia({ messageId, mediaId: att.mediaId, fileName: att.fileName, mimeType: att.mimeType })
          .then((saved) =>
            store.updateMessageAttachment(messageId, {
              url: saved.url,
              size: saved.size,
              mimeType: saved.mimeType
            })
          )
          .catch((err) => {
            whatsapp.lastError = `Could not download WhatsApp media: ${err.message}`;
          });
      }
    }
    return results;
  }

  /* ----------------------------- health + state ----------------------------- */

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, name: 'OneInbox', publicDemo, time: new Date().toISOString() });
  });

  app.get('/api/state', (_req, res) => {
    res.json(buildState());
  });

  // Lightweight change signal for the UI so new messages show up without a page refresh.
  app.get('/api/events', (req, res) => {
    res.set({
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive'
    });
    res.flushHeaders?.();
    res.write('event: hello\ndata: {}\n\n');
    realtime.add(res);
    const keepAlive = setInterval(() => res.write(': keep-alive\n\n'), 25000);
    req.on('close', () => {
      clearInterval(keepAlive);
      realtime.delete(res);
    });
  });

  /* ----------------------------- chats ----------------------------- */

  app.get('/api/chats', (req, res) => {
    const filter = ['all', 'whatsapp', 'telegram', 'unread'].includes(req.query.filter) ? req.query.filter : 'all';
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const all = collectChats(q);
    const counts = {
      all: all.length,
      whatsapp: all.filter((c) => c.platform === 'whatsapp').length,
      telegram: all.filter((c) => c.platform === 'telegram').length,
      unread: all.filter((c) => c.unreadCount > 0).length
    };
    const chats = all
      .filter((c) => {
        if (filter === 'all') return true;
        if (filter === 'unread') return c.unreadCount > 0;
        return c.platform === filter;
      })
      .map(({ lastInboundAt, ...rest }) => rest);
    res.json({ chats, counts });
  });

  app.get('/api/chats/:id/messages', (req, res) => {
    const conversation = loadConversation(req.params.id);
    if (!conversation) return res.status(404).json({ error: 'Chat not found.', code: 'not_found' });
    res.json(conversation);
  });

  app.post('/api/chats/:id/read', (req, res) => {
    const id = String(req.params.id);
    if (id.startsWith('demo-')) {
      const chat = demoInbox.get(id);
      if (!chat || !demoEnabled()) return res.status(404).json({ error: 'Chat not found.' });
      demoInbox.markRead(id);
      return res.json({ ok: true });
    }
    if (!/^\d+$/.test(id)) return res.status(404).json({ error: 'Chat not found.' });
    store.markRead(Number(id));
    res.json({ ok: true });
  });

  app.post('/api/chats/:id/messages', upload.single('file'), async (req, res) => {
    const conversation = loadConversation(req.params.id);
    if (!conversation) return res.status(404).json({ error: 'Chat not found.', code: 'not_found' });

    const text = String(req.body?.text ?? '').trim();
    const file = req.file || null;
    if (!text && !file) {
      return res.status(400).json({ error: 'Write a message or attach a file first.', code: 'empty' });
    }
    if (text.length > MAX_TEXT_CHARS) {
      return res.status(400).json({ error: `Messages can be at most ${MAX_TEXT_CHARS} characters.`, code: 'too_long' });
    }

    const { chat } = conversation;

    /* ---- Demo chat: store the reply locally, never send it anywhere ---- */
    if (chat.demo) {
      if (chat.platform === 'whatsapp') {
        const win = demoInbox.windowState(chat.id);
        if (!win?.isOpen) {
          return res.status(409).json({ code: 'whatsapp_window_closed', error: WA_WINDOW_CLOSED_TEXT, window: win });
        }
      }
      let attached = null;
      if (file) {
        const local = localAttachmentFromUpload(file);
        attached = { type: local.type, url: local.url, name: local.fileName, mime: local.mimeType, size: local.size };
      }
      const message = demoInbox.addOutgoing(chat.id, { text, attachment: attached });
      return res.json({ message, simulated: true });
    }

    /* ---- Telegram ---- */
    if (chat.platform === 'telegram') {
      const row = store.getChat(chat.id);
      try {
        const sent = await telegram.sendMessage({ chatId: row.external_chat_id, text, file });
        const attachment = file ? localAttachmentFromUpload(file) : null;
        const message = store.addOutgoingMessage(chat.id, {
          platformMessageId: sent.messageId,
          senderName: 'You',
          text,
          attachment
        });
        return res.json({ message });
      } catch (err) {
        if (err instanceof TelegramError) {
          let message = err.message;
          if (err.code === 401) {
            message = 'Telegram rejected the bot token. Reconnect your bot in Settings.';
          }
          const status = err.code === 'telegram_not_connected' ? 409 : 502;
          return res.status(status).json({ code: err.code === 'telegram_not_connected' ? err.code : 'telegram_send_failed', error: message });
        }
        throw err;
      }
    }

    /* ---- WhatsApp Cloud API ---- */
    const cfg = whatsapp.config();
    if (!cfg.phoneNumberId || !cfg.accessToken) {
      return res.status(409).json({
        code: 'whatsapp_not_connected',
        error: 'Connect WhatsApp first. Open Settings to add your Phone number ID and access token.'
      });
    }

    const win = waWindowState(store.getChat(chat.id).last_inbound_at);
    if (!win.isOpen) {
      return res.status(409).json({ code: 'whatsapp_window_closed', error: WA_WINDOW_CLOSED_TEXT, window: win });
    }

    try {
      const row = store.getChat(chat.id);
      const sent = await whatsapp.sendMessage({ to: row.external_chat_id, text, file });
      const attachment = file ? localAttachmentFromUpload(file) : null;
      const message = store.addOutgoingMessage(chat.id, {
        platformMessageId: sent.messageId,
        senderName: 'You',
        text,
        attachment
      });
      return res.json({ message });
    } catch (err) {
      if (err instanceof WhatsAppError) {
        const status = err.code === 'whatsapp_window_closed' ? 409 : err.code === 'whatsapp_not_connected' ? 409 : 502;
        const payload = { code: err.code || 'whatsapp_send_failed', error: err.userMessage || err.message };
        if (err.code === 'whatsapp_window_closed') {
          payload.window = { ...waWindowState(store.getChat(chat.id).last_inbound_at), isOpen: false };
        }
        return res.status(status).json(payload);
      }
      throw err;
    }
  });

  /* ----------------------------- settings: demo + connections ----------------------------- */

  app.post('/api/settings/demo', (req, res) => {
    if (publicDemo) return refuseInPublicDemo(req, res);
    if (typeof req.body?.enabled !== 'boolean') {
      return res.status(400).json({ error: 'Send { "enabled": true } or { "enabled": false }.' });
    }
    store.setSetting('demo_enabled', req.body.enabled ? '1' : '0');
    res.json({ state: buildState() });
  });

  app.post('/api/connect/telegram', async (req, res) => {
    if (publicDemo) return refuseInPublicDemo(req, res);
    try {
      const info = await telegram.connect(req.body?.token);
      if (!startPoller) telegram.stop();
      res.json({ state: buildState(), info });
    } catch (err) {
      if (err instanceof TelegramError) {
        let message = err.message;
        if (err.code === 401) message = 'Telegram rejected that token. Copy the full token from @BotFather and try again.';
        return res.status(400).json({ error: message, code: 'telegram_connect_failed' });
      }
      throw err;
    }
  });

  app.post('/api/disconnect/telegram', (req, res) => {
    if (publicDemo) return refuseInPublicDemo(req, res);
    telegram.disconnect();
    res.json({ state: buildState() });
  });

  app.post('/api/connect/whatsapp', async (req, res) => {
    if (publicDemo) return refuseInPublicDemo(req, res);
    try {
      const info = await whatsapp.connect(req.body || {});
      res.json({ state: buildState(), info });
    } catch (err) {
      if (err instanceof WhatsAppError) {
        return res.status(400).json({ error: err.userMessage || err.message, code: 'whatsapp_connect_failed' });
      }
      throw err;
    }
  });

  app.post('/api/disconnect/whatsapp', (req, res) => {
    if (publicDemo) return refuseInPublicDemo(req, res);
    whatsapp.disconnect();
    res.json({ state: buildState() });
  });

  /* ----------------------------- WhatsApp webhook ----------------------------- */

  app.get('/webhook/whatsapp', (req, res) => {
    if (publicDemo) return res.status(403).type('text/plain').send('This is the public demo. The WhatsApp webhook is off.');
    const mode = req.query['hub.mode'];
    const token = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];
    const cfg = whatsapp.config();
    if (mode === 'subscribe' && cfg.verifyToken && typeof token === 'string' && safeEqual(token, cfg.verifyToken)) {
      return res.status(200).type('text/plain').send(String(challenge ?? ''));
    }
    return res.status(403).type('text/plain').send('Webhook verification failed.');
  });

  app.post('/webhook/whatsapp', (req, res) => {
    if (publicDemo) return res.status(403).type('text/plain').send('This is the public demo. The WhatsApp webhook is off.');
    const cfg = whatsapp.config();
    if (cfg.appSecret) {
      const signature = req.get('x-hub-signature-256');
      if (!verifyWhatsAppSignature(req.rawBody, signature, cfg.appSecret)) {
        return res.status(401).json({ error: 'Invalid webhook signature.' });
      }
    }
    // Meta expects a quick 200. Store the messages, then return.
    try {
      ingestWhatsAppPayload(req.body);
    } catch (err) {
      console.warn('[whatsapp] webhook processing failed:', err.message);
    }
    res.status(200).type('text/plain').send('EVENT_RECEIVED');
  });

  /* ----------------------------- static files ----------------------------- */

  app.use(
    '/uploads',
    express.static(uploadsDir, {
      index: false,
      setHeaders: (res) => {
        // Never let an uploaded file run scripts on this origin.
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'; style-src 'unsafe-inline'");
      }
    })
  );

  app.use('/demo', express.static(demoAssetsDir, { index: false }));

  if (fs.existsSync(distDir)) {
    app.use(express.static(distDir, { index: false, maxAge: '1h' }));
  }

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API route not found.', code: 'not_found' });
  });

  // Single-page app fallback (anything that is not an API, webhook or file route).
  app.get(/^\/(?!api\/|webhook\/|uploads\/|demo\/).*/, (_req, res) => {
    const indexFile = path.join(distDir, 'index.html');
    if (fs.existsSync(indexFile)) return res.sendFile(indexFile);
    return res.status(503).json({ error: 'The web UI is not built yet. Run "npm run build" first.' });
  });

  /* ----------------------------- errors ----------------------------- */

  app.use((err, _req, res, next) => {
    if (res.headersSent) return next(err);
    if (err instanceof multer.MulterError) {
      const message =
        err.code === 'LIMIT_FILE_SIZE' ? 'That file is too large. The limit is 25 MB.' : 'The file upload failed.';
      return res.status(400).json({ error: message, code: 'upload_failed' });
    }
    if (err?.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'The request body is not valid JSON.', code: 'bad_json' });
    }
    console.error('[server] unhandled error:', err?.message || err);
    return res.status(500).json({ error: 'Something went wrong on the server.', code: 'internal_error' });
  });

  app.locals.store = store;
  app.locals.demoInbox = demoInbox;
  app.locals.telegram = telegram;
  app.locals.whatsapp = whatsapp;
  app.locals.ingestWhatsAppPayload = ingestWhatsAppPayload;
  app.locals.close = () => {
    telegram.stop();
    for (const res of realtime) {
      try {
        res.end();
      } catch {
        /* ignore */
      }
    }
    realtime.clear();
    store.close();
  };

  if (startPoller) telegram.start();

  return app;
}
