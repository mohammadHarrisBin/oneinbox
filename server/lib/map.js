// Pure helpers that turn Telegram updates and WhatsApp Cloud API webhooks
// into OneInbox's shared chat + message shape. No network or database access here,
// so everything in this file can be unit tested directly.

export const WA_WINDOW_MS = 24 * 60 * 60 * 1000;

const MIME_EXTENSIONS = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'application/pdf': 'pdf',
  'text/plain': 'txt',
  'audio/ogg': 'ogg',
  'audio/mpeg': 'mp3',
  'audio/mp4': 'm4a',
  'video/mp4': 'mp4',
  'video/3gpp': '3gp',
  'application/zip': 'zip',
  'application/msword': 'doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.ms-excel': 'xls',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx'
};

export function isImageMime(mime) {
  return typeof mime === 'string' && mime.startsWith('image/') && mime !== 'image/svg+xml';
}

export function extensionForMime(mime, originalName = '') {
  const fromName = /\.([A-Za-z0-9]{1,8})$/.exec(originalName || '');
  if (fromName) return fromName[1].toLowerCase();
  return MIME_EXTENSIONS[String(mime || '').toLowerCase()] || 'bin';
}

export function formatPhone(number) {
  const digits = String(number || '').replace(/\D/g, '');
  return digits ? `+${digits}` : '';
}

function shortId(id) {
  return String(id || 'media').replace(/[^A-Za-z0-9]/g, '').slice(-12) || 'media';
}

function toIsoFromSeconds(seconds, fallback = Date.now()) {
  const n = Number(seconds);
  return new Date(Number.isFinite(n) && n > 0 ? n * 1000 : fallback).toISOString();
}

/* ------------------------------------------------------------------ */
/* Telegram                                                            */
/* ------------------------------------------------------------------ */

export function telegramAttachment(message) {
  if (Array.isArray(message.photo) && message.photo.length > 0) {
    const largest = message.photo.reduce((best, item) => {
      const size = item.file_size ?? (item.width || 0) * (item.height || 0);
      const bestSize = best.file_size ?? (best.width || 0) * (best.height || 0);
      return size >= bestSize ? item : best;
    });
    return {
      type: 'image',
      fileId: largest.file_id,
      fileName: `photo-${message.message_id}.jpg`,
      mimeType: 'image/jpeg',
      size: largest.file_size ?? null
    };
  }
  if (message.sticker) {
    return {
      type: 'image',
      fileId: message.sticker.file_id,
      fileName: `sticker-${message.message_id}.webp`,
      mimeType: message.sticker.mime_type || 'image/webp',
      size: message.sticker.file_size ?? null
    };
  }
  if (message.document) {
    return {
      type: 'file',
      fileId: message.document.file_id,
      fileName: message.document.file_name || `document-${message.message_id}`,
      mimeType: message.document.mime_type || 'application/octet-stream',
      size: message.document.file_size ?? null
    };
  }
  if (message.video) {
    return {
      type: 'file',
      fileId: message.video.file_id,
      fileName: message.video.file_name || `video-${message.message_id}.mp4`,
      mimeType: message.video.mime_type || 'video/mp4',
      size: message.video.file_size ?? null
    };
  }
  if (message.voice) {
    return {
      type: 'file',
      fileId: message.voice.file_id,
      fileName: `voice-${message.message_id}.ogg`,
      mimeType: message.voice.mime_type || 'audio/ogg',
      size: message.voice.file_size ?? null
    };
  }
  if (message.audio) {
    return {
      type: 'file',
      fileId: message.audio.file_id,
      fileName: message.audio.file_name || message.audio.title || `audio-${message.message_id}.mp3`,
      mimeType: message.audio.mime_type || 'audio/mpeg',
      size: message.audio.file_size ?? null
    };
  }
  if (message.animation) {
    return {
      type: 'file',
      fileId: message.animation.file_id,
      fileName: message.animation.file_name || `animation-${message.message_id}.mp4`,
      mimeType: message.animation.mime_type || 'video/mp4',
      size: message.animation.file_size ?? null
    };
  }
  return null;
}

function personName(person) {
  if (!person) return '';
  const full = [person.first_name, person.last_name].filter(Boolean).join(' ').trim();
  return full || person.username || person.title || '';
}

/**
 * Map one Telegram Update (from getUpdates or a webhook) to OneInbox's shape.
 * Returns null for updates that are not incoming messages.
 */
export function mapTelegramUpdate(update) {
  const msg = update?.message;
  if (!msg || !msg.chat) return null;

  const chat = msg.chat;
  const isPrivate = chat.type === 'private';
  const chatName = isPrivate ? personName(chat) || personName(msg.from) || String(chat.id) : chat.title || String(chat.id);
  const senderName = personName(msg.sender_chat) || personName(msg.from) || (isPrivate ? chatName : chat.title || 'Unknown sender');

  const attachment = telegramAttachment(msg);
  const text = (msg.text ?? msg.caption ?? '').trim();
  if (!text && !attachment) return null;

  return {
    platform: 'telegram',
    updateId: update.update_id ?? null,
    chat: {
      externalId: String(chat.id),
      name: chatName,
      username: chat.username ? `@${chat.username}` : null,
      type: chat.type || 'private'
    },
    message: {
      platformMessageId: msg.message_id != null ? String(msg.message_id) : null,
      direction: 'in',
      senderName,
      text,
      attachment,
      createdAt: toIsoFromSeconds(msg.date)
    }
  };
}

/* ------------------------------------------------------------------ */
/* WhatsApp Cloud API                                                  */
/* ------------------------------------------------------------------ */

