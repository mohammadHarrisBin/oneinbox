import { PLATFORM_LABEL } from './constants.js';

const AVATAR_PALETTE = [
  ['#0f9f6e', '#0b7d57'],
  ['#2a8fdc', '#1b6fb5'],
  ['#8b5cf6', '#6d3fe0'],
  ['#e0663a', '#c24d22'],
  ['#d1498a', '#ad2f6c'],
  ['#0e9aa7', '#0a7a85'],
  ['#c08a1e', '#99690d']
];

function hashString(value) {
  let hash = 0;
  const text = String(value || '');
  for (let i = 0; i < text.length; i += 1) {
    hash = (hash * 31 + text.charCodeAt(i)) | 0;
  }
  return Math.abs(hash);
}

export function avatarGradient(seed) {
  const [from, to] = AVATAR_PALETTE[hashString(seed) % AVATAR_PALETTE.length];
  return `linear-gradient(145deg, ${from}, ${to})`;
}

export function initials(name) {
  const words = String(name || '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return '?';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

function asDate(iso) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function startOfDay(d) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

export function dayKey(iso) {
  const d = asDate(iso);
  if (!d) return 'unknown';
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

export function formatTime(iso) {
  const d = asDate(iso);
  if (!d) return '';
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function formatDayLabel(iso, now = new Date()) {
  const d = asDate(iso);
  if (!d) return '';
  const diffDays = Math.round((startOfDay(now) - startOfDay(d)) / 86400000);
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  const base = `${WEEKDAYS[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]}`;
  return d.getFullYear() === now.getFullYear() ? base : `${base} ${d.getFullYear()}`;
}

export function formatListTime(iso, now = Date.now()) {
  const d = asDate(iso);
  if (!d) return '';
  const diff = now - d.getTime();
  if (diff < 60 * 1000) return 'now';
  if (diff < 60 * 60 * 1000) return `${Math.floor(diff / 60000)}m`;
  const nowDate = new Date(now);
  const dayDiff = Math.round((startOfDay(nowDate) - startOfDay(d)) / 86400000);
  if (dayDiff === 0) return `${Math.floor(diff / 3600000)}h`;
  if (dayDiff === 1) return 'Yesterday';
  const base = `${d.getDate()} ${MONTHS[d.getMonth()]}`;
  return d.getFullYear() === nowDate.getFullYear() ? base : `${base} ${String(d.getFullYear()).slice(2)}`;
}

export function formatBytes(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n < 0) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

/** Short one-line preview for a chat list row. */
export function previewLine(chat) {
  const lm = chat?.lastMessage;
  if (!lm) return 'No messages yet';
  let body = (lm.text || '').trim();
  if (!body) {
    if (lm.attachmentType === 'image') body = 'Photo';
    else if (lm.attachmentType === 'file') body = lm.attachmentName || 'File';
    else body = 'Attachment';
  }
  if (lm.direction === 'out') return `You: ${body}`;
  if (lm.senderName && lm.senderName !== chat.name) return `${lm.senderName}: ${body}`;
  return body;
}

export function platformLabel(platform) {
  return PLATFORM_LABEL[platform] || platform;
}
