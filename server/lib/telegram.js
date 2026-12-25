// Telegram Bot API client + long-polling loop (getUpdates).
// Polling is used instead of a webhook so the app works without a public URL.
import { setTimeout as delay } from 'node:timers/promises';
import { mapTelegramUpdate, isImageMime, extensionForMime } from './map.js';

export const TELEGRAM_API = 'https://api.telegram.org';

export class TelegramError extends Error {
  constructor(message, { code = null, description = '' } = {}) {
    super(message);
    this.name = 'TelegramError';
    this.code = code;
    this.description = description;
  }
}

/**
 * Call a Bot API method. `params` is either a plain object (sent as JSON)
 * or a FormData instance (sent as multipart).
 */
export async function tgApi(fetchImpl, token, method, params = {}, { signal, timeoutMs = 30000 } = {}) {
  const isForm = typeof FormData !== 'undefined' && params instanceof FormData;
  let res;
  try {
    res = await fetchImpl(`${TELEGRAM_API}/bot${token}/${method}`, {
      method: 'POST',
      headers: isForm ? undefined : { 'content-type': 'application/json' },
      body: isForm ? params : JSON.stringify(params),
      signal: signal ?? AbortSignal.timeout(timeoutMs)
    });
  } catch (err) {
    if (err?.name === 'AbortError') {
      const aborted = new TelegramError('Telegram request was cancelled.');
      aborted.aborted = true;
      throw aborted;
    }
    if (err?.name === 'TimeoutError') {
      throw new TelegramError('Telegram did not answer in time. Check your internet connection and try again.');
    }
    throw new TelegramError('Could not reach Telegram. Check your internet connection and try again.');
  }

  let data = null;
  try {
    data = await res.json();
  } catch {
    /* non-JSON response */
  }
  if (!data || data.ok !== true) {
    throw new TelegramError(`Telegram: ${data?.description || `request failed (HTTP ${res.status})`}`, {
      code: data?.error_code ?? res.status,
      description: data?.description || ''
    });
  }
  return data.result;
}

function sleep(ms, signal) {
  return delay(ms, undefined, { signal }).catch(() => {});
}

export class TelegramService {
  constructor({ store, uploadsDir, saveUpload, fetchImpl = fetch, onStored = null, pollTimeoutSeconds = 25, retryDelayMs = 4000 }) {
    this.store = store;
    this.uploadsDir = uploadsDir;
    this.saveUpload = saveUpload;
    this.fetchImpl = fetchImpl;
    this.onStored = onStored;
    this.pollTimeoutSeconds = pollTimeoutSeconds;
    this.retryDelayMs = retryDelayMs;

    this.generation = 0;
    this.running = false;
    this.controller = null;
    this.lastError = null;
    this.lastSyncAt = null;
  }

  token() {
    return this.store.getSetting('telegram_bot_token', 'TELEGRAM_BOT_TOKEN').trim();
  }

  isPolling() {
    return this.running;
  }

  getLastError() {
    return this.lastError;
  }

  getLastSyncAt() {
    return this.lastSyncAt;
  }

  /** Validate a bot token with getMe, save it, and start polling. */
  async connect(rawToken) {
    const token = String(rawToken || '').trim();
    if (!/^\d{6,}:[A-Za-z0-9_-]{20,}$/.test(token)) {
      throw new TelegramError(
        'That does not look like a bot token. It should look like 123456789:AAE... — copy it from @BotFather.'
      );
    }
    const me = await tgApi(this.fetchImpl, token, 'getMe', {}, { timeoutMs: 15000 });

    // getUpdates only works when no webhook is set on the bot.
    try {
      await tgApi(this.fetchImpl, token, 'deleteWebhook', { drop_pending_updates: false }, { timeoutMs: 15000 });
    } catch {
      /* polling will report the conflict if a webhook is still active */
    }

    this.store.setSetting('telegram_bot_token', token);
    this.store.setSetting('telegram_bot_username', me.username || '');
    this.store.setSetting('telegram_update_offset', '0');
    this.lastError = null;
    this.start();
    return { id: me.id, username: me.username || null, firstName: me.first_name || null };
  }

  disconnect() {
    this.stop();
    this.store.setSetting('telegram_bot_token', '');
    this.store.setSetting('telegram_bot_username', '');
    this.store.setSetting('telegram_update_offset', '');
    this.lastError = null;
    this.lastSyncAt = null;
  }

  start() {
    this.stop();
    if (!this.token()) return;
    const gen = ++this.generation;
    this.controller = new AbortController();
    this.loop(gen).catch(() => {});
  }