function whatsappLocationText(location) {
  if (!location) return '[Location]';
  const parts = [location.name, location.address].filter(Boolean).join(', ');
  const coords = location.latitude != null && location.longitude != null ? `${location.latitude}, ${location.longitude}` : '';
  return `[Location] ${parts || coords}`.trim();
}

function whatsappContent(m) {
  switch (m.type) {
    case 'text':
      return { text: m.text?.body ?? '', attachment: null };
    case 'image':
      return {
        text: m.image?.caption ?? '',
        attachment: {
          type: 'image',
          mediaId: m.image?.id ?? null,
          fileName: `image-${shortId(m.id)}.jpg`,
          mimeType: m.image?.mime_type || 'image/jpeg',
          size: m.image?.file_size ?? null
        }
      };
    case 'document':
      return {
        text: m.document?.caption ?? '',
        attachment: {
          type: 'file',
          mediaId: m.document?.id ?? null,
          fileName: m.document?.filename || `document-${shortId(m.id)}`,
          mimeType: m.document?.mime_type || 'application/octet-stream',
          size: m.document?.file_size ?? null
        }
      };
    case 'audio':
    case 'voice':
      return {
        text: '',
        attachment: {
          type: 'file',
          mediaId: m[m.type]?.id ?? null,
          fileName: `${m.type}-${shortId(m.id)}.ogg`,
          mimeType: m[m.type]?.mime_type || 'audio/ogg',
          size: m[m.type]?.file_size ?? null
        }
      };
    case 'video':
      return {
        text: m.video?.caption ?? '',
        attachment: {
          type: 'file',
          mediaId: m.video?.id ?? null,
          fileName: `video-${shortId(m.id)}.mp4`,
          mimeType: m.video?.mime_type || 'video/mp4',
          size: m.video?.file_size ?? null
        }
      };
    case 'sticker':
      return {
        text: '',
        attachment: {
          type: 'image',
          mediaId: m.sticker?.id ?? null,
          fileName: `sticker-${shortId(m.id)}.webp`,
          mimeType: m.sticker?.mime_type || 'image/webp',
          size: m.sticker?.file_size ?? null
        }
      };
    case 'location':
      return { text: whatsappLocationText(m.location), attachment: null };
    case 'contacts': {
      const names = (m.contacts || [])
        .map((c) => c?.name?.formatted_name || [c?.name?.first_name, c?.name?.last_name].filter(Boolean).join(' '))
        .filter(Boolean);
      return { text: `[Contact card] ${names.join(', ') || 'Shared contact'}`, attachment: null };
    }
    case 'button':
      return { text: m.button?.text || m.button?.payload || '[Button reply]', attachment: null };
    case 'interactive': {
      const reply = m.interactive?.button_reply || m.interactive?.list_reply;
      return { text: reply?.title || '[Interactive reply]', attachment: null };
    }
    case 'reaction':
      return { text: `Reacted with ${m.reaction?.emoji || '👍'}`, attachment: null };
    default:
      return { text: `[Unsupported WhatsApp message type: ${m.type || 'unknown'}]`, attachment: null };
  }
}

/**
 * Map a WhatsApp Cloud API webhook payload to a list of incoming messages.
 * Status callbacks and payloads for other phone numbers are skipped.
 */
export function mapWhatsAppWebhook(payload, { phoneNumberId } = {}) {
  const events = [];
  if (!payload || payload.object !== 'whatsapp_business_account') return events;
  const wantedPhoneId = phoneNumberId != null && String(phoneNumberId).trim() !== '' ? String(phoneNumberId).trim() : null;

  for (const entry of payload.entry || []) {
    for (const change of entry.changes || []) {
      if (change.field !== 'messages') continue;
      const value = change.value || {};
      const valuePhoneId = value.metadata?.phone_number_id != null ? String(value.metadata.phone_number_id) : null;
      if (wantedPhoneId && valuePhoneId && valuePhoneId !== wantedPhoneId) continue;

      const names = new Map();
      for (const contact of value.contacts || []) {
        if (contact?.wa_id != null) names.set(String(contact.wa_id), contact.profile?.name || null);
      }

      for (const m of value.messages || []) {
        if (!m || m.from == null) continue;
        const from = String(m.from);
        const contactName = names.get(from) || formatPhone(from);
        const content = whatsappContent(m);
        events.push({
          platform: 'whatsapp',
          chat: {
            externalId: from,
            name: contactName,
            username: formatPhone(from) || null
          },
          message: {
            platformMessageId: m.id != null ? String(m.id) : null,
            direction: 'in',
            senderName: contactName,
            text: content.text,
            attachment: content.attachment,
            createdAt: toIsoFromSeconds(m.timestamp)
          }
        });
      }
    }
  }
  return events;
}

/**
 * Meta's customer service window: free-form replies are allowed for 24 hours
 * after the customer's last inbound message. After that only approved templates work.
 */
export function waWindowState(lastInboundAt, now = Date.now()) {
  const last = lastInboundAt ? Date.parse(lastInboundAt) : NaN;
  if (!Number.isFinite(last)) {
    return { isOpen: false, expiresAt: null, msRemaining: 0, reason: 'no_inbound' };
  }
  const expires = last + WA_WINDOW_MS;
  const msRemaining = expires - now;
  return {
    isOpen: msRemaining > 0,
    expiresAt: new Date(expires).toISOString(),
    msRemaining: Math.max(0, msRemaining),
    reason: msRemaining > 0 ? 'open' : 'expired'
  };
}
