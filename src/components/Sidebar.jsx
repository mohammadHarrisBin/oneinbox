import { Logo, SearchIcon, GearIcon, SunIcon, MoonIcon, XIcon, WhatsAppIcon, TelegramIcon } from '../icons.jsx';
import { avatarGradient, initials, formatListTime, previewLine } from '../format.js';
import Switch from './Switch.jsx';

const TABS = [
  { key: 'all', label: 'All' },
  { key: 'whatsapp', label: 'WhatsApp' },
  { key: 'telegram', label: 'Telegram' },
  { key: 'unread', label: 'Unread' }
];

export function Avatar({ name, platform, size = 46 }) {
  return (
    <span
      className="avatar"
      style={{
        width: size,
        height: size,
        fontSize: Math.round(size * 0.36),
        background: avatarGradient(name)
      }}
      aria-hidden="true"
    >
      {initials(name)}
      <span className={`avatar-badge ${platform === 'whatsapp' ? 'wa' : 'tg'}`}>
        {platform === 'whatsapp' ? <WhatsAppIcon size={10} /> : <TelegramIcon size={10} />}
      </span>
    </span>
  );
}

function ChatItem({ chat, active, onOpen }) {
  return (
    <button
      type="button"
      className={`chat-item ${chat.platform} ${active ? 'active' : ''}`}
      onClick={() => onOpen(chat.id)}
      aria-current={active ? 'true' : undefined}
    >
      <Avatar name={chat.name} platform={chat.platform} size={46} />
      <span className="chat-body">
        <span className="chat-top">
          <span className="chat-name">{chat.name}</span>
          {chat.demo && <span className="demo-chip">Demo</span>}
          <span className="chat-time">{formatListTime(chat.lastMessage?.createdAt)}</span>
        </span>
        <span className="chat-bottom">
          <span className="chat-preview">{previewLine(chat)}</span>
          {chat.unreadCount > 0 && (
            <span className="unread-pill" aria-label={`${chat.unreadCount} unread`}>
              {chat.unreadCount > 99 ? '99+' : chat.unreadCount}
            </span>
          )}
        </span>
      </span>
    </button>
  );
}

export default function Sidebar({
  theme,
  onToggleTheme,
  state,
  chats,
  counts,
  filter,
  onFilter,
  query,
  onQuery,
  activeId,
  onOpenChat,
  onOpenSettings,
  onToggleDemo,
  demoBusy,
  notice
}) {
  const demoOn = Boolean(state?.demo?.enabled);
  const publicDemo = Boolean(state?.demo?.publicDemo);
  const waLive = Boolean(state?.connections?.whatsapp?.configured);
  const tgLive = Boolean(state?.connections?.telegram?.configured);
  const noAccounts = !waLive && !tgLive;

  let emptyTitle = 'No chats here yet';
  let emptyText = 'Try another tab, or switch demo mode on to explore with sample chats.';
  if (query.trim()) {
    emptyTitle = `No chats match “${query.trim()}”`;
    emptyText = 'Try a name, a phone number or a word from a message.';
  } else if (filter === 'unread') {
    emptyTitle = 'You are all caught up';
    emptyText = 'No unread chats right now.';
  } else if (filter !== 'all') {
    emptyTitle = `No ${filter === 'whatsapp' ? 'WhatsApp' : 'Telegram'} chats yet`;
    emptyText = demoOn
      ? 'Try the All tab, or connect an account in Settings.'
      : 'Connect an account in Settings to see chats here.';
  } else if (!demoOn) {
    emptyTitle = 'Your inbox is empty';
    emptyText = 'Turn on demo mode, or connect Telegram or WhatsApp in Settings.';
  } else if (!noAccounts) {
    emptyTitle = 'No messages yet';
    emptyText = 'New WhatsApp and Telegram chats will appear here.';
  }

  return (
    <aside className="sidebar">
      <header className="side-head">
        <div className="brand">
          <Logo size={34} />
          <div>
            <div className="brand-name">OneInbox</div>
            <div className="brand-sub">WhatsApp + Telegram</div>
          </div>
        </div>
        <div className="side-actions">
          <button
            type="button"
            className="icon-btn"
            onClick={onToggleTheme}
            title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          >
            {theme === 'dark' ? <SunIcon /> : <MoonIcon />}
          </button>
          <button type="button" className="icon-btn" onClick={onOpenSettings} title="Settings" aria-label="Settings">
            <GearIcon />
          </button>
        </div>
      </header>

      <div className="search-wrap">
        <SearchIcon size={17} className="search-ico" />
        <input
          className="search-input"
          type="search"
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          placeholder="Search chats and messages"
          aria-label="Search chats and messages"
        />
        {query && (
          <button type="button" className="search-clear" onClick={() => onQuery('')} aria-label="Clear search">
            <XIcon size={15} />
          </button>
        )}
      </div>

      <nav className="tabs" role="tablist" aria-label="Filter chats">
        {TABS.map((tab) => (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={filter === tab.key}
            className={`tab ${filter === tab.key ? 'active' : ''}`}
            onClick={() => onFilter(tab.key)}
          >
            <span>{tab.label}</span>
            <span className="tab-count">{counts[tab.key] ?? 0}</span>
          </button>
        ))}
      </nav>

      {demoOn && (
        <div className="demo-banner">
          <span className="demo-dot" />
          <div className="demo-text">
            <strong>{publicDemo ? 'Live demo — sample chats only' : 'Demo mode is on'}</strong>
            <span className="sub">
              {publicDemo
                ? 'This is a demo. Replies are simulated.'
                : noAccounts
                  ? 'Sample chats only. Replies stay here.'
                  : 'Sample chats are mixed with your real chats.'}
            </span>
          </div>
          {!publicDemo && (
            <Switch checked={demoOn} onChange={onToggleDemo} disabled={demoBusy} label="Toggle demo mode" />
          )}
        </div>
      )}

      {notice && <div className="list-notice">{notice}</div>}

      <div className="chat-list">
        {chats.length === 0 ? (
          <div className="list-empty">
            <h3>{emptyTitle}</h3>
            <p>{emptyText}</p>
            {!demoOn && filter === 'all' && !query.trim() && (
              <button type="button" className="btn btn-ghost" onClick={onOpenSettings}>
                Open Settings
              </button>
            )}
          </div>
        ) : (
          chats.map((chat) => (
            <ChatItem
              key={String(chat.id)}
              chat={chat}
              active={String(chat.id) === String(activeId)}
              onOpen={onOpenChat}
            />
          ))
        )}
      </div>

      <footer className="side-foot">
        <span className={`conn ${waLive ? 'live' : demoOn ? 'demo' : 'off'}`}>
          <span className="conn-dot" />
          WhatsApp {waLive ? 'connected' : demoOn ? 'demo' : 'off'}
        </span>
        <span className={`conn tg ${tgLive ? 'live' : demoOn ? 'demo' : 'off'}`}>
          <span className="conn-dot" />
          Telegram {tgLive ? 'connected' : demoOn ? 'demo' : 'off'}
        </span>
      </footer>
    </aside>
  );
}
