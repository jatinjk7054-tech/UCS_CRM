import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { io } from 'socket.io-client';
import {
  AlertTriangle, CheckCircle2, Download, Loader2, LockKeyhole, MessageCircle, Plus, QrCode,
  RefreshCw, ShieldAlert, Smartphone, Trash2, WifiOff, X,
} from 'lucide-react';
import { useAuth } from '../auth.jsx';
import { api, getActiveAccountId, getToken, mediaUrl, setActiveAccountId as persistActiveAccount, SOCKET_PATH, SOCKET_URL } from '../api.js';
import { useToast } from '../components/Toast.jsx';
import { LogoMark } from '../components/Logo.jsx';
import Modal from '../components/Modal.jsx';
import WorkspaceRail from '../components/workspace/WorkspaceRail.jsx';
import ChatListPanel from '../components/workspace/ChatListPanel.jsx';
import ChatWindow from '../components/workspace/ChatWindow.jsx';
import InfoDrawer from '../components/workspace/InfoDrawer.jsx';
import NewChatModal from '../components/workspace/NewChatModal.jsx';
import SettingsPanel from '../components/workspace/SettingsPanel.jsx';
import {
  CallsPanel, ChannelsPanel, CommunitiesPanel, StatusPanel,
} from '../components/workspace/SideViews.jsx';
import {
  copyToClipboard, formatTime, messagePreview, sortChats, upsertById,
} from '../utils.js';

function mergeChat(list, chat) {
  if (!chat?.jid) return list;
  const index = list.findIndex((c) => c.jid === chat.jid);
  if (index === -1) return sortChats([...list, chat]);
  const next = [...list];
  next[index] = { ...next[index], ...chat };
  return sortChats(next);
}

function isUsableAccount(account) {
  return Boolean(account) && (account.status === 'connected' || account.hasSession);
}

function chooseAccountId(accounts, currentId) {
  const usable = accounts.filter(isUsableAccount);
  const current = accounts.find((a) => a.id === currentId);
  if (current && (usable.length === 0 || isUsableAccount(current))) return current.id;
  const preferred = accounts.find((a) => a.id === currentId && isUsableAccount(a));
  if (preferred) return preferred.id;
  return (usable.find((a) => a.status === 'connected') || usable[0] || accounts[0])?.id || '';
}

function upsertAccount(list, account) {
  if (!account?.id) return list;
  const index = list.findIndex((a) => a.id === account.id);
  if (index === -1) return [...list, account];
  const next = [...list];
  next[index] = { ...next[index], ...account };
  return next;
}

function overlayCopy(status, isAdmin) {
  if (!status || status === 'loading') {
    return { title: 'Opening your workspace…', text: 'Checking the WhatsApp connection for this workspace.', spinner: true };
  }
  if (status === 'connecting' || status === 'reconnecting') {
    return { title: 'Connecting to WhatsApp…', text: 'The admin is opening the linked-device session. Your shared inbox will appear here in a few seconds.', spinner: true };
  }
  if (status === 'qr') {
    return {
      title: 'Waiting for the admin to scan',
      text: 'The admin console is showing a QR code right now. As soon as it is scanned, this screen turns into your WhatsApp inbox.',
      spinner: false,
    };
  }
  if (status === 'error') {
    return {
      title: 'WhatsApp needs a reconnect',
      text: isAdmin
        ? 'The WhatsApp link could not be re-established. Open the admin console to retry the connection or generate a new QR code.'
        : 'The WhatsApp link could not be re-established. Ask your workspace admin to reconnect it from the admin console.',
      spinner: false,
    };
  }
  return {
    title: 'WhatsApp isn’t linked yet',
    text: isAdmin
      ? 'Open the admin console, scan the WhatsApp QR code and add your employees. The workspace unlocks the moment WhatsApp is linked.'
      : 'Your workspace admin needs to link WhatsApp and add you before the shared inbox appears. Once they do, you’ll land straight in the WhatsApp screen.',
    spinner: false,
  };
}

function LinkGate({ status, user, isAdmin, onRefresh, onAdmin, onLogout, refreshing }) {
  const info = overlayCopy(status?.status, isAdmin);
  const showQr = status?.status === 'qr';
  return (
    <div className="wa-gate" role="dialog" aria-modal="true" aria-label="WhatsApp workspace setup">
      <div className="wa-gate-card">
        <div className="wa-gate-art" aria-hidden="true">
          <span className="wa-gate-ring ring-one" />
          <span className="wa-gate-ring ring-two" />
          {showQr ? <QrCode size={40} /> : info.spinner ? <Loader2 size={38} className="spin" /> : <Smartphone size={38} />}
        </div>
        <span className="wa-gate-kicker">{info.spinner ? 'One moment' : showQr ? 'Almost there' : 'Waiting for the admin'}</span>
        <h2>{info.title}</h2>
        <p>{info.text}</p>
        {showQr && (
          <div className="wa-gate-steps">
            <span><strong>1</strong> Admin opens the console</span>
            <span><strong>2</strong> Scans the QR on WhatsApp</span>
            <span><strong>3</strong> This screen becomes the inbox</span>
          </div>
        )}
        <div className="wa-gate-actions">
          {isAdmin ? (
            <button type="button" className="btn btn-primary" onClick={onAdmin}><QrCode size={17} /> Open admin console</button>
          ) : null}
          <button type="button" className="btn btn-outline" onClick={onRefresh} disabled={refreshing}>
            <RefreshCw size={16} className={refreshing ? 'spin' : ''} /> {refreshing ? 'Checking…' : 'Check again'}
          </button>
        </div>
        <div className="wa-gate-foot">
          <span><LockKeyhole size={13} /> Signed in as {user?.email}</span>
          <button type="button" className="link-btn" onClick={onLogout}>Sign out</button>
        </div>
      </div>
    </div>
  );
}