  stop() {
    this.generation += 1;
    if (this.controller) {
      try {
        this.controller.abort();
      } catch {
        /* ignore */
      }
    }
    this.controller = null;
    this.running = false;
  }

  async loop(gen) {
    this.running = true;
    try {
      while (gen === this.generation) {
        const token = this.token();
        if (!token) break;

        const offsetRaw = this.store.getSetting('telegram_update_offset', null);
        const offset = offsetRaw && Number(offsetRaw) > 0 ? Number(offsetRaw) : undefined;

        const params = { timeout: this.pollTimeoutSeconds, allowed_updates: ['message'] };
        if (offset) params.offset = offset;

        let updates;
        try {
          const signal = AbortSignal.any([
            this.controller.signal,
            AbortSignal.timeout((this.pollTimeoutSeconds + 10) * 1000)
          ]);
          updates = await tgApi(this.fetchImpl, token, 'getUpdates', params, { signal });
        } catch (err) {
          if (gen !== this.generation) break;
          if (err.code === 409) {
            this.lastError = 'Telegram says a webhook is set for this bot, so polling cannot receive updates. Remove the webhook in @BotFather (/deletewebhook) and reconnect.';
          } else {
            this.lastError = err.message || 'Telegram polling failed.';
          }
          await sleep(this.retryDelayMs, this.controller.signal);
          continue;
        }
        if (gen !== this.generation) break;

        this.lastError = null;
        this.lastSyncAt = new Date().toISOString();

        for (const update of Array.isArray(updates) ? updates : []) {
          if (typeof update.update_id === 'number') {
            this.store.setSetting('telegram_update_offset', String(update.update_id + 1));
          }
          try {
            await this.handleUpdate(update);
          } catch (err) {
            console.warn('[telegram] could not process update:', err.message);
          }
        }
      }
    } finally {
      if (gen === this.generation) this.running = false;
    }
  }

  async handleUpdate(update) {
    const mapped = mapTelegramUpdate(update);
    if (!mapped) return null;

    let attachment = mapped.message.attachment ? { ...mapped.message.attachment, url: null } : null;
    if (attachment?.fileId) {
      try {
        const downloaded = await this.downloadFile(attachment);
        attachment = { ...attachment, ...downloaded };
      } catch (err) {
        // Keep the message even if the file could not be downloaded.
        console.warn('[telegram] file download failed:', err.message);
      }
    }

    const result = this.store.upsertIncomingMessage({
      ...mapped,
      message: { ...mapped.message, attachment }
    });
    if (!result.duplicate && this.onStored) this.onStored(result);
    return result;
  }

  async downloadFile(attachment) {
    const token = this.token();
    if (!token) throw new TelegramError('Telegram bot token is not set.');
    const file = await tgApi(this.fetchImpl, token, 'getFile', { file_id: attachment.fileId }, { timeoutMs: 15000 });
    if (!file?.file_path) throw new TelegramError('Telegram did not return a file path.');

    let res;
    try {
      res = await this.fetchImpl(`${TELEGRAM_API}/file/bot${token}/${file.file_path}`, {
        signal: AbortSignal.timeout(60000)
      });
    } catch {
      throw new TelegramError('Could not download the file from Telegram.');
    }
    if (!res.ok) throw new TelegramError(`Telegram file download failed (HTTP ${res.status}).`);
    const buffer = Buffer.from(await res.arrayBuffer());
    const mime = attachment.mimeType || 'application/octet-stream';
    const saved = this.saveUpload(this.uploadsDir, buffer, mime, attachment.fileName || file.file_path);
    return { url: saved.url, size: buffer.length };
  }

  /** Send a text message, photo or document to a Telegram chat. */
  async sendMessage({ chatId, text, file = null }) {
    const token = this.token();
    if (!token) throw new TelegramError('Connect a Telegram bot first.', { code: 'telegram_not_connected' });

    let result;
    if (file) {
      const isImage = isImageMime(file.mimetype);
      const form = new FormData();
      form.append('chat_id', String(chatId));
      if (text) form.append('caption', text.slice(0, 1024));
      form.append(
        isImage ? 'photo' : 'document',
        new Blob([file.buffer], { type: file.mimetype || 'application/octet-stream' }),
        file.originalname || (isImage ? `photo.${extensionForMime(file.mimetype)}` : 'file')
      );
      result = await tgApi(this.fetchImpl, token, isImage ? 'sendPhoto' : 'sendDocument', form, { timeoutMs: 60000 });
    } else {
      result = await tgApi(this.fetchImpl, token, 'sendMessage', { chat_id: chatId, text }, { timeoutMs: 20000 });
    }
    return { messageId: result?.message_id != null ? String(result.message_id) : null };
  }
}
