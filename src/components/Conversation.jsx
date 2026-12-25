import { useEffect, useRef, useState } from 'react';
import { Avatar } from './Sidebar.jsx';
import {
  ArrowLeftIcon,
  CheckCheckIcon,
  DownloadIcon,
  FileIcon,
  LockIcon,
  Logo,
  PaperclipIcon,
  SendIcon,
  TelegramIcon,
  WhatsAppIcon,
  XIcon
} from '../icons.jsx';
import { dayKey, formatBytes, formatDayLabel, formatTime, platformLabel } from '../format.js';
import { WA_WINDOW_CLOSED_TEXT } from '../constants.js';

const MAX_FILE_BYTES = 25 * 1024 * 1024;

function AttachmentChip({ att }) {
  const isImage = att.type === 'image';
  const label = isImage ? att.name || 'Photo' : att.name || 'File';
  const sub = att.url ? formatBytes(att.size) || 'Open file' : isImage ? 'Downloading preview…' : 'File not downloaded';
  const inner = (
    <>
      <span className="file-ico">
        <FileIcon size={18} />
      </span>
      <span className="file-info">
        <span className="file-name">{label}</span>
        <span className="file-sub">{sub}</span>
      </span>
      {att.url && (
        <span className="file-dl">
          <DownloadIcon size={16} />
        </span>
      )}
    </>
  );
  if (!att.url) return <div className="file-chip disabled">{inner}</div>;
  return (
    <a className="file-chip" href={att.url} download={att.name || ''} target="_blank" rel="noreferrer">
      {inner}
    </a>
  );
}

function MessageBubble({ message, chat, onMediaLoad }) {
  const out = message.direction === 'out';
  const att = message.attachment;
  const preview = att?.type === 'image' && att.url;
  return (
    <div className={`msg ${out ? 'out' : 'in'} ${chat.platform}`}>
      <div className="bubble">
        <div className="sender">{message.senderName || (out ? 'You' : chat.name)}</div>
        {att && preview && (
          <a className="img-link" href={att.url} target="_blank" rel="noreferrer" title={att.name || 'Open image'}>
            <img
              className="attachment-img"
              src={att.url}
              alt={att.name || 'Image attachment'}
              loading="lazy"
              onLoad={onMediaLoad}
            />
          </a>
        )}
        {att && !preview && <AttachmentChip att={att} />}
        {message.text ? <div className="bubble-text">{message.text}</div> : null}
        <div className="bubble-meta">
          <span>{formatTime(message.createdAt)}</span>
          {out && <CheckCheckIcon size={14} className="tick" />}
        </div>
      </div>
    </div>
  );
}