export default function WorkspacePage() {
  const { user, token, logout } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();

  const [accounts, setAccounts] = useState([]);
  const [accountsLoaded, setAccountsLoaded] = useState(false);
  const [activeAccountId, setActiveAccountId] = useState(() => getActiveAccountId());
  const [chats, setChats] = useState([]);
  const [chatsLoading, setChatsLoading] = useState(true);
  const [activeJid, setActiveJid] = useState(null);
  const [messages, setMessages] = useState([]);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [view, setView] = useState('chats');
  const [replyTo, setReplyTo] = useState(null);
  const [presence, setPresence] = useState(null);
  const [infoOpen, setInfoOpen] = useState(false);
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [lightbox, setLightbox] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [clearTarget, setClearTarget] = useState(null);
  const [clearing, setClearing] = useState(false);
  const [gateRefreshing, setGateRefreshing] = useState(false);
  const [statusVersion, setStatusVersion] = useState(0);
  const [callsVersion, setCallsVersion] = useState(0);
  const [channelsVersion, setChannelsVersion] = useState(0);
  const [groupsVersion, setGroupsVersion] = useState(0);

  const socketRef = useRef(null);
  const activeJidRef = useRef(null);
  const activeAccountIdRef = useRef(activeAccountId);
  const accountsRef = useRef(accounts);
  const messagesRef = useRef([]);
  const loadSeqRef = useRef(0);
  const sessionExpiredRef = useRef(false);
  const chatsRef = useRef([]);
  const reloadActiveRef = useRef(() => {});
  const loadChatsRef = useRef(() => {});
  const isAdmin = user?.role === 'admin';

  activeJidRef.current = activeJid;
  activeAccountIdRef.current = activeAccountId;
  accountsRef.current = accounts;
  messagesRef.current = messages;
  chatsRef.current = chats;

  const activeChat = useMemo(() => chats.find((c) => c.jid === activeJid) || null, [chats, activeJid]);
  const unreadTotal = useMemo(() => chats.reduce((sum, c) => sum + (c.unreadCount || 0), 0), [chats]);
  const activeAccount = useMemo(
    () => accounts.find((a) => a.id === activeAccountId) || null,
    [accounts, activeAccountId],
  );
  const usableAccounts = useMemo(() => accounts.filter(isUsableAccount), [accounts]);
  const waStatus = activeAccount;
  const status = activeAccount?.status || (accountsLoaded ? 'disconnected' : 'loading');
  const isConnected = status === 'connected';
  const hasSession = Boolean(activeAccount?.hasSession);
  const showGate = accountsLoaded && (!activeAccount || (!isConnected && !hasSession));

  const handleSessionExpired = useCallback((message) => {
    if (sessionExpiredRef.current) return;
    sessionExpiredRef.current = true;
    toast(message || 'Your session ended. Please sign in again.', 'error');
    logout();
    navigate('/login/employee', { replace: true });
  }, [logout, navigate, toast]);

  const handleLogout = useCallback(() => {
    logout();
    navigate('/login/employee', { replace: true });
  }, [logout, navigate]);

  const loadChats = useCallback(async () => {
    const accountId = activeAccountIdRef.current;
    if (!accountId) {
      setChats([]);
      setChatsLoading(false);
      return;
    }
    try {
      const data = await api('/chats');
      if (activeAccountIdRef.current !== accountId) return;
      setChats(sortChats(data.chats || []));
    } catch (err) {
      if (activeAccountIdRef.current !== accountId) return;
      if (err?.status === 401) handleSessionExpired();
      else toast(err.message || 'Could not load chats.', 'error');
    } finally {
      if (activeAccountIdRef.current === accountId) setChatsLoading(false);
    }
  }, [handleSessionExpired, toast]);
  loadChatsRef.current = loadChats;

  const markReadNow = useCallback(async (jid) => {
    if (!jid) return;
    const accountId = activeAccountIdRef.current;
    try {
      const data = await api(`/chats/${encodeURIComponent(jid)}/read`, { method: 'POST', body: {} });
      if (activeAccountIdRef.current !== accountId) return;
      if (data?.chat) {
        setChats((prev) => mergeChat(prev, data.chat));
        if (data.chat.unreadCount === 0) {
          setChats((prev) => prev.map((c) => (c.jid === data.chat.jid ? { ...c, unreadCount: 0 } : c)));
        }
      }
    } catch (err) {
      if (err?.status === 401) handleSessionExpired();
    }
  }, [handleSessionExpired]);

  const refreshActiveMessages = useCallback(async () => {
    const jid = activeJidRef.current;
    const accountId = activeAccountIdRef.current;
    if (!jid || !accountId) return;
    try {
      const data = await api(`/chats/${encodeURIComponent(jid)}/messages?limit=80`);
      if (activeJidRef.current !== jid || activeAccountIdRef.current !== accountId) return;
      setMessages((prev) => {
        const fetched = data.messages || [];
        const map = new Map(fetched.map((m) => [m.id, m]));
        const newestFetched = fetched.length ? fetched[fetched.length - 1].timestamp : 0;
        for (const m of prev) {
          if (!map.has(m.id) && m.timestamp > newestFetched) map.set(m.id, m);
        }
        return Array.from(map.values()).sort((a, b) => a.timestamp - b.timestamp);
      });
      setHasMore(Boolean(data.hasMore));
    } catch { /* transient refresh failures are harmless */ }
  }, []);
  reloadActiveRef.current = refreshActiveMessages;

  const applyAccounts = useCallback((list) => {
    const clean = Array.isArray(list) ? list : [];
    setAccounts(clean);
    setAccountsLoaded(true);
    setActiveAccountId((current) => {
      const next = chooseAccountId(clean, current);
      if (next !== current) activeAccountIdRef.current = next;
      return next;
    });
  }, []);

  // Initial list of linked WhatsApp accounts. Chat loading happens when the
  // active account is chosen/changes (effect below).
  useEffect(() => {
    let cancelled = false;
    api('/wa/accounts')
      .then((data) => { if (!cancelled) applyAccounts(data.accounts || []); })
      .catch((err) => {
        if (cancelled) return;
        setAccountsLoaded(true);
        if (err?.status === 401) handleSessionExpired();
      });
    return () => { cancelled = true; };
  }, [applyAccounts, handleSessionExpired]);

  // Keep the module-level API account header + localStorage in sync.
  useEffect(() => {
    persistActiveAccount(activeAccountId);
    activeAccountIdRef.current = activeAccountId;
  }, [activeAccountId]);

  // If the active account disappears (removed/logged out) or another account
  // becomes the only usable one, move to the best available account.
  useEffect(() => {
    if (!accountsLoaded) return;
    const next = chooseAccountId(accounts, activeAccountId);
    if (next !== activeAccountId) setActiveAccountId(next);
  }, [accounts, accountsLoaded, activeAccountId]);

  // Switching account resets all conversation state and loads that inbox.
  useEffect(() => {
    activeJidRef.current = null;
    setChats([]);
    chatsRef.current = [];
    setActiveJid(null);
    setMessages([]);
    messagesRef.current = [];
    setHasMore(false);
    setReplyTo(null);
    setPresence(null);
    setInfoOpen(false);
    setNewChatOpen(false);
    setLightbox(null);
    setDeleteTarget(null);
    setClearTarget(null);
    setView('chats');
    setChatsLoading(Boolean(activeAccountId) && accountsLoaded);
    if (accountsLoaded && activeAccountId) loadChatsRef.current();
  }, [activeAccountId, accountsLoaded]);

  // Reload when the active account's link comes online.
  const prevConnectedRef = useRef(false);
  useEffect(() => {
    if (isConnected && !prevConnectedRef.current && activeAccountId) loadChatsRef.current();
    prevConnectedRef.current = isConnected;
  }, [isConnected, activeAccountId]);

  // Realtime socket attached to the main backend's dedicated /wa-emp-socket path.
  useEffect(() => {
    if (!token) return undefined;
    let chatTimer = null;
    let activeTimer = null;
    let lastChatAt = 0;
    let lastActiveAt = 0;

    // Throttle with a guaranteed trailing refresh. A plain debounce would keep
    // postponing the chat-list reload while history chunks stream in faster
    // than the delay, making the workspace look frozen until sync ends.
    const runChatReload = () => {
      chatTimer = null;
      lastChatAt = Date.now();
      loadChatsRef.current();
    };
    const runActiveReload = () => {
      activeTimer = null;
      lastActiveAt = Date.now();
      reloadActiveRef.current();
    };
    const scheduleChatReload = (delay = 700, force = false) => {
      if (force) {
        if (chatTimer) window.clearTimeout(chatTimer);
        runChatReload();
        return;
      }
      const since = Date.now() - lastChatAt;
      if (since >= 1000) {
        if (chatTimer) window.clearTimeout(chatTimer);
        runChatReload();
      } else if (!chatTimer) {
        chatTimer = window.setTimeout(runChatReload, Math.max(200, Math.min(delay, 1000 - since)));
      }
    };
    const scheduleActiveReload = (delay = 800, force = false) => {
      if (force) {
        if (activeTimer) window.clearTimeout(activeTimer);
        runActiveReload();
        return;
      }
      const since = Date.now() - lastActiveAt;
      if (since >= 1500) {
        if (activeTimer) window.clearTimeout(activeTimer);
        runActiveReload();
      } else if (!activeTimer) {
        activeTimer = window.setTimeout(runActiveReload, Math.max(250, Math.min(delay, 1500 - since)));
      }
    };

    const socketOptions = { path: SOCKET_PATH, auth: { token }, transports: ['websocket', 'polling'] };
    const socket = SOCKET_URL ? io(SOCKET_URL, socketOptions) : io(socketOptions);
    socketRef.current = socket;

    socket.on('connect', () => {
      if (activeJidRef.current && activeAccountIdRef.current) {
        socket.emit('presence:subscribe', { accountId: activeAccountIdRef.current, jid: activeJidRef.current });
      }
    });
    socket.on('connect_error', (err) => {
      if (String(err?.message || '').toLowerCase().includes('unauthorized')) {
        handleSessionExpired('Your session ended. Please sign in again.');
      }
    });
    socket.on('disconnect', (reason) => {
      // The server force-disconnects a member when an admin suspends, deletes or
      // resets them. Re-check the session so a revoked user is sent to login
      // immediately instead of staying on a stale screen.
      if (reason === 'io server disconnect') {
        api('/auth/me').catch((err) => {
          if (err?.status === 401) handleSessionExpired('Your workspace access changed. Please sign in again.');
          else socket.connect();
        });
      }
    });
    const onActiveAccount = (accountId) => accountId === activeAccountIdRef.current;

    socket.on('wa:accounts', (list) => {
      if (Array.isArray(list)) applyAccounts(list);
    });
    socket.on('wa:account:status', (incoming) => {
      if (!incoming?.id) return;
      const usable = incoming.hasSession || incoming.status === 'connected';
      setAccounts((prev) => {
        if (!isAdmin && !usable) return prev.filter((a) => a.id !== incoming.id);
        return upsertAccount(prev, incoming);
      });
      setAccountsLoaded(true);
    });
    socket.on('wa:account:removed', ({ accountId } = {}) => {
      setAccounts((prev) => prev.filter((a) => a.id !== accountId));
    });
    socket.on('wa:sync', (payload) => {
      if (!onActiveAccount(payload?.accountId)) return;
      // Chats stream into the sidebar about once a second while history loads;
      // the final event forces an immediate refresh.
      scheduleChatReload(700, Boolean(payload?.done));
      if (payload?.done) scheduleActiveReload(200, true);
      else scheduleActiveReload(1400);
    });
    socket.on('workspace:reset', (payload) => {
      if (!onActiveAccount(payload?.accountId)) return;
      setChats([]);
      chatsRef.current = [];
      setActiveJid(null);
      setMessages([]);
      setReplyTo(null);
      setInfoOpen(false);
      setChatsLoading(false);
      setStatusVersion((v) => v + 1);
      setCallsVersion((v) => v + 1);
      setChannelsVersion((v) => v + 1);
      setGroupsVersion((v) => v + 1);
    });
    socket.on('chat:update', (chat) => {
      if (!chat?.jid || !onActiveAccount(chat.accountId)) return;
      setChats((prev) => mergeChat(prev, chat));
    });
    socket.on('contacts:update', (payload) => {
      if (!onActiveAccount(payload?.accountId)) return;
      scheduleChatReload(500);
      scheduleActiveReload(800);
    });
    socket.on('message:new', (message) => {
      if (!message || !onActiveAccount(message.accountId)) return;
      if (message.chatJid === activeJidRef.current) {
        setMessages((prev) => upsertById(prev, message));
        if (!message.fromMe) markReadNow(message.chatJid);
      }
    });
    socket.on('message:update', (payload) => {
      if (!payload?.chatJid || !onActiveAccount(payload.accountId) || payload.chatJid !== activeJidRef.current) return;
      if (payload.message) {
        setMessages((prev) => prev.map((m) => (m.id === payload.message.id ? payload.message : m)));
      } else if (payload.deleted) {
        setMessages((prev) => prev.map((m) => (m.id === payload.id ? { ...m, deleted: true, body: '', type: 'revoked' } : m)));
      }
    });
    socket.on('message:delete', (payload) => {
      if (!payload?.chatJid || !onActiveAccount(payload.accountId) || payload.chatJid !== activeJidRef.current) return;
      setMessages((prev) => prev.filter((m) => m.id !== payload.id));
      setReplyTo((prev) => (prev?.id === payload.id ? null : prev));
    });
    socket.on('messages:cleared', (payload) => {
      if (onActiveAccount(payload?.accountId) && payload?.chatJid === activeJidRef.current) {
        setMessages([]);
        setReplyTo(null);
      }
    });
    socket.on('message:reaction', (payload) => {
      if (!payload?.chatJid || !onActiveAccount(payload.accountId) || payload.chatJid !== activeJidRef.current) return;
      setMessages((prev) => prev.map((m) => (m.id === payload.messageId ? { ...m, reactions: payload.reactions || [] } : m)));
    });
    socket.on('presence:update', (payload) => {
      if (!onActiveAccount(payload?.accountId) || payload?.jid !== activeJidRef.current) return;
      if (['composing', 'recording', 'paused', 'available', 'unavailable'].includes(payload.state)) {
        setPresence(payload);
      }
    });
    socket.on('status:update', (payload) => { if (onActiveAccount(payload?.accountId)) setStatusVersion((v) => v + 1); });
    socket.on('call:update', (payload) => { if (onActiveAccount(payload?.accountId)) setCallsVersion((v) => v + 1); });

    return () => {
      if (chatTimer) window.clearTimeout(chatTimer);
      if (activeTimer) window.clearTimeout(activeTimer);
      socket.disconnect();
      if (socketRef.current === socket) socketRef.current = null;
    };
  }, [token, handleSessionExpired, markReadNow, applyAccounts, isAdmin]);

  // Load the selected chat's messages, clear unread and subscribe to presence.
  useEffect(() => {
    activeJidRef.current = activeJid;
    const accountIdAtLoad = activeAccountIdRef.current;
    if (!activeJid || !accountIdAtLoad) {
      setMessages([]);
      setHasMore(false);
      setMessagesLoading(false);
      setReplyTo(null);
      setPresence(null);
      return undefined;
    }
    let cancelled = false;
    const seq = ++loadSeqRef.current;
    setMessages([]);
    messagesRef.current = [];
    setMessagesLoading(true);
    setHasMore(false);
    setReplyTo(null);
    setPresence(null);
    setInfoOpen(false);

    (async () => {
      try {
        const data = await api(`/chats/${encodeURIComponent(activeJid)}/messages?limit=80`);
        if (cancelled || seq !== loadSeqRef.current || activeAccountIdRef.current !== accountIdAtLoad) return;
        setMessages((prev) => {
          const fetched = data.messages || [];
          const map = new Map(fetched.map((m) => [m.id, m]));
          for (const m of prev) {
            if (!map.has(m.id) && m.chatJid === activeJid) map.set(m.id, m);
          }
          return Array.from(map.values()).sort((a, b) => a.timestamp - b.timestamp);
        });
        setHasMore(Boolean(data.hasMore));
      } catch (err) {
        if (!cancelled && seq === loadSeqRef.current && activeAccountIdRef.current === accountIdAtLoad) {
          if (err?.status === 401) handleSessionExpired();
          else toast(err.message || 'Could not load messages.', 'error');
          setMessages([]);
        }
      } finally {
        if (!cancelled && seq === loadSeqRef.current && activeAccountIdRef.current === accountIdAtLoad) setMessagesLoading(false);
      }
    })();

    markReadNow(activeJid);
    if (socketRef.current) socketRef.current.emit('presence:subscribe', { accountId: accountIdAtLoad, jid: activeJid });
    return () => { cancelled = true; };
  }, [activeJid, activeAccountId, handleSessionExpired, markReadNow, toast]);

  // Keep the tab title useful for the team.
  useEffect(() => {
    const previous = document.title;
    document.title = unreadTotal > 0 ? `(${unreadTotal}) WaEmp Workspace` : 'WaEmp Workspace';
    return () => { document.title = previous; };
  }, [unreadTotal]);

  /* ------------------------------ Actions ------------------------------ */

  const openChat = useCallback((chatOrJid) => {
    const chat = typeof chatOrJid === 'string' ? null : chatOrJid;
    const jid = typeof chatOrJid === 'string' ? chatOrJid : chatOrJid?.jid;
    if (!jid) return;
    if (chat?.jid) setChats((prev) => (prev.some((c) => c.jid === chat.jid) ? prev : sortChats([...prev, chat])));
    setView('chats');
    setInfoOpen(false);
    setNewChatOpen(false);
    // Flip loading synchronously so ChatWindow mounts in its loading state and
    // waits for the fetched thread before deciding where to scroll.
    setMessages([]);
    setHasMore(false);
    setMessagesLoading(true);
    setActiveJid(jid);
  }, []);

  const changeView = useCallback((next) => {
    setView(next);
    setActiveJid(null);
    setInfoOpen(false);
    setReplyTo(null);
  }, []);

  const closeActiveChat = useCallback(() => {
    setActiveJid(null);
    setInfoOpen(false);
    setView('chats');
  }, []);

  const refreshGateStatus = useCallback(async () => {
    setGateRefreshing(true);
    try {
      const data = await api('/wa/accounts');
      applyAccounts(data.accounts || []);
    } catch (err) {
      if (err?.status === 401) handleSessionExpired();
      else toast(err.message || 'Could not check the WhatsApp status.', 'error');
    } finally {
      setGateRefreshing(false);
    }
  }, [applyAccounts, handleSessionExpired, toast]);

  const loadOlderMessages = useCallback(async () => {
    const jid = activeJidRef.current;
    const oldest = messagesRef.current[0];
    if (!jid || !oldest) return;
    try {
      const params = new URLSearchParams({ limit: '80', before: String(oldest.timestamp), beforeId: oldest.id });
      const accountId = activeAccountIdRef.current;
      const data = await api(`/chats/${encodeURIComponent(jid)}/messages?${params.toString()}`);
      if (activeJidRef.current !== jid || activeAccountIdRef.current !== accountId) return;
      setMessages((prev) => {
        const map = new Map((data.messages || []).map((m) => [m.id, m]));
        for (const m of prev) map.set(m.id, m);
        return Array.from(map.values()).sort((a, b) => a.timestamp - b.timestamp);
      });
      setHasMore(Boolean(data.hasMore));
    } catch (err) {
      if (err?.status === 401) handleSessionExpired();
      else toast(err.message || 'Could not load older messages.', 'error');
    }
  }, [handleSessionExpired, toast]);

  const sendText = useCallback(async (text) => {
    const jid = activeJidRef.current;
    const accountId = activeAccountIdRef.current;
    if (!jid || !accountId) return false;
    try {
      const data = await api(`/chats/${encodeURIComponent(jid)}/messages`, {
        method: 'POST',
        body: { text, quotedId: replyTo?.id || null },
      });
      if (activeJidRef.current === jid && activeAccountIdRef.current === accountId) {
        setMessages((prev) => upsertById(prev, data.message));
        setReplyTo(null);
      }
      return true;
    } catch (err) {
      if (err?.status === 401) handleSessionExpired();
      else toast(err.message || 'Message was not sent.', 'error');
      return false;
    }
  }, [replyTo, handleSessionExpired, toast]);

  const sendMedia = useCallback(async (file, { kind, caption = '', ptt = false, originalQuality = false } = {}) => {
    const jid = activeJidRef.current;
    const accountId = activeAccountIdRef.current;
    if (!jid || !accountId) return false;
    try {
      const form = new FormData();
      form.append('file', file, file.name || 'attachment');
      form.append('kind', kind);
      form.append('caption', caption || '');
      if (replyTo?.id) form.append('quotedId', replyTo.id);
      if (ptt) form.append('ptt', 'true');
      if (originalQuality) form.append('originalQuality', 'true');
      const data = await api(`/chats/${encodeURIComponent(jid)}/media`, { method: 'POST', body: form });
      if (activeJidRef.current === jid && activeAccountIdRef.current === accountId) {
        setMessages((prev) => upsertById(prev, data.message));
        setReplyTo(null);
      }
      return true;
    } catch (err) {
      if (err?.status === 401) handleSessionExpired();
      else toast(err.message || 'Attachment was not sent.', 'error');
      return false;
    }
  }, [replyTo, handleSessionExpired, toast]);

  const handleTyping = useCallback((state) => {
    const jid = activeJidRef.current;
    const accountId = activeAccountIdRef.current;
    if (jid && accountId && socketRef.current?.connected) socketRef.current.emit('typing', { accountId, jid, state });
  }, []);

  const handleReact = useCallback(async (message, emoji) => {
    const alreadyMine = (message.reactions || []).some((r) => r.fromMe && r.emoji === emoji);
    const text = alreadyMine ? '' : emoji;
    try {
      const data = await api(`/chats/${encodeURIComponent(message.chatJid)}/messages/${encodeURIComponent(message.id)}/react`, {
        method: 'POST', body: { emoji: text },
      });
      setMessages((prev) => prev.map((m) => (m.id === message.id ? { ...m, reactions: data.reactions || [] } : m)));
    } catch (err) {
      if (err?.status === 401) handleSessionExpired();
      else toast(err.message || 'Could not add that reaction.', 'error');
    }
  }, [handleSessionExpired, toast]);

  const handleStar = useCallback(async (message) => {
    try {
      const data = await api(`/chats/${encodeURIComponent(message.chatJid)}/messages/${encodeURIComponent(message.id)}/star`, {
        method: 'PATCH', body: { starred: !message.starred },
      });
      setMessages((prev) => prev.map((m) => (m.id === message.id ? data.message : m)));
    } catch (err) {
      if (err?.status === 401) handleSessionExpired();
      else toast(err.message || 'Could not update the star.', 'error');
    }
  }, [handleSessionExpired, toast]);

  const handleCopy = useCallback(async (message) => {
    const text = message.body || messagePreview(message, { forQuote: true });
    const ok = await copyToClipboard(text);
    toast(ok ? 'Copied to clipboard.' : 'Copy failed. Select the text and copy it manually.', ok ? 'success' : 'error');
  }, [toast]);

  const jumpToQuoted = useCallback((messageId) => {
    const nodes = Array.from(document.querySelectorAll('[data-msg-id]'));
    const target = nodes.find((el) => el.getAttribute('data-msg-id') === messageId);
    if (!target) {
      toast('That message isn’t loaded in this view. Scroll up to load older messages first.', 'info');
      return;
    }
    target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    target.classList.add('msg-flash');
    window.setTimeout(() => target.classList.remove('msg-flash'), 1700);
  }, [toast]);

  const confirmDelete = async (scope) => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      const target = deleteTarget;
      const data = await api(`/chats/${encodeURIComponent(target.chatJid)}/messages/${encodeURIComponent(target.id)}?scope=${scope}`, { method: 'DELETE' });
      if (scope === 'everyone' && data?.message) {
        setMessages((prev) => prev.map((m) => (m.id === target.id ? data.message : m)));
        toast('Message deleted for everyone.', 'info');
      } else {
        setMessages((prev) => prev.filter((m) => m.id !== target.id));
      }
      setReplyTo((prev) => (prev?.id === target.id ? null : prev));
      setDeleteTarget(null);
    } catch (err) {
      if (err?.status === 401) handleSessionExpired();
      else toast(err.message || 'Could not delete that message.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const confirmClearChat = async () => {
    if (!clearTarget || clearing) return;
    setClearing(true);
    try {
      const data = await api(`/chats/${encodeURIComponent(clearTarget.jid)}/messages`, { method: 'DELETE' });
      if (data?.chat) setChats((prev) => mergeChat(prev, data.chat));
      if (activeJidRef.current === clearTarget.jid) {
        setMessages([]);
        setReplyTo(null);
      }
      toast('Chat cleared in the workspace.', 'info');
      setClearTarget(null);
    } catch (err) {
      if (err?.status === 401) handleSessionExpired();
      else toast(err.message || 'Could not clear this chat.', 'error');
    } finally {
      setClearing(false);
    }
  };

  const toggleMute = useCallback(async (muted) => {
    if (!activeChat) return;
    try {
      const data = await api(`/chats/${encodeURIComponent(activeChat.jid)}`, { method: 'PATCH', body: { muted } });
      if (data?.chat) setChats((prev) => mergeChat(prev, data.chat));
      toast(muted ? 'Notifications muted in this workspace.' : 'Notifications unmuted.', 'info');
    } catch (err) {
      if (err?.status === 401) handleSessionExpired();
      else toast(err.message || 'Could not update notification settings.', 'error');
    }
  }, [activeChat, handleSessionExpired, toast]);

  const markAllRead = useCallback(async () => {
    const unread = chatsRef.current.filter((c) => c.unreadCount > 0);
    if (!unread.length) return;
    const results = await Promise.allSettled(unread.map((chat) => api(`/chats/${encodeURIComponent(chat.jid)}/read`, { method: 'POST', body: {} })));
    setChats((prev) => prev.map((c) => (c.unreadCount > 0 && unread.some((u) => u.jid === c.jid) ? { ...c, unreadCount: 0 } : c)));
    const failed = results.filter((r) => r.status === 'rejected').length;
    if (failed) toast(`Marked ${unread.length - failed} of ${unread.length} chats as read.`, 'info');
    else toast('All chats marked as read.', 'success');
  }, [toast]);

  /* ------------------------------- Views ------------------------------- */

  const infoDrawer = activeChat ? (
    <InfoDrawer
      chat={activeChat}
      messages={messages}
      open={infoOpen}
      onClose={() => setInfoOpen(false)}
      onToggleMute={toggleMute}
      onRequestClear={() => { setClearTarget(activeChat); }}
      onCloseChat={closeActiveChat}
    />
  ) : null;

  const activeIsAdmin = user?.role === 'admin';
  const showReconnectBanner = Boolean(waStatus) && hasSession && !isConnected && !showGate;

  const switchAccount = (accountId) => {
    if (!accountId || accountId === activeAccountIdRef.current) return;
    if (!usableAccounts.some((a) => a.id === accountId)) return;
    activeAccountIdRef.current = accountId;
    setActiveAccountId(accountId);
  };

  return (
    <div className="workspace-root">
      <div className={`workspace-shell ${activeChat && view === 'chats' ? 'has-active-chat' : ''}`}>
        <WorkspaceRail view={view} onChange={changeView} user={user} />
        <div className="workspace-panels">
          {view === 'chats' && (
            <ChatListPanel
              chats={chats}
              loading={chatsLoading}
              activeJid={activeJid}
              onSelect={openChat}
              onNewChat={() => setNewChatOpen(true)}
              onMarkAllRead={markAllRead}
              syncing={Boolean(waStatus?.syncing)}
              syncStats={waStatus?.sync}
              accounts={usableAccounts}
              activeAccountId={activeAccountId}
              onSwitchAccount={switchAccount}
            />
          )}
          {view === 'calls' && <CallsPanel version={callsVersion} />}
          {view === 'status' && <StatusPanel version={statusVersion} />}
          {view === 'channels' && <ChannelsPanel version={channelsVersion} onOpenChat={openChat} />}
          {view === 'communities' && <CommunitiesPanel version={groupsVersion} onOpenChat={openChat} />}
          {view === 'settings' && <SettingsPanel wa={waStatus} onLogout={handleLogout} />}

          {view === 'chats' && (activeChat ? (
            <ChatWindow
              chat={activeChat}
              messages={messages}
              loading={messagesLoading}
              hasMore={hasMore}
              onLoadOlder={loadOlderMessages}
              onSendText={sendText}
              onSendMedia={sendMedia}
              onTyping={handleTyping}
              onReact={handleReact}
              onDelete={(message) => setDeleteTarget(message)}
              onStar={handleStar}
              onCopy={handleCopy}
              onOpenMedia={(payload) => setLightbox({ ...payload, chatJid: activeChat.jid })}
              onJumpToQuoted={jumpToQuoted}
              replyTo={replyTo}
              onReply={(message) => setReplyTo(message)}
              onCancelReply={() => setReplyTo(null)}
              presence={presence}
              online={isConnected}
              onToggleInfo={() => setInfoOpen((v) => !v)}
              onBack={closeActiveChat}
            />
          ) : (
            <section className="empty-chat" aria-label="No chat selected">
              <div className="empty-chat-art" aria-hidden="true">
                <span className="empty-chat-ring" />
                <span className="empty-chat-ring ring-two" />
                <LogoMark size={74} />
              </div>
              <h2>WaEmp Workspace</h2>
              <p>
                {chats.length === 0 && !chatsLoading
                  ? 'No chats yet. Start a new conversation with a phone number, or wait for messages to arrive on your linked number.'
                  : 'Select a chat to start messaging, or start a new conversation with a phone number.'}
              </p>
              <button type="button" className="btn-wa-soft" onClick={() => setNewChatOpen(true)}>
                <Plus size={17} /> New chat
              </button>
              <span className="empty-chat-note"><LockKeyhole size={13} /> Synced live from your linked WhatsApp account</span>
            </section>
          ))}

          {view !== 'chats' && (
            <section className="empty-chat view-empty" aria-label="Workspace">
              <div className="empty-chat-art" aria-hidden="true">
                <span className="empty-chat-ring" />
                <span className="empty-chat-ring ring-two" />
                <LogoMark size={74} />
              </div>
              <h2>WaEmp Workspace</h2>
              <p>Your shared conversations are only one click away. Head back to Chats whenever you’re ready to reply.</p>
              <button type="button" className="btn-wa-soft" onClick={() => changeView('chats')}>
                <MessageCircle size={16} /> Back to chats
              </button>
              <span className="empty-chat-note"><LockKeyhole size={13} /> One WhatsApp number, shared with your whole team</span>
            </section>
          )}

          {infoDrawer}
        </div>

        {showReconnectBanner && (
          <div className="ws-conn-banner" role="status">
            <Loader2 size={15} className="spin" />
            {status === 'reconnecting' ? 'Reconnecting to WhatsApp…' : status === 'qr' ? 'Waiting for admin to finish linking WhatsApp…' : 'Connecting to WhatsApp…'}
            <span>You can keep reading chats.</span>
          </div>
        )}
      </div>

      {waStatus === null && !chatsLoading && (
        <div className="ws-conn-banner" role="status"><Loader2 size={15} className="spin" /> Starting workspace…</div>
      )}

      {(waStatus === null || showGate) && (
        <LinkGate
          status={waStatus}
          user={user}
          isAdmin={activeIsAdmin}
          onRefresh={refreshGateStatus}
          onAdmin={() => navigate('/admin')}
          onLogout={handleLogout}
          refreshing={gateRefreshing}
        />
      )}

      <NewChatModal
        open={newChatOpen}
        onClose={() => setNewChatOpen(false)}
        onStarted={(chat) => openChat(chat)}
        chats={chats}
      />

      {/* Delete message confirmation */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => { if (!deleting) setDeleteTarget(null); }}
        title="Delete message?"
        subtitle="Choose where this message should be removed."
        size="sm"
        footer={(
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setDeleteTarget(null)} disabled={deleting}>Cancel</button>
            <button type="button" className="btn btn-outline" onClick={() => confirmDelete('me')} disabled={deleting}>
              Delete for me
            </button>
            {deleteTarget?.fromMe && !deleteTarget?.deleted && (
              <button type="button" className="btn btn-danger" onClick={() => confirmDelete('everyone')} disabled={deleting}>
                {deleting ? <Loader2 size={15} className="spin" /> : <Trash2 size={15} />} Delete for everyone
              </button>
            )}
          </>
        )}
      >
        {deleteTarget && (
          <div className="delete-modal">
            <div className="delete-preview">
              <strong>{deleteTarget.fromMe ? 'You' : deleteTarget.senderName || activeChat?.name || 'Contact'}</strong>
              <p>{messagePreview(deleteTarget, { forQuote: true })}</p>
            </div>
            <div className="confirm-warning">
              <AlertTriangle size={18} />
              <span>
                {deleteTarget.fromMe
                  ? '“Delete for everyone” removes it for all chat members when WhatsApp allows it. “Delete for me” only removes it from this workspace.'
                  : 'This message was sent by someone else, so it can only be removed from this workspace for everyone using WaEmp.'}
              </span>
            </div>
          </div>
        )}
      </Modal>

      {/* Clear chat confirmation */}
      <Modal
        open={Boolean(clearTarget)}
        onClose={() => { if (!clearing) setClearTarget(null); }}
        title="Clear this chat in the workspace?"
        subtitle={clearTarget ? `${clearTarget.name} · ${messages.length} loaded message${messages.length === 1 ? '' : 's'}` : ''}
        size="sm"
        footer={(
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setClearTarget(null)} disabled={clearing}>Cancel</button>
            <button type="button" className="btn btn-danger" onClick={confirmClearChat} disabled={clearing}>
              {clearing ? <Loader2 size={15} className="spin" /> : <Trash2 size={15} />} {clearing ? 'Clearing…' : 'Clear chat'}
            </button>
          </>
        )}
      >
        <div className="confirm-copy">
          <div className="confirm-warning">
            <AlertTriangle size={18} />
            <span>All messages stored for this chat in the WaEmp workspace will be removed. The original chat on the linked phone and WhatsApp is not affected.</span>
          </div>
          <ul className="confirm-list">
            <li><CheckCircle2 size={15} /> The chat stays in the list and new messages will still arrive.</li>
            <li><CheckCircle2 size={15} /> Media files downloaded for these messages are removed.</li>
            <li><CheckCircle2 size={15} /> Other employees lose this chat history in WaEmp too.</li>
          </ul>
        </div>
      </Modal>

      {/* Image lightbox */}
      {lightbox && (
        <div className="media-lightbox" role="dialog" aria-modal="true" aria-label="Image preview" onClick={() => setLightbox(null)}>
          <div className="media-lightbox-inner" onClick={(e) => e.stopPropagation()}>
            <div className="media-lightbox-head">
              <div>
                <strong>{lightbox.message?.senderName || (lightbox.message?.fromMe ? 'You' : activeChat?.name || 'Photo')}</strong>
                <small>{formatTime(lightbox.message?.timestamp)}</small>
              </div>
              <div className="media-lightbox-actions">
                <a className="lightbox-btn" href={mediaUrl(lightbox.chatJid, lightbox.message.id, { download: true })} download={lightbox.message.mediaFilename || 'photo'}><Download size={18} /> Download</a>
                <button type="button" className="lightbox-btn" onClick={() => setLightbox(null)} aria-label="Close image preview"><X size={20} /></button>
              </div>
            </div>
            <div className="media-lightbox-img"><img src={lightbox.src} alt={lightbox.message?.body || 'Shared photo'} /></div>
            {lightbox.message?.body && <p className="media-lightbox-caption">{lightbox.message.body}</p>}
          </div>
        </div>
      )}
    </div>
  );
}
