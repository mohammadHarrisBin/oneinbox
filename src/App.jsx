import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import Sidebar from './components/Sidebar.jsx';
import Conversation from './components/Conversation.jsx';
import Settings from './components/Settings.jsx';
import { Logo } from './icons.jsx';

export default function App() {
  const [theme, setTheme] = useState(() => (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'));
  const [state, setState] = useState(null);
  const [bootError, setBootError] = useState(null);
  const [chats, setChats] = useState([]);
  const [counts, setCounts] = useState({ all: 0, whatsapp: 0, telegram: 0, unread: 0 });
  const [filter, setFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [view, setView] = useState('inbox');
  const [activeId, setActiveId] = useState(null);
  const [conversation, setConversation] = useState(null);
  const [convLoading, setConvLoading] = useState(false);
  const [convError, setConvError] = useState(null);
  const [demoBusy, setDemoBusy] = useState(false);
  const [listError, setListError] = useState(null);

  const filterRef = useRef(filter);
  const queryRef = useRef(query);
  const activeIdRef = useRef(activeId);
  filterRef.current = filter;
  queryRef.current = query;
  activeIdRef.current = activeId;

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem('oneinbox-theme', theme);
    } catch {
      /* private mode */
    }
  }, [theme]);

  const toggleTheme = useCallback(() => setTheme((t) => (t === 'dark' ? 'light' : 'dark')), []);

  const refreshState = useCallback(async () => {
    try {
      const data = await api.state();
      setState(data);
      setBootError(null);
      return data;
    } catch (e) {
      setBootError(e.message);
      return null;
    }
  }, []);

  const fetchChats = useCallback(async () => {
    try {
      const data = await api.chats({ filter: filterRef.current, q: queryRef.current });
      setChats(data.chats);
      setCounts(data.counts);
      setListError(null);
      return data;
    } catch (e) {
      setListError(e.message);
      return null;
    }
  }, []);

  const markConversationRead = useCallback(
    async (id) => {
      try {
        await api.markRead(id);
      } catch {
        return;
      }
      setConversation((prev) =>
        prev && String(prev.chat.id) === id ? { ...prev, chat: { ...prev.chat, unreadCount: 0 } } : prev
      );
      fetchChats();
    },
    [fetchChats]
  );

  const pollConversation = useCallback(async () => {
    const id = activeIdRef.current;
    if (!id) return;
    try {
      const data = await api.conversation(id);
      if (activeIdRef.current !== id) return;
      setConversation((prev) => {
        if (!prev || String(prev.chat.id) !== id) return prev;
        const prevLast = prev.messages.at(-1)?.id ?? null;
        const nextLast = data.messages.at(-1)?.id ?? null;
        const sameWindow = Boolean(prev.chat.window?.isOpen) === Boolean(data.chat.window?.isOpen);
        if (prevLast === nextLast && sameWindow && prev.messages.length === data.messages.length) return prev;
        return data;
      });
      if (data.chat.unreadCount > 0 && activeIdRef.current === id) markConversationRead(id);
    } catch {
      /* keep the current view; the next poll tries again */
    }
  }, [markConversationRead]);

  const openChat = useCallback(
    async (rawId) => {
      const id = String(rawId);
      activeIdRef.current = id;
      setActiveId(id);
      setView('inbox');
      setConversation(null);
      setConvError(null);
      setConvLoading(true);
      try {
        const data = await api.conversation(id);
        if (activeIdRef.current !== id) return;
        setConversation(data);
        setConvLoading(false);
        if (data.chat.unreadCount > 0) markConversationRead(id);
      } catch (e) {
        if (activeIdRef.current !== id) return;
        setConvError(e.message);
        setConvLoading(false);
      }
    },
    [markConversationRead]
  );

  const closeChat = useCallback(() => {
    activeIdRef.current = null;
    setActiveId(null);
    setConversation(null);
    setConvError(null);
    setConvLoading(false);
  }, []);

  const handleSend = useCallback(
    async (text, file) => {
      const id = activeIdRef.current;
      if (!id) return { ok: false, error: 'No chat selected.' };
      try {
        const data = await api.send(id, { text, file });
        setConversation((prev) =>
          prev && String(prev.chat.id) === id ? { ...prev, messages: [...prev.messages, data.message] } : prev
        );
        fetchChats();
        return { ok: true };
      } catch (e) {
        if (e.code === 'whatsapp_window_closed') {
          setConversation((prev) =>
            prev && String(prev.chat.id) === id
              ? {
                  ...prev,
                  chat: {
                    ...prev.chat,
                    window: e.data?.window || { ...(prev.chat.window || {}), isOpen: false, reason: 'expired' }
                  }
                }
              : prev
          );
        }
        return { ok: false, error: e.message, code: e.code };
      }
    },
    [fetchChats]
  );

  const handleToggleDemo = useCallback(
    async (enabled) => {
      setDemoBusy(true);
      try {
        const data = await api.setDemo(enabled);
        setState(data.state);
        if (!enabled && String(activeIdRef.current || '').startsWith('demo-')) closeChat();
        await fetchChats();
      } catch (e) {
        setListError(e.message);
      } finally {
        setDemoBusy(false);
      }
    },
    [closeChat, fetchChats]
  );

  const handleStateFromSettings = useCallback(
    (nextState) => {
      setState(nextState);
      if (nextState && !nextState.demo.enabled && String(activeIdRef.current || '').startsWith('demo-')) closeChat();
      fetchChats();
    },
    [closeChat, fetchChats]
  );

  useEffect(() => {
    refreshState();
  }, [refreshState]);

  // Load the chat list when the tab or the search text changes (small debounce for typing).
  useEffect(() => {
    const timer = setTimeout(fetchChats, query ? 180 : 0);
    return () => clearTimeout(timer);
  }, [filter, query, fetchChats]);

  // Polling keeps the inbox fresh even if the event stream is blocked by a proxy.
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      fetchChats();
      pollConversation();
    }, 5000);
    const stateTimer = setInterval(() => {
      if (document.visibilityState !== 'hidden') refreshState();
    }, 15000);
    return () => {
      clearInterval(timer);
      clearInterval(stateTimer);
    };
  }, [fetchChats, pollConversation, refreshState]);

  // Server-sent events wake the UI as soon as a webhook or poller stores a message.
  useEffect(() => {
    let source;
    try {
      source = new EventSource(api.eventsUrl);
    } catch {
      return undefined;
    }
    const onUpdate = () => {
      fetchChats();
      pollConversation();
    };
    source.addEventListener('update', onUpdate);
    return () => source.close();
  }, [fetchChats, pollConversation]);

  if (!state) {
    return (
      <div className="boot">
        {bootError ? (
          <div className="boot-card">
            <Logo size={46} />
            <h1>OneInbox</h1>
            <p>{bootError}</p>
            <button type="button" className="btn btn-primary" onClick={refreshState}>
              Try again
            </button>
          </div>
        ) : (
          <div className="boot-loading">
            <Logo size={46} />
            <span className="spinner dark" />
            <span>Opening your inbox…</span>
          </div>
        )}
      </div>
    );
  }

  if (view === 'settings') {
    return (
      <Settings
        state={state}
        theme={theme}
        onToggleTheme={toggleTheme}
        onBack={() => {
          setView('inbox');
          fetchChats();
          refreshState();
        }}
        onState={handleStateFromSettings}
        onToggleDemo={handleToggleDemo}
        demoBusy={demoBusy}
      />
    );
  }

  return (
    <div className={`app ${activeId ? 'has-chat' : ''}`}>
      <Sidebar
        theme={theme}
        onToggleTheme={toggleTheme}
        state={state}
        chats={chats}
        counts={counts}
        filter={filter}
        onFilter={setFilter}
        query={query}
        onQuery={setQuery}
        activeId={activeId}
        onOpenChat={openChat}
        onOpenSettings={() => setView('settings')}
        onToggleDemo={handleToggleDemo}
        demoBusy={demoBusy}
        notice={listError}
      />
      <Conversation
        state={state}
        conversation={conversation}
        loading={convLoading}
        error={convError}
        onBack={closeChat}
        onSend={handleSend}
        onOpenSettings={() => setView('settings')}
        onRetry={() => activeId && openChat(activeId)}
      />
    </div>
  );
}