function Composer({ chat, windowClosed, onSend }) {
  const [text, setText] = useState('');
  const [file, setFile] = useState(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(null);
  const fileInputRef = useRef(null);
  const textareaRef = useRef(null);

  if (windowClosed) {
    return (
      <div className="composer-wrap">
        <div className="window-notice" role="status">
          <span className="wn-ico">
            <LockIcon size={18} />
          </span>
          <div>
            <strong>24-hour window closed — replies are paused</strong>
            <p>{WA_WINDOW_CLOSED_TEXT}</p>
          </div>
        </div>
      </div>
    );
  }

  const isDemo = chat.demo;
  const label = platformLabel(chat.platform);
  const placeholder = isDemo ? `Write a demo reply on ${label}…` : `Reply on ${label}…`;

  function autoGrow(e) {
    setText(e.target.value);
    const el = e.target;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 132)}px`;
  }

  function pickFile(e) {
    const picked = e.target.files?.[0];
    e.target.value = '';
    if (!picked) return;
    if (picked.size > MAX_FILE_BYTES) {
      setError('That file is too large. The limit is 25 MB.');
      return;
    }
    setError(null);
    setFile(picked);
  }

  async function submit() {
    if (sending) return;
    const trimmed = text.trim();
    if (!trimmed && !file) return;
    setSending(true);
    setError(null);
    const result = await onSend(trimmed, file);
    setSending(false);
    if (result.ok) {
      setText('');
      setFile(null);
      if (textareaRef.current) textareaRef.current.style.height = 'auto';
    } else {
      setError(result.error || 'The message could not be sent.');
    }
  }

  function onKeyDown(e) {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  }

  return (
    <div className="composer-wrap">
      {error && (
        <div className="send-error" role="alert">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} aria-label="Dismiss error">
            <XIcon size={15} />
          </button>
        </div>
      )}
      <div className="composer">
        {file && (
          <div className="file-pill">
            <FileIcon size={15} />
            <span className="file-pill-name">{file.name}</span>
            <span className="file-pill-size">{formatBytes(file.size)}</span>
            <button type="button" onClick={() => setFile(null)} aria-label="Remove attachment">
              <XIcon size={14} />
            </button>
          </div>
        )}
        <div className="composer-row">
          <button
            type="button"
            className="icon-btn attach-btn"
            onClick={() => fileInputRef.current?.click()}
            title="Attach a photo or file"
            aria-label="Attach a photo or file"
          >
            <PaperclipIcon size={19} />
          </button>
          <input ref={fileInputRef} type="file" hidden onChange={pickFile} />
          <textarea
            ref={textareaRef}
            className="composer-input"
            rows={1}
            value={text}
            onChange={autoGrow}
            onKeyDown={onKeyDown}
            placeholder={placeholder}
            aria-label="Message"
          />
          <button
            type="button"
            className={`send-btn ${chat.platform}`}
            onClick={submit}
            disabled={sending || (!text.trim() && !file)}
            aria-label="Send message"
            title="Send"
          >
            {sending ? <span className="spinner" /> : <SendIcon size={18} />}
          </button>
        </div>
        {isDemo && (
          <div className="composer-hint">Demo chat — this reply stays on your server and is not sent to {label}.</div>
        )}
      </div>
    </div>
  );
}

export default function Conversation({ state, conversation, loading, error, onBack, onSend, onOpenSettings, onRetry }) {
  const messagesRef = useRef(null);
  const chat = conversation?.chat || null;
  const messages = conversation?.messages || [];
  const messageCount = messages.length;
  const lastId = messages.at(-1)?.id ?? null;

  const scrollToBottom = () => {
    const el = messagesRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  };

  useEffect(() => {
    scrollToBottom();
  }, [chat?.id, messageCount, lastId]);

  if (loading && !conversation) {
    return (
      <main className="main">
        <div className="conv">
          <div className="empty-state">
            <div className="boot-loading">
              <span className="spinner dark" />
              <span>Opening chat…</span>
            </div>
          </div>
        </div>
      </main>
    );
  }

  if (error && !conversation) {
    return (
      <main className="main">
        <div className="conv">
          <div className="empty-state">
            <h2>Could not open this chat</h2>
            <p>{error}</p>
            <div className="empty-actions">
              <button type="button" className="btn btn-primary" onClick={onRetry}>
                Try again
              </button>
              <button type="button" className="btn btn-ghost" onClick={onBack}>
                Back to chats
              </button>
            </div>
          </div>
        </div>
      </main>
    );
  }

  if (!chat) {
    return (
      <main className="main">
        <div className="conv">
          <div className="empty-state">
            <div className="empty-art">
              <Logo size={46} />
            </div>
            <h2>All your chats, one inbox</h2>
            <p>
              Pick a conversation on the left. WhatsApp and Telegram messages arrive here side by side, with one reply
              box for both.
            </p>
            <div className="empty-actions">
              <span className="feature-chip wa">
                <WhatsAppIcon size={14} /> Official WhatsApp Cloud API
              </span>
              <span className="feature-chip tg">
                <TelegramIcon size={14} /> Telegram Bot API
              </span>
            </div>
            {state?.demo?.enabled && (
              <p className="empty-note">You are looking at demo chats. Turn demo mode off in the sidebar or Settings.</p>
            )}
          </div>
        </div>
      </main>
    );
  }

  const windowClosed = chat.platform === 'whatsapp' && chat.window && !chat.window.isOpen;
  const tgBot = chat.platform === 'telegram' && !chat.demo ? state?.connections?.telegram?.username : null;
  const subtitleParts = [platformLabel(chat.platform)];
  if (chat.username) subtitleParts.push(chat.username);
  if (tgBot) subtitleParts.push(`via @${tgBot}`);

  const items = [];
  let lastDay = null;
  for (const message of messages) {
    const day = dayKey(message.createdAt);
    if (day !== lastDay) {
      items.push(
        <div className="day-sep" key={`day-${day}`}>
          <span>{formatDayLabel(message.createdAt)}</span>
        </div>
      );
      lastDay = day;
    }
    items.push(<MessageBubble key={String(message.id)} message={message} chat={chat} onMediaLoad={scrollToBottom} />);
  }

  return (
    <main className="main">
      <div className="conv">
        <header className="conv-head">
          <button type="button" className="icon-btn back-btn" onClick={onBack} aria-label="Back to chats">
            <ArrowLeftIcon />
          </button>
          <Avatar name={chat.name} platform={chat.platform} size={42} />
          <div className="conv-title">
            <div className="conv-name-row">
              <h1>{chat.name}</h1>
              {chat.demo && <span className="demo-chip">Demo</span>}
            </div>
            <div className="conv-sub">{subtitleParts.join(' · ')}</div>
          </div>
          {chat.platform === 'whatsapp' && chat.window && (
            <span
              className={`win-chip ${chat.window.isOpen ? 'open' : 'closed'}`}
              title={
                chat.window.isOpen && chat.window.expiresAt
                  ? `Open until ${new Date(chat.window.expiresAt).toLocaleString()}`
                  : 'Meta only allows approved templates until the customer writes again'
              }
            >
              <span className="win-dot" />
              <span className="win-full">{chat.window.isOpen ? '24h window open' : 'Window closed'}</span>
              <span className="win-short">{chat.window.isOpen ? 'Open' : 'Closed'}</span>
            </span>
          )}
        </header>

        <div className="messages" ref={messagesRef}>
          <div className="messages-inner">
            {items.length === 0 ? (
              <div className="no-messages">No messages yet. Write the first one below.</div>
            ) : (
              items
            )}
          </div>
        </div>

        <Composer key={String(chat.id)} chat={chat} windowClosed={windowClosed} onSend={onSend} />
      </div>
    </main>
  );
}
