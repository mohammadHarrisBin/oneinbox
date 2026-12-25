// SQLite storage for settings, chats and messages.
// Uses Node's built-in node:sqlite so there is nothing native to compile.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

const SCHEMA = `
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS chats (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    platform TEXT NOT NULL CHECK (platform IN ('telegram', 'whatsapp')),
    external_chat_id TEXT NOT NULL,
    name TEXT NOT NULL,
    username TEXT,
    unread_count INTEGER NOT NULL DEFAULT 0,
    last_message_at TEXT,
    last_inbound_at TEXT,
    created_at TEXT NOT NULL,
    UNIQUE (platform, external_chat_id)
  );

  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    chat_id INTEGER NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
    platform_message_id TEXT,
    direction TEXT NOT NULL CHECK (direction IN ('in', 'out')),
    sender_name TEXT,
    text TEXT NOT NULL DEFAULT '',
    attachment_type TEXT,
    attachment_name TEXT,
    attachment_url TEXT,
    attachment_mime TEXT,
    attachment_size INTEGER,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_messages_chat ON messages(chat_id, created_at, id);
`;

function escapeLike(value) {
  return String(value).replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

export function createStore(dbFile) {
  fs.mkdirSync(path.dirname(dbFile), { recursive: true });
  const db = new DatabaseSync(dbFile);
  db.exec(SCHEMA);

  function getSetting(key, envKey = null) {
    const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
    if (row) return row.value;
    if (envKey && process.env[envKey] != null) return String(process.env[envKey]);
    return '';
  }

  function setSetting(key, value) {
    db.prepare(
      'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
    ).run(key, value == null ? '' : String(value));
  }

  function getChat(id) {
    return db.prepare('SELECT * FROM chats WHERE id = ?').get(id) || null;
  }

  function findChat(platform, externalId) {
    return (
      db.prepare('SELECT * FROM chats WHERE platform = ? AND external_chat_id = ?').get(platform, externalId) || null
    );
  }

  function findOrCreateChat({ platform, externalId, name, username }) {
    const existing = findChat(platform, externalId);
    if (existing) {
      // Refresh the display name / handle when the service gives us a better one.
      const nextName = name || existing.name;
      const nextUsername = username ?? existing.username ?? null;
      if (nextName !== existing.name || nextUsername !== existing.username) {
        db.prepare('UPDATE chats SET name = ?, username = ? WHERE id = ?').run(nextName, nextUsername, existing.id);
        return getChat(existing.id);
      }
      return existing;
    }
    const now = new Date().toISOString();
    const info = db
      .prepare(
        'INSERT INTO chats (platform, external_chat_id, name, username, created_at) VALUES (?, ?, ?, ?, ?)'
      )
      .run(platform, externalId, name || externalId, username || null, now);
    return getChat(Number(info.lastInsertRowid));
  }

  /**
   * Store one incoming message. Duplicate deliveries (Telegram retries, Meta retries)
   * are ignored because of the unique platform message id per chat.
   */
  function upsertIncomingMessage(mapped) {
    const chat = findOrCreateChat({
      platform: mapped.platform,
      externalId: mapped.chat.externalId,
      name: mapped.chat.name,
      username: mapped.chat.username ?? null
    });

    const msg = mapped.message;
    if (msg.platformMessageId) {
      const dup = db
        .prepare('SELECT id FROM messages WHERE chat_id = ? AND platform_message_id = ?')
        .get(chat.id, msg.platformMessageId);
      if (dup) return { chatId: chat.id, messageId: dup.id, duplicate: true };
    }

    const att = msg.attachment || null;
    const info = db
      .prepare(
        `INSERT INTO messages
          (chat_id, platform_message_id, direction, sender_name, text,
           attachment_type, attachment_name, attachment_url, attachment_mime, attachment_size, created_at)
         VALUES (?, ?, 'in', ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        chat.id,
        msg.platformMessageId ?? null,
        msg.senderName ?? chat.name,
        msg.text ?? '',
        att?.type ?? null,
        att?.fileName ?? null,
        att?.url ?? null,
        att?.mimeType ?? null,
        att?.size ?? null,
        msg.createdAt
      );

    db.prepare(
      `UPDATE chats SET
         unread_count = unread_count + 1,
         last_inbound_at = CASE WHEN last_inbound_at IS NULL OR ? >= last_inbound_at THEN ? ELSE last_inbound_at END,
         last_message_at = CASE WHEN last_message_at IS NULL OR ? >= last_message_at THEN ? ELSE last_message_at END
       WHERE id = ?`
    ).run(msg.createdAt, msg.createdAt, msg.createdAt, msg.createdAt, chat.id);

    return { chatId: chat.id, messageId: Number(info.lastInsertRowid), duplicate: false };
  }

  function addOutgoingMessage(chatId, msg) {
    const att = msg.attachment || null;
    const createdAt = msg.createdAt || new Date().toISOString();
    const info = db
      .prepare(
        `INSERT INTO messages
          (chat_id, platform_message_id, direction, sender_name, text,
           attachment_type, attachment_name, attachment_url, attachment_mime, attachment_size, created_at)
         VALUES (?, ?, 'out', ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        chatId,
        msg.platformMessageId ?? null,
        msg.senderName || 'You',
        msg.text || '',
        att?.type ?? null,
        att?.fileName ?? null,
        att?.url ?? null,
        att?.mimeType ?? null,
        att?.size ?? null,
        createdAt
      );
    db.prepare(
      `UPDATE chats SET last_message_at = CASE WHEN last_message_at IS NULL OR ? >= last_message_at THEN ? ELSE last_message_at END
       WHERE id = ?`
    ).run(createdAt, createdAt, chatId);
    const row = db.prepare('SELECT * FROM messages WHERE id = ?').get(Number(info.lastInsertRowid));
    return rowToMessage(row);
  }

  function updateMessageAttachment(messageId, { url, size, mimeType, fileName }) {
    db.prepare(
      `UPDATE messages SET
         attachment_url = COALESCE(?, attachment_url),
         attachment_size = COALESCE(?, attachment_size),
         attachment_mime = COALESCE(?, attachment_mime),
         attachment_name = COALESCE(?, attachment_name)
       WHERE id = ?`
    ).run(url ?? null, size ?? null, mimeType ?? null, fileName ?? null, messageId);
  }

  function markRead(chatId) {
    db.prepare('UPDATE chats SET unread_count = 0 WHERE id = ?').run(chatId);
  }

  function rowToMessage(row) {
    return {
      id: row.id,
      direction: row.direction,
      senderName: row.sender_name || (row.direction === 'out' ? 'You' : ''),
      text: row.text || '',
      attachment: row.attachment_type
        ? {
            type: row.attachment_type,
            url: row.attachment_url || null,
            name: row.attachment_name || null,
            mime: row.attachment_mime || null,
            size: row.attachment_size ?? null
          }
        : null,
      createdAt: row.created_at
    };
  }

  function listMessages(chatId) {
    return db
      .prepare('SELECT * FROM messages WHERE chat_id = ? ORDER BY created_at ASC, id ASC')
      .all(chatId)
      .map(rowToMessage);
  }

  /** Real (non-demo) chats, newest activity first, with an optional text search. */
  function listChats(query = '') {
    const q = String(query || '').trim();
    const like = `%${escapeLike(q)}%`;
    const rows = q
      ? db
          .prepare(
            `SELECT c.*,
                    m.id AS lm_id, m.text AS lm_text, m.direction AS lm_direction,
                    m.attachment_type AS lm_attachment_type, m.attachment_name AS lm_attachment_name,
                    m.created_at AS lm_created_at, m.sender_name AS lm_sender_name
             FROM chats c
             LEFT JOIN messages m ON m.id = (
               SELECT id FROM messages WHERE chat_id = c.id ORDER BY created_at DESC, id DESC LIMIT 1
             )
             WHERE c.name LIKE ? ESCAPE '\\'
                OR COALESCE(c.username, '') LIKE ? ESCAPE '\\'
                OR EXISTS (
                  SELECT 1 FROM messages x
                  WHERE x.chat_id = c.id AND x.text LIKE ? ESCAPE '\\'
                )
             ORDER BY COALESCE(c.last_message_at, c.created_at) DESC, c.id DESC`
          )
          .all(like, like, like)
      : db
          .prepare(
            `SELECT c.*,
                    m.id AS lm_id, m.text AS lm_text, m.direction AS lm_direction,
                    m.attachment_type AS lm_attachment_type, m.attachment_name AS lm_attachment_name,
                    m.created_at AS lm_created_at, m.sender_name AS lm_sender_name
             FROM chats c
             LEFT JOIN messages m ON m.id = (
               SELECT id FROM messages WHERE chat_id = c.id ORDER BY created_at DESC, id DESC LIMIT 1
             )
             ORDER BY COALESCE(c.last_message_at, c.created_at) DESC, c.id DESC`
          )
          .all();

    return rows.map((row) => ({
      id: row.id,
      platform: row.platform,
      name: row.name,
      username: row.username || null,
      unreadCount: row.unread_count,
      demo: false,
      lastInboundAt: row.last_inbound_at || null,
      lastMessage: row.lm_id
        ? {
            text: row.lm_text || '',
            direction: row.lm_direction,
            attachmentType: row.lm_attachment_type || null,
            attachmentName: row.lm_attachment_name || null,
            createdAt: row.lm_created_at,
            senderName: row.lm_sender_name || null
          }
        : null
    }));
  }

  function close() {
    try {
      db.close();
    } catch {
      /* already closed */
    }
  }

  return {
    db,
    getSetting,
    setSetting,
    getChat,
    findChat,
    findOrCreateChat,
    upsertIncomingMessage,
    addOutgoingMessage,
    updateMessageAttachment,
    markRead,
    listMessages,
    listChats,
    rowToMessage,
    close
  };
}
