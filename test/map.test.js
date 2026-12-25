import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  mapTelegramUpdate,
  mapWhatsAppWebhook,
  waWindowState,
  extensionForMime,
  isImageMime,
  formatPhone,
  WA_WINDOW_MS
} from '../server/lib/map.js';
import { verifyWhatsAppSignature, WhatsAppError } from '../server/lib/whatsapp.js';

/* ----------------------------- Telegram mapping ----------------------------- */

test('Telegram: private text message maps to the shared shape', () => {
  const mapped = mapTelegramUpdate({
    update_id: 501,
    message: {
      message_id: 77,
      date: 1766640000,
      chat: { id: 123456, type: 'private', first_name: 'Aarav', last_name: 'Mehta', username: 'aarav_mehta' },
      from: { id: 123456, first_name: 'Aarav', last_name: 'Mehta', username: 'aarav_mehta' },
      text: 'Hello from Telegram'
    }
  });

  assert.equal(mapped.platform, 'telegram');
  assert.equal(mapped.updateId, 501);
  assert.deepEqual(mapped.chat, {
    externalId: '123456',
    name: 'Aarav Mehta',
    username: '@aarav_mehta',
    type: 'private'
  });
  assert.equal(mapped.message.platformMessageId, '77');
  assert.equal(mapped.message.direction, 'in');
  assert.equal(mapped.message.senderName, 'Aarav Mehta');
  assert.equal(mapped.message.text, 'Hello from Telegram');
  assert.equal(mapped.message.attachment, null);
  assert.equal(mapped.message.createdAt, new Date(1766640000 * 1000).toISOString());
});

test('Telegram: group photo message picks the largest size and keeps the caption', () => {
  const mapped = mapTelegramUpdate({
    update_id: 502,
    message: {
      message_id: 88,
      date: 1766640100,
      chat: { id: -100123, type: 'supergroup', title: 'Weekend Hikers', username: 'weekend_hikers' },
      from: { id: 55, first_name: 'Priya', last_name: 'Nair' },
      caption: 'Sunrise from the ridge',
      photo: [
        { file_id: 'small', width: 90, height: 60, file_size: 1200 },
        { file_id: 'large', width: 1280, height: 960, file_size: 180000 },
        { file_id: 'medium', width: 320, height: 240, file_size: 15000 }
      ]
    }
  });

  assert.equal(mapped.chat.externalId, '-100123');
  assert.equal(mapped.chat.name, 'Weekend Hikers');
  assert.equal(mapped.chat.username, '@weekend_hikers');
  assert.equal(mapped.message.senderName, 'Priya Nair');
  assert.equal(mapped.message.text, 'Sunrise from the ridge');
  assert.deepEqual(mapped.message.attachment, {
    type: 'image',
    fileId: 'large',
    fileName: 'photo-88.jpg',
    mimeType: 'image/jpeg',
    size: 180000
  });
});

test('Telegram: document, voice and channel posts map sensibly; non-messages return null', () => {
  const doc = mapTelegramUpdate({
    update_id: 503,
    message: {
      message_id: 90,
      date: 1766640200,
      chat: { id: 7, type: 'private', first_name: 'Maya' },
      from: { id: 7, first_name: 'Maya' },
      document: { file_id: 'doc-1', file_name: 'price-list.pdf', mime_type: 'application/pdf', file_size: 4096 }
    }
  });
  assert.deepEqual(doc.message.attachment, {
    type: 'file',
    fileId: 'doc-1',
    fileName: 'price-list.pdf',
    mimeType: 'application/pdf',
    size: 4096
  });
  assert.equal(doc.message.text, '');

  const voice = mapTelegramUpdate({
    update_id: 504,
    message: {
      message_id: 91,
      date: 1766640300,
      chat: { id: -1009, type: 'group', title: 'Ops team' },
      from: { id: 9, first_name: 'Tom' },
      voice: { file_id: 'voice-1', mime_type: 'audio/ogg', file_size: 900 }
    }
  });
  assert.equal(voice.message.attachment.type, 'file');
  assert.equal(voice.message.attachment.fileName, 'voice-91.ogg');

  const channel = mapTelegramUpdate({
    update_id: 505,
    channel_post: { message_id: 1, chat: { id: -1002, type: 'channel', title: 'News' }, text: 'hi' }
  });
  assert.equal(channel, null);

  const edited = mapTelegramUpdate({
    update_id: 506,
    edited_message: { message_id: 2, chat: { id: 7, type: 'private', first_name: 'Maya' }, text: 'edited' }
  });
  assert.equal(edited, null);

  const serviceMessage = mapTelegramUpdate({
    update_id: 507,
    message: {
      message_id: 92,
      date: 1766640400,
      chat: { id: 7, type: 'private', first_name: 'Maya' },
      new_chat_members: [{ id: 1, first_name: 'Someone' }]
    }
  });
  assert.equal(serviceMessage, null);
  assert.equal(mapTelegramUpdate({ update_id: 1 }), null);
  assert.equal(mapTelegramUpdate(null), null);
});

