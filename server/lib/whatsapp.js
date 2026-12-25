// WhatsApp Cloud API (Meta) client. Official API only: graph.facebook.com.
// No whatsapp-web.js, no browser scraping, no unofficial gateways.
import crypto from 'node:crypto';
import { isImageMime } from './map.js';

export const GRAPH_BASE = 'https://graph.facebook.com';
export const DEFAULT_API_VERSION = 'v23.0';

export const WA_WINDOW_CLOSED_TEXT =
  "Meta's 24-hour reply window is closed for this chat. You can reply again after the customer sends you a new message. For messages outside this window, Meta only allows approved message templates.";

export class WhatsAppError extends Error {
  constructor(message, { code = null, status = null, userMessage = null } = {}) {
    super(message);
    this.name = 'WhatsAppError';
    this.code = code;
    this.status = status;
    this.userMessage = userMessage || message;
  }
}

/** Check Meta's X-Hub-Signature-256 header. Returns true when no app secret is configured. */
export function verifyWhatsAppSignature(rawBody, signatureHeader, appSecret) {
  if (!appSecret) return true;
  if (!rawBody || !signatureHeader) return false;
  const expected = 'sha256=' + crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex');
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(String(signatureHeader), 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export class WhatsAppService {
  constructor({ store, uploadsDir, saveUpload, fetchImpl = fetch }) {
    this.store = store;
    this.uploadsDir = uploadsDir;
    this.saveUpload = saveUpload;
    this.fetchImpl = fetchImpl;
    this.lastError = null;
  }

  config() {
    return {
      phoneNumberId: this.store.getSetting('whatsapp_phone_number_id', 'WHATSAPP_PHONE_NUMBER_ID').trim(),
      accessToken: this.store.getSetting('whatsapp_access_token', 'WHATSAPP_ACCESS_TOKEN').trim(),
      verifyToken: this.store.getSetting('whatsapp_verify_token', 'WHATSAPP_VERIFY_TOKEN').trim(),
      appSecret: this.store.getSetting('whatsapp_app_secret', 'WHATSAPP_APP_SECRET').trim(),
      displayPhoneNumber: this.store.getSetting('whatsapp_display_number', null).trim(),
      verifiedName: this.store.getSetting('whatsapp_verified_name', null).trim(),
      apiVersion: this.store.getSetting('whatsapp_api_version', null).trim() || DEFAULT_API_VERSION
    };
  }

  getLastError() {
    return this.lastError;
  }

  /** Low-level Graph API request. */
  async api(cfg, path, { method = 'GET', body = null, form = null, timeoutMs = 30000 } = {}) {
    const url = `${GRAPH_BASE}/${cfg.apiVersion}${path}`;
    let res;
    try {
      res = await this.fetchImpl(url, {
        method,
        headers: {
          authorization: `Bearer ${cfg.accessToken}`,
          ...(body ? { 'content-type': 'application/json' } : {})
        },
        body: body ? JSON.stringify(body) : form || undefined,
        signal: AbortSignal.timeout(timeoutMs)
      });
    } catch (err) {
      if (err?.name === 'TimeoutError') {
        throw new WhatsAppError('Meta did not answer in time. Check your internet connection and try again.', {
          code: 'network'
        });
      }
      throw new WhatsAppError('Could not reach Meta. Check your internet connection and try again.', {
        code: 'network'
      });
    }

    let data = null;
    try {
      data = await res.json();
    } catch {
      /* non-JSON response */
    }

    if (!res.ok || data?.error) {
      const e = data?.error || {};
      const err = new WhatsAppError(e.message || `Meta rejected the request (HTTP ${res.status}).`, {
        code: e.code ?? res.status,
        status: res.status,
        userMessage: e.message || `Meta rejected the request (HTTP ${res.status}).`
      });
      err.metaCode = e.code ?? null;
      err.subcode = e.error_subcode ?? null;
      err.fbTraceId = e.fbtrace_id ?? null;
      throw err;
    }
    return data;
  }

  /** Validate credentials with Meta, then save them in server-side storage. */
  async connect({ phoneNumberId, accessToken, verifyToken, appSecret }) {
    phoneNumberId = String(phoneNumberId || '').trim();
    accessToken = String(accessToken || '').trim();
    verifyToken = String(verifyToken || '').trim();
    appSecret = String(appSecret || '').trim();

    if (!/^\d{5,}$/.test(phoneNumberId)) {
      throw new WhatsAppError(
        'The Phone number ID should be a long number such as 106540352242922. You can find it in Meta → WhatsApp → API Setup.',
        { code: 'invalid_input' }
      );
    }
    if (!accessToken) {
      throw new WhatsAppError('Paste an access token from Meta → WhatsApp → API Setup.', { code: 'invalid_input' });
    }
    if (!verifyToken) {
      throw new WhatsAppError(
        'Add a verify token. It can be any short text you choose (letters and numbers). You will paste the same text into Meta.',
        { code: 'invalid_input' }
      );
    }
    if (!/^[A-Za-z0-9._-]{3,128}$/.test(verifyToken)) {
      throw new WhatsAppError('The verify token should be 3–128 characters: letters, numbers, dots, dashes or underscores.', {
        code: 'invalid_input'
      });
    }

    const candidate = { ...this.config(), phoneNumberId, accessToken, verifyToken, appSecret };
    let info;
    try {
      info = await this.api(candidate, `/${phoneNumberId}?fields=display_phone_number,verified_name`, {
        timeoutMs: 15000
      });
    } catch (err) {
      if (err.metaCode === 190) {
        throw new WhatsAppError('Meta rejected the access token. Copy a fresh token from Meta → WhatsApp → API Setup.', {
          code: 'whatsapp_token_invalid',
          status: err.status
        });
      }
      throw new WhatsAppError(`Meta could not verify these details: ${err.message}`, {
        code: 'whatsapp_verify_failed',
        status: err.status
      });
    }

    this.store.setSetting('whatsapp_phone_number_id', phoneNumberId);
    this.store.setSetting('whatsapp_access_token', accessToken);
    this.store.setSetting('whatsapp_verify_token', verifyToken);
    this.store.setSetting('whatsapp_app_secret', appSecret);
    this.store.setSetting('whatsapp_display_number', info?.display_phone_number || '');
    this.store.setSetting('whatsapp_verified_name', info?.verified_name || '');
    this.lastError = null;
    return { displayPhoneNumber: info?.display_phone_number || null, verifiedName: info?.verified_name || null };
  }

  disconnect() {
    this.store.setSetting('whatsapp_phone_number_id', '');
    this.store.setSetting('whatsapp_access_token', '');
    this.store.setSetting('whatsapp_verify_token', '');
    this.store.setSetting('whatsapp_app_secret', '');
    this.store.setSetting('whatsapp_display_number', '');
    this.store.setSetting('whatsapp_verified_name', '');
    this.lastError = null;
  }

  async uploadMedia(cfg, file) {
    const form = new FormData();
    form.append('messaging_product', 'whatsapp');
    form.append('type', file.mimetype || 'application/octet-stream');
    form.append(
      'file',
      new Blob([file.buffer], { type: file.mimetype || 'application/octet-stream' }),
      file.originalname || 'file'
    );
    const data = await this.api(cfg, `/${cfg.phoneNumberId}/media`, { method: 'POST', form, timeoutMs: 60000 });
    if (!data?.id) throw new WhatsAppError('Meta did not return a media ID for the upload.');
    return data.id;
  }

  /** Send text, image or document through the Cloud API messages endpoint. */
  async sendMessage({ to, text, file = null }) {
    const cfg = this.config();
    if (!cfg.phoneNumberId || !cfg.accessToken) {
      throw new WhatsAppError('Connect WhatsApp first. Open Settings to add your Phone number ID and access token.', {
        code: 'whatsapp_not_connected'
      });
    }

    try {
      let content;
      if (file) {
        const mediaId = await this.uploadMedia(cfg, file);
        if (isImageMime(file.mimetype)) {
          content = { type: 'image', image: { id: mediaId, ...(text ? { caption: text.slice(0, 1024) } : {}) } };
        } else {
          content = {
            type: 'document',
            document: {
              id: mediaId,
              filename: file.originalname || 'file',
              ...(text ? { caption: text.slice(0, 1024) } : {})
            }
          };
        }
      } else {
        content = { type: 'text', text: { body: text, preview_url: false } };
      }

      const data = await this.api(cfg, `/${cfg.phoneNumberId}/messages`, {
        method: 'POST',
        body: { messaging_product: 'whatsapp', recipient_type: 'individual', to: String(to), ...content },
        timeoutMs: 30000
      });
      this.lastError = null;
      return { messageId: data?.messages?.[0]?.id ?? null };
    } catch (err) {
      throw this.decorateSendError(err);
    }
  }

  decorateSendError(err) {
    if (err.code === 'whatsapp_not_connected' || err.code === 'whatsapp_window_closed') return err;
    const metaCode = err.metaCode;
    const message = String(err.message || '');

    if (metaCode === 131047 || /24 hours|re-engagement|re-engage/i.test(message)) {
      return new WhatsAppError(message, {
        code: 'whatsapp_window_closed',
        status: err.status,
        userMessage: WA_WINDOW_CLOSED_TEXT
      });
    }
    if (metaCode === 190) {
      return new WhatsAppError(message, {
        code: 'whatsapp_token_invalid',
        status: err.status,
        userMessage:
          'Meta rejected the access token. Generate a new token in Meta → WhatsApp → API Setup and update it in Settings.'
      });
    }
    if (metaCode === 131030) {
      return new WhatsAppError(message, {
        code: 'whatsapp_recipient_not_allowed',
        status: err.status,
        userMessage:
          'This number is not in the allowed recipient list of your Meta test number. Add it in Meta → WhatsApp → API Setup → "To" field.'
      });
    }
    return new WhatsAppError(message, {
      code: err.code || 'whatsapp_send_failed',
      status: err.status,
      userMessage: `Meta could not send the message: ${message}`
    });
  }

  /**
   * Download a media file that arrived by webhook. The webhook only carries a media ID;
   * Meta requires two calls (look up the URL, then download with the access token).
   */
  async downloadIncomingMedia({ messageId, mediaId, fileName, mimeType }) {
    const cfg = this.config();
    const meta = await this.api(cfg, `/${encodeURIComponent(mediaId)}`, { timeoutMs: 20000 });
    if (!meta?.url) throw new WhatsAppError('Meta did not return a download URL for the media.');
    const url = new URL(meta.url);
    if (url.protocol !== 'https:') throw new WhatsAppError('Meta returned an unsafe media URL.');

    let res;
    try {
      res = await this.fetchImpl(meta.url, {
        headers: { authorization: `Bearer ${cfg.accessToken}` },
        signal: AbortSignal.timeout(60000)
      });
    } catch {
      throw new WhatsAppError('Could not download the media file from Meta.');
    }
    if (!res.ok) throw new WhatsAppError(`Media download failed (HTTP ${res.status}).`);
    const buffer = Buffer.from(await res.arrayBuffer());
    const saved = this.saveUpload(this.uploadsDir, buffer, meta.mime_type || mimeType, fileName);
    return { url: saved.url, size: buffer.length, mimeType: meta.mime_type || mimeType };
  }
}