/* ----------------------------- WhatsApp mapping ----------------------------- */

const waTextPayload = {
  object: 'whatsapp_business_account',
  entry: [
    {
      id: '102290129340398',
      changes: [
        {
          field: 'messages',
          value: {
            messaging_product: 'whatsapp',
            metadata: { display_phone_number: '15551797781', phone_number_id: '106540352242922' },
            contacts: [{ profile: { name: 'Maya Patel' }, wa_id: '919820041128' }],
            messages: [
              {
                from: '919820041128',
                id: 'wamid.TEXT1',
                timestamp: '1766640000',
                type: 'text',
                text: { body: 'Is my order on the way?' }
              }
            ]
          }
        }
      ]
    }
  ]
};

test('WhatsApp: text webhook maps contact name, chat and message', () => {
  const events = mapWhatsAppWebhook(waTextPayload, { phoneNumberId: '106540352242922' });
  assert.equal(events.length, 1);
  const [ev] = events;
  assert.equal(ev.platform, 'whatsapp');
  assert.deepEqual(ev.chat, { externalId: '919820041128', name: 'Maya Patel', username: '+919820041128' });
  assert.equal(ev.message.platformMessageId, 'wamid.TEXT1');
  assert.equal(ev.message.direction, 'in');
  assert.equal(ev.message.senderName, 'Maya Patel');
  assert.equal(ev.message.text, 'Is my order on the way?');
  assert.equal(ev.message.attachment, null);
  assert.equal(ev.message.createdAt, new Date(1766640000 * 1000).toISOString());
});

test('WhatsApp: image and document messages carry media IDs and filenames', () => {
  const events = mapWhatsAppWebhook(
    {
      object: 'whatsapp_business_account',
      entry: [
        {
          changes: [
            {
              field: 'messages',
              value: {
                metadata: { phone_number_id: '106540352242922' },
                contacts: [{ profile: { name: 'Maya Patel' }, wa_id: '919820041128' }],
                messages: [
                  {
                    from: '919820041128',
                    id: 'wamid.IMG1',
                    timestamp: '1766640000',
                    type: 'image',
                    image: { id: 'MEDIA-IMG', mime_type: 'image/jpeg', caption: 'The crack', file_size: 46804 }
                  },
                  {
                    from: '919820041128',
                    id: 'wamid.DOC1',
                    timestamp: '1766640005',
                    type: 'document',
                    document: { id: 'MEDIA-DOC', filename: 'invoice-2041.pdf', mime_type: 'application/pdf' }
                  },
                  {
                    from: '919820041128',
                    id: 'wamid.AUD1',
                    timestamp: '1766640009',
                    type: 'audio',
                    audio: { id: 'MEDIA-AUD', mime_type: 'audio/ogg' }
                  }
                ]
              }
            }
          ]
        }
      ]
    },
    { phoneNumberId: '106540352242922' }
  );

  assert.equal(events.length, 3);
  assert.equal(events[0].message.text, 'The crack');
  assert.equal(events[0].message.attachment.type, 'image');
  assert.equal(events[0].message.attachment.mediaId, 'MEDIA-IMG');
  assert.equal(events[0].message.attachment.mimeType, 'image/jpeg');
  assert.equal(events[0].message.attachment.size, 46804);
  // File names keep the last 12 alphanumerics of the wamid.
  assert.match(events[0].message.attachment.fileName, /^image-[A-Za-z0-9]+\.jpg$/);

  assert.equal(events[1].message.attachment.type, 'file');
  assert.equal(events[1].message.attachment.mediaId, 'MEDIA-DOC');
  assert.equal(events[1].message.attachment.fileName, 'invoice-2041.pdf');
  assert.equal(events[1].message.attachment.mimeType, 'application/pdf');
  assert.equal(events[1].message.attachment.size, null);

  assert.equal(events[2].message.attachment.type, 'file');
  assert.equal(events[2].message.attachment.mediaId, 'MEDIA-AUD');
  assert.equal(events[2].message.attachment.mimeType, 'audio/ogg');
});

test('WhatsApp: filters other phone numbers, ignores statuses and non-WhatsApp payloads', () => {
  assert.deepEqual(mapWhatsAppWebhook(waTextPayload, { phoneNumberId: '999999' }), []);
  assert.equal(mapWhatsAppWebhook(waTextPayload).length, 1);

  const statusOnly = {
    object: 'whatsapp_business_account',
    entry: [
      {
        changes: [
          {
            field: 'messages',
            value: {
              metadata: { phone_number_id: '106540352242922' },
              statuses: [{ id: 'wamid.X', status: 'delivered', recipient_id: '919820041128' }]
            }
          }
        ]
      }
    ]
  };
  assert.deepEqual(mapWhatsAppWebhook(statusOnly), []);

  const otherField = {
    object: 'whatsapp_business_account',
    entry: [{ changes: [{ field: 'account_update', value: { metadata: { phone_number_id: '1' } } }] }]
  };
  assert.deepEqual(mapWhatsAppWebhook(otherField), []);

  assert.deepEqual(mapWhatsAppWebhook({ object: 'page', entry: [] }), []);
  assert.deepEqual(mapWhatsAppWebhook(null), []);
});

test('WhatsApp: missing contact name falls back to +phone, and extra types get readable text', () => {
  const events = mapWhatsAppWebhook({
    object: 'whatsapp_business_account',
    entry: [
      {
        changes: [
          {
            field: 'messages',
            value: {
              metadata: { phone_number_id: '1' },
              messages: [
                {
                  from: '447700900123',
                  id: 'wamid.LOC',
                  timestamp: '1766640000',
                  type: 'location',
                  location: { latitude: 51.5, longitude: -0.12, name: 'Office' }
                },
                { from: '447700900123', id: 'wamid.BTN', timestamp: '1766640001', type: 'button', button: { text: 'Yes' } },
                {
                  from: '447700900123',
                  id: 'wamid.INT',
                  timestamp: '1766640002',
                  type: 'interactive',
                  interactive: { type: 'button_reply', button_reply: { id: 'a', title: 'Track order' } }
                },
                { from: '447700900123', id: 'wamid.UNK', timestamp: '1766640003', type: 'some_future_type' }
              ]
            }
          }
        ]
      }
    ]
  });

  assert.equal(events.length, 4);
  assert.equal(events[0].chat.name, '+447700900123');
  assert.equal(events[0].message.text, '[Location] Office');
  assert.equal(events[1].message.text, 'Yes');
  assert.equal(events[2].message.text, 'Track order');
  assert.equal(events[3].message.text, '[Unsupported WhatsApp message type: some_future_type]');
});

/* ----------------------------- 24-hour window ----------------------------- */

test('WhatsApp 24-hour window is open within 24h of the last inbound message and closed after', () => {
  const now = Date.parse('2026-12-25T12:00:00.000Z');
  const inbound = new Date(now - 23 * 60 * 60 * 1000).toISOString();
  const open = waWindowState(inbound, now);
  assert.equal(open.isOpen, true);
  assert.equal(open.reason, 'open');
  assert.equal(open.expiresAt, new Date(Date.parse(inbound) + WA_WINDOW_MS).toISOString());
  assert.ok(open.msRemaining > 0);

  const closed = waWindowState(new Date(now - 25 * 60 * 60 * 1000).toISOString(), now);
  assert.equal(closed.isOpen, false);
  assert.equal(closed.reason, 'expired');
  assert.equal(closed.msRemaining, 0);

  // Exactly 24 hours later the window has just closed.
  assert.equal(waWindowState(new Date(now - WA_WINDOW_MS).toISOString(), now).isOpen, false);

  // A chat that never wrote to us has no open window.
  const none = waWindowState(null, now);
  assert.equal(none.isOpen, false);
  assert.equal(none.reason, 'no_inbound');
  assert.equal(none.expiresAt, null);
});

/* ----------------------------- small helpers + signature ----------------------------- */

test('mime + phone helpers behave as expected', () => {
  assert.equal(isImageMime('image/jpeg'), true);
  assert.equal(isImageMime('image/svg+xml'), false);
  assert.equal(isImageMime('application/pdf'), false);
  assert.equal(extensionForMime('image/jpeg', ''), 'jpg');
  assert.equal(extensionForMime('application/octet-stream', 'Report.PDF'), 'pdf');
  assert.equal(extensionForMime('', ''), 'bin');
  assert.equal(formatPhone('+91 98200 41128'), '+919820041128');
  assert.equal(formatPhone(''), '');
});

test('WhatsApp webhook signature check accepts valid HMAC and rejects bad ones', async () => {
  const { createHmac } = await import('node:crypto');
  const secret = 'test-app-secret';
  const body = Buffer.from(JSON.stringify({ hello: 'world' }));
  const good = 'sha256=' + createHmac('sha256', secret).update(body).digest('hex');

  assert.equal(verifyWhatsAppSignature(body, good, secret), true);
  assert.equal(verifyWhatsAppSignature(body, good, 'other-secret'), false);
  assert.equal(verifyWhatsAppSignature(body, 'sha256=deadbeef', secret), false);
  assert.equal(verifyWhatsAppSignature(body, undefined, secret), false);
  // No app secret configured -> signature checks are skipped.
  assert.equal(verifyWhatsAppSignature(body, undefined, ''), true);
});

test('WhatsAppApiError keeps a user-facing message', () => {
  const err = new WhatsAppError('raw failure', { code: 'whatsapp_window_closed', userMessage: 'Nice message' });
  assert.equal(err.code, 'whatsapp_window_closed');
  assert.equal(err.userMessage, 'Nice message');
  assert.ok(err instanceof Error);
});
