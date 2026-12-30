import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../../../api/auth'
import { API_BASE } from '../../../lib/apiBase'
import { setApiBaseUrl, sessionApi, messageApi } from '../../accounts/whatsapp/openwa-ui/services/api'
import { toast } from '../../../components/Toast'
import './hrWhatsApp.css'

const FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'unread', label: 'Unread' },
  { key: 'direct', label: '1:1 chats' },
  { key: 'group', label: 'Groups' },
  { key: 'unknown', label: 'Unknown' },
]

const TEMPLATES = [
  'Hello! How can we help you?',
  'Thank you for reaching out. We will get back to you shortly.',
  'Your request has been received and is being reviewed.',
]

const DAY_MS = 86400000

function jidDigits(id) {
  const raw = String(id || '').split('@')[0]
  return raw.replace(/\D/g, '')
}
function prettyPhone(digits) {
  const d = String(digits || '').replace(/\D/g, '')
  if (!d) return ''
  if (d.length > 10) {
    const country = d.slice(0, d.length - 10)
    const rest = d.slice(-10)
    return `+${country} ${rest.slice(0, 5)} ${rest.slice(5)}`
  }
  return `+${d}`
}
function chatKind(chat) {
  if (!chat) return 'unknown'
  if (chat.isGroup || chat.kind === 'group') return 'group'
  if (chat.kind === 'individual') return 'direct'
  const id = String(chat.id || '')
  if (id.endsWith('@g.us')) return 'group'
  if (id.endsWith('@c.us') || id.endsWith('@s.whatsapp.net') || id.endsWith('@lid')) return 'direct'
  return 'unknown'
}
function chatTitle(chat) {
  if (!chat) return 'Unknown'
  const kind = chatKind(chat)
  const name = String(chat.name || '').trim()
  const digits = jidDigits(chat.id)
  if (kind === 'group') return name || digits || String(chat.id || 'Group')
  const looksLikeRawNumber = !name || /^\+?[\d\s-]+$/.test(name) || name === chat.id
  if (looksLikeRawNumber) return digits.length >= 8 ? prettyPhone(digits) : (name || String(chat.id || 'Unknown'))
  return name
}
function chatSubtitle(chat) {
  const kind = chatKind(chat)
  if (kind === 'group') return chat.lastMessage || 'Group'
  const digits = jidDigits(chat.id)
  if (digits.length >= 8) return prettyPhone(digits)
  return chat.lastMessage || 'WhatsApp'
}
function tsToMs(ts) {
  if (!ts) return 0
  const n = Number(ts)
  if (Number.isFinite(n) && n > 0) return n < 1e12 ? n * 1000 : n
  const d = new Date(ts).getTime()
  return Number.isNaN(d) ? 0 : d
}
const msgTimeMs = (m) => tsToMs(m?.timestamp) || tsToMs(m?.createdAt)
function fmtClockTime(ts) {
  const ms = tsToMs(ts)
  if (!ms) return ''
  const d = new Date(ms)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true })
}
function fmtChatTime(ts) {
  const ms = tsToMs(ts)
  if (!ms) return ''
  const d = new Date(ms)
  const now = new Date()
  if (d.toDateString() === now.toDateString()) return fmtClockTime(ms)
  const yest = new Date(now.getTime() - DAY_MS)
  if (d.toDateString() === yest.toDateString()) return 'Yesterday'
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })
}
function fmtDivider(ms) {
  return new Date(ms).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
}
function msgText(m) {
  const body = String(m?.body || '').trim()
  if (body) return body
  const t = String(m?.type || 'text')
  if (t === 'text') return ''
  return `[${t}]`
}

export default function HrWhatsAppPage() {
  const [assignments, setAssignments] = useState([])
  const [sessionId, setSessionId] = useState(null)
  const [bootLoading, setBootLoading] = useState(true)
  const [bootError, setBootError] = useState('')

  const [chats, setChats] = useState([])
  const [chatsLoading, setChatsLoading] = useState(false)
  const [chatError, setChatError] = useState('')
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('all')
  const [showArchived, setShowArchived] = useState(false)
  const [activeChatId, setActiveChatId] = useState(null)

  const [messages, setMessages] = useState([])
  const [msgLoading, setMsgLoading] = useState(false)
  const [msgError, setMsgError] = useState('')
  const [msgText, setMsgText] = useState('')
  const [sending, setSending] = useState(false)

  const [showInfo, setShowInfo] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [templateOpen, setTemplateOpen] = useState(false)

  const streamRef = useRef(null)
  const searchRef = useRef(null)

  // All gateway calls in this page go through the same session-scoped proxy
  // the FRO/HR WhatsApp workspace uses.
  useEffect(() => {
    setApiBaseUrl(`${API_BASE}/openwa-fro/gateway`)
  }, [])

  const readAssignments = useCallback(async () => {
    try {
      const data = await api('/openwa-assignments/mine', { cache: 'no-store' })
      const list = Array.isArray(data?.assignments) ? data.assignments : []
      setAssignments(list)
      setBootError(list.length ? '' : 'No WhatsApp session is assigned to you yet.')
      setSessionId((cur) => (cur && list.some((a) => a.sessionId === cur) ? cur : (list[0]?.sessionId || null)))
    } catch (err) {
      setBootError(err?.message || 'Could not load your WhatsApp numbers.')
    } finally {
      setBootLoading(false)
    }
  }, [])

  useEffect(() => {
    readAssignments()
    const timer = setInterval(readAssignments, 45000)
    const onFocus = () => readAssignments()
    window.addEventListener('focus', onFocus)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', onFocus)
    }
  }, [readAssignments])

  const session = useMemo(
    () => assignments.find((a) => a.sessionId === sessionId) || null,
    [assignments, sessionId]
  )

  // Load chats for the selected number.
  const loadChats = useCallback(async (sid, silent = false) => {
    if (!sid) return
    if (!silent) setChatsLoading(true)
    setChatError('')
    try {
      const list = await sessionApi.getChats(sid)
      setChats(Array.isArray(list) ? list : [])
    } catch (err) {
      if (!silent) {
        setChats([])
        setChatError(err?.message || 'Could not load chats')
      }
    } finally {
      if (!silent) setChatsLoading(false)
    }
  }, [])

  useEffect(() => {
    setChats([])
    setActiveChatId(null)
    setMessages([])
    setChatError('')
    if (!session?.sessionId) return
    loadChats(session.sessionId)
  }, [session?.sessionId, loadChats])

  const archivedCount = useMemo(() => chats.filter((c) => c.archived).length, [chats])

  const visibleChats = useMemo(() => {
    const q = search.trim().toLowerCase()
    return chats
      .filter((c) => (showArchived ? !!c.archived : !c.archived))
      .filter((c) => {
        if (filter === 'unread') return (Number(c.unreadCount) || 0) > 0
        if (filter === 'all') return true
        return chatKind(c) === filter
      })
      .filter((c) => {
        if (!q) return true
        const hay = [c.name, c.id, jidDigits(c.id), chatTitle(c), c.lastMessage]
          .map((v) => String(v || '').toLowerCase())
        return hay.some((v) => v.includes(q))
      })
      .sort((a, b) => tsToMs(b.timestamp) - tsToMs(a.timestamp))
  }, [chats, showArchived, filter, search])

  const activeChat = useMemo(
    () => chats.find((c) => c.id === activeChatId) || null,
    [chats, activeChatId]
  )

  // Load the selected conversation.
  const loadMessages = useCallback(async (sid, chatId, silent = false) => {
    if (!sid || !chatId) return
    if (!silent) setMsgLoading(true)
    setMsgError('')
    try {
      const res = await sessionApi.getChatMessages(sid, chatId, 100, 0)
      const list = Array.isArray(res?.messages) ? res.messages : Array.isArray(res) ? res : []
      const sorted = [...list].sort((a, b) => msgTimeMs(a) - msgTimeMs(b))
      setMessages(sorted)
    } catch (err) {
      if (!silent) {
        setMessages([])
        setMsgError(err?.message || 'Could not load messages')
      }
    } finally {
      if (!silent) setMsgLoading(false)
    }
  }, [])

  useEffect(() => {
    setMessages([])
    setMsgError('')
    setShowInfo(false)
    setMenuOpen(false)
    setTemplateOpen(false)
    if (!session?.sessionId || !activeChatId) return undefined
    loadMessages(session.sessionId, activeChatId)
    // Clear the unread badge once the thread is opened.
    const chat = chats.find((c) => c.id === activeChatId)
    if (chat && Number(chat.unreadCount) > 0) {
      sessionApi.markChatRead(session.sessionId, activeChatId).then(() => {
        setChats((prev) => prev.map((c) => (c.id === activeChatId ? { ...c, unreadCount: 0 } : c)))
      }).catch(() => {})
    }
    const poll = setInterval(() => { loadMessages(session.sessionId, activeChatId, true) }, 20000)
    return () => clearInterval(poll)
  }, [session?.sessionId, activeChatId, loadMessages]) // eslint-disable-line react-hooks/exhaustive-deps

  // Keep the latest message in view.
  useEffect(() => {
    const el = streamRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [messages, activeChatId, msgLoading])

  const sendMessage = async (e) => {
    e?.preventDefault?.()
    const text = msgText.trim()
    if (!text || !session?.sessionId || !activeChatId || sending) return
    setSending(true)
    setTemplateOpen(false)
    try {
      await messageApi.sendText(session.sessionId, activeChatId, text)
      setMsgText('')
      await loadMessages(session.sessionId, activeChatId, true)
      await loadChats(session.sessionId, true)
    } catch (err) {
      toast(err?.message || 'Could not send the message', 'error')
    } finally {
      setSending(false)
    }
  }

  const toggleArchive = async () => {
    if (!session?.sessionId || !activeChat) return
    setMenuOpen(false)
    try {
      await sessionApi.archiveChat(session.sessionId, activeChat.id, !activeChat.archived)
      toast(activeChat.archived ? 'Chat unarchived.' : 'Chat archived.', 'success')
      await loadChats(session.sessionId, true)
      if (!activeChat.archived) setActiveChatId(null)
    } catch (err) {
      toast(err?.message || 'Could not update the chat', 'error')
    }
  }

  // Message stream with date dividers.
  const streamItems = useMemo(() => {
    const items = []
    let lastDay = null
    messages.forEach((m) => {
      const ms = msgTimeMs(m)
      if (ms) {
        const day = new Date(ms).toDateString()
        if (day !== lastDay) {
          items.push({ kind: 'divider', key: `d-${ms}-${items.length}`, label: fmtDivider(ms) })
          lastDay = day
        }
      }
      items.push({ kind: 'msg', key: m.id || `m-${items.length}`, msg: m })
    })
    return items
  }, [messages])

  if (bootLoading) {
    return (
      <div className="hrwa-page" aria-busy="true" aria-label="Loading WhatsApp">
        <section className="hrwa-shell" role="status">
          <span className="hrwa-sr">Loading your WhatsApp numbers…</span>
          {/* Left pane skeleton */}
          <div className="hrwa-left">
            <div className="hrwa-channel-head">
              <div className="hrwa-channel-id">
                <span className="hrwa-sk hrwa-sk-ico" />
                <div className="hrwa-channel-copy" style={{ gap: 5 }}>
                  <span className="hrwa-sk" style={{ width: 108, height: 12 }} />
                  <span className="hrwa-sk" style={{ width: 80, height: 9 }} />
                </div>
              </div>
              <span className="hrwa-sk" style={{ width: 32, height: 32, borderRadius: 8 }} />
            </div>
            <div className="hrwa-left-tools">
              <span className="hrwa-sk" style={{ width: '100%', height: 30, borderRadius: 8 }} />
              <div className="hrwa-filters">
                {[40, 58, 46, 54, 48, 44].map((w, i) => (
                  <span key={i} className="hrwa-sk" style={{ width: w, height: 21, borderRadius: 999 }} />
                ))}
              </div>
            </div>
            <div className="hrwa-archived" style={{ cursor: 'default' }}>
              <span className="hrwa-sk" style={{ width: 92, height: 12 }} />
              <span className="hrwa-sk" style={{ width: 20, height: 12 }} />
            </div>
            <div className="hrwa-thread-list">
              {Array.from({ length: 7 }).map((_, i) => (
                <div key={i} className="hrwa-thread-sk">
                  <span className="hrwa-sk" style={{ width: 34, height: 34, borderRadius: 999, flexShrink: 0 }} />
                  <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                      <span className="hrwa-sk" style={{ width: `${42 + (i % 3) * 12}%`, height: 11 }} />
                      <span className="hrwa-sk" style={{ width: 34, height: 9 }} />
                    </div>
                    <span className="hrwa-sk" style={{ width: `${58 + (i % 4) * 8}%`, height: 9 }} />
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Right pane skeleton */}
          <div className="hrwa-right">
            <div className="hrwa-chat-head">
              <div className="hrwa-chat-id">
                <span className="hrwa-sk hrwa-sk-ico" />
                <div className="hrwa-channel-copy" style={{ gap: 5 }}>
                  <span className="hrwa-sk" style={{ width: 150, height: 13 }} />
                  <span className="hrwa-sk" style={{ width: 110, height: 9 }} />
                </div>
              </div>
              <span className="hrwa-sk" style={{ width: 32, height: 32, borderRadius: 8 }} />
            </div>
            <div className="hrwa-stream" aria-hidden="true">
              <div className="hrwa-sk-row is-in">
                <span className="hrwa-sk" style={{ width: '46%', height: 46, borderRadius: 12 }} />
              </div>
              <div className="hrwa-sk-row is-out">
                <span className="hrwa-sk" style={{ width: '34%', height: 40, borderRadius: 12 }} />
              </div>
              <div className="hrwa-sk-row is-in">
                <span className="hrwa-sk" style={{ width: '56%', height: 58, borderRadius: 12 }} />
              </div>
              <div className="hrwa-sk-row is-out">
                <span className="hrwa-sk" style={{ width: '42%', height: 46, borderRadius: 12 }} />
              </div>
              <div className="hrwa-sk-row is-in">
                <span className="hrwa-sk" style={{ width: '38%', height: 40, borderRadius: 12 }} />
              </div>
              <div className="hrwa-sk-row is-out">
                <span className="hrwa-sk" style={{ width: '28%', height: 40, borderRadius: 12 }} />
              </div>
            </div>
            <div className="hrwa-composer">
              <span className="hrwa-sk" style={{ width: 36, height: 36, borderRadius: 8 }} />
              <span className="hrwa-sk" style={{ flex: 1, height: 38, borderRadius: 8 }} />
              <span className="hrwa-sk" style={{ width: 40, height: 40, borderRadius: 999 }} />
            </div>
          </div>
        </section>
      </div>
    )
  }

  if (!session) {
    return (
      <div className="hrwa-page">
        <section className="hrwa-shell">
          <div className="hrwa-state">
            <span className="hrwa-state-ico"><span className="material-symbols-outlined" aria-hidden="true">forum</span></span>
            <h2>WhatsApp</h2>
            <p>{bootError || 'No WhatsApp session is assigned to you yet.'}</p>
          </div>
        </section>
      </div>
    )
  }

  const sessionDigits = jidDigits(session.sessionId)
  const sessionTitle = session.sessionName || session.stations?.[0]?.station || session.department || 'WhatsApp'
  const sessionPhone = sessionDigits.length >= 10
    ? `IN ${prettyPhone(sessionDigits)}`
    : (session.station || session.stations?.[0]?.station || 'WhatsApp Desk')

  return (
    <div className="hrwa-page">
      <section className="hrwa-shell" aria-label="WhatsApp Desk">
        {/* ── Left pane: channel + thread directory ── */}
        <div className="hrwa-left">
          <div className="hrwa-channel-head">
            <div className="hrwa-channel-id">
              <span className="hrwa-channel-ico"><span className="material-symbols-outlined" aria-hidden="true">forum</span></span>
              <div className="hrwa-channel-copy">
                <div className="hrwa-channel-name-row">
                  <h1>{sessionTitle}</h1>
                  <span className="hrwa-pill is-sky">ONLINE</span>
                </div>
                <span className="hrwa-channel-sub">{sessionPhone}</span>
              </div>
            </div>
            <button
              type="button" className="hrwa-icon-btn"
              aria-label="Search or start a chat"
              title="Find a chat"
              onClick={() => searchRef.current?.focus()}
            >
              <span className="material-symbols-outlined" aria-hidden="true">add_comment</span>
            </button>
          </div>

          <div className="hrwa-left-tools">
            <label className="hrwa-search">
              <span className="material-symbols-outlined" aria-hidden="true">search</span>
              <input
                ref={searchRef}
                type="search"
                placeholder="Search chats..."
                aria-label="Search chats"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
            <div className="hrwa-filters" role="tablist" aria-label="Chat filters">
              {FILTERS.map((f) => (
                <button
                  key={f.key} type="button" role="tab"
                  aria-selected={filter === f.key}
                  className={`hrwa-filter${filter === f.key ? ' is-active' : ''}`}
                  onClick={() => setFilter(f.key)}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            className={`hrwa-archived${showArchived ? ' is-active' : ''}`}
            onClick={() => setShowArchived((v) => !v)}
            title={showArchived ? 'Back to inbox chats' : 'Show archived chats'}
          >
            <span className="hrwa-archived-left">
              <span className="material-symbols-outlined" aria-hidden="true">{showArchived ? 'inbox' : 'archive'}</span>
              <span>{showArchived ? 'Inbox chats' : 'Archived'}</span>
            </span>
            <span className="hrwa-archived-count">{archivedCount}</span>
          </button>

          <div className="hrwa-thread-list">
            {chatsLoading && (
              <div className="hrwa-thread-sk-wrap">
                {Array.from({ length: 6 }).map((_, i) => (
                  <div key={i} className="hrwa-thread-sk">
                    <span className="hrwa-sk" style={{ width: 40, height: 40, borderRadius: 999, flexShrink: 0 }} />
                    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <span className="hrwa-sk" style={{ width: `${46 + (i % 3) * 14}%`, height: 11 }} />
                      <span className="hrwa-sk" style={{ width: '65%', height: 9 }} />
                    </div>
                  </div>
                ))}
              </div>
            )}

            {!chatsLoading && chatError && (
              <div className="hrwa-inline-error">
                <span>{chatError}</span>
                <button type="button" className="hrwa-small-btn" onClick={() => loadChats(session.sessionId)}>Retry</button>
              </div>
            )}

            {!chatsLoading && !chatError && visibleChats.length === 0 && (
              <div className="hrwa-empty-list">
                <span className="material-symbols-outlined" aria-hidden="true">chat_bubble</span>
                <b>{showArchived ? 'No archived chats' : 'No chats found'}</b>
                <p>{search.trim() || filter !== 'all' ? 'Try another search or filter.' : 'New conversations will appear here.'}</p>
              </div>
            )}

            {!chatsLoading && visibleChats.map((chat, idx) => {
              const kind = chatKind(chat)
              const unread = Number(chat.unreadCount) || 0
              const isActive = chat.id === activeChatId
              const title = chatTitle(chat)
              const sub = chat.lastMessage ? String(chat.lastMessage) : 'No messages yet'
              const avatarInitial = (title.replace(/[^\p{L}\p{N}]+/gu, '').charAt(0) || '?').toUpperCase()
              const tone = kind === 'group' ? 'is-sky' : kind === 'unknown' ? (idx % 2 === 0 ? 'is-amber' : 'is-red') : (idx % 2 === 0 ? 'is-red' : 'is-amber')
              return (
                <button
                  key={chat.id}
                  type="button"
                  className={`hrwa-thread-btn${isActive ? ' is-active' : ''}`}
                  onClick={() => setActiveChatId(chat.id)}
                >
                  <span className={`hrwa-avatar ${tone}`}>
                    {kind === 'group'
                      ? <span className="material-symbols-outlined" aria-hidden="true">groups</span>
                      : /[A-Za-z]/.test(title) && !/^\+/.test(title)
                        ? <span className="hrwa-initials">{avatarInitial}</span>
                        : <span className="material-symbols-outlined" aria-hidden="true">person</span>}
                  </span>
                  <span className="hrwa-thread-body">
                    <span className="hrwa-thread-top">
                      <b className="hrwa-thread-name">{title}</b>
                      {kind === 'group'
                        ? <span className="hrwa-tag">Group</span>
                        : <span className={`hrwa-thread-time${unread > 0 ? ' is-unread' : ''}`}>{fmtChatTime(chat.timestamp)}</span>}
                    </span>
                    <span className="hrwa-thread-bottom">
                      <span className={`hrwa-thread-msg${!chat.lastMessage ? ' is-empty' : ''}${unread > 0 ? ' is-unread' : ''}`}>{sub}</span>
                      {unread > 0
                        ? <span className="hrwa-unread">{unread}</span>
                        : <span className="material-symbols-outlined hrwa-keep" aria-hidden="true">{chat.pinned ? 'keep' : 'chevron_right'}</span>}
                    </span>
                  </span>
                </button>
              )
            })}
          </div>
        </div>

        {/* ── Right pane: active conversation ── */}
        <div className="hrwa-right">
          {!activeChat ? (
            <div className="hrwa-state">
              <span className="hrwa-state-ico"><span className="material-symbols-outlined" aria-hidden="true">chat</span></span>
              <h2>Select a chat</h2>
              <p>Pick a conversation from the list to read messages and reply.</p>
            </div>
          ) : (
            <>
              <div className="hrwa-chat-head">
                <div className="hrwa-chat-id">
                  <span className="hrwa-channel-ico is-small">
                    <span className="material-symbols-outlined" aria-hidden="true">{chatKind(activeChat) === 'group' ? 'groups' : 'forum'}</span>
                  </span>
                  <div className="hrwa-chat-copy">
                    <span className="hrwa-chat-title">{chatTitle(activeChat)}</span>
                    <span className="hrwa-chat-sub">{chatSubtitle(activeChat)}</span>
                  </div>
                </div>
                <div className="hrwa-chat-actions">
                  <div className="hrwa-menu-wrap">
                    <button
                      type="button" className="hrwa-icon-btn"
                      aria-label="Conversation options"
                      title="Conversation options"
                      onClick={() => setMenuOpen((v) => !v)}
                    >
                      <span className="material-symbols-outlined" aria-hidden="true">more_horiz</span>
                    </button>
                    {menuOpen && (
                      <div className="hrwa-menu" role="menu">
                        <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); loadMessages(session.sessionId, activeChatId) }}>
                          <span className="material-symbols-outlined" aria-hidden="true">refresh</span>
                          <span>Reload conversation</span>
                        </button>
                        <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); sessionApi.markChatRead(session.sessionId, activeChat.id).then(() => loadChats(session.sessionId, true)).catch(() => {}) }}>
                          <span className="material-symbols-outlined" aria-hidden="true">mark_chat_unread</span>
                          <span>Refresh chat list</span>
                        </button>
                        <button type="button" role="menuitem" onClick={toggleArchive}>
                          <span className="material-symbols-outlined" aria-hidden="true">{activeChat.archived ? 'unarchive' : 'archive'}</span>
                          <span>{activeChat.archived ? 'Unarchive chat' : 'Archive chat'}</span>
                        </button>
                      </div>
                    )}
                  </div>
                  <button
                    type="button" className="hrwa-icon-btn"
                    aria-label="Toggle contact panel"
                    aria-pressed={showInfo}
                    title="Toggle contact panel"
                    onClick={() => setShowInfo((v) => !v)}
                  >
                    <span className="material-symbols-outlined" aria-hidden="true">dock_to_right</span>
                  </button>
                </div>
              </div>

              {showInfo && (
                <div className="hrwa-info-panel">
                  <span><i>CHAT ID</i>{activeChat.id}</span>
                  <span><i>TYPE</i>{chatKind(activeChat) === 'group' ? 'Group' : chatKind(activeChat) === 'direct' ? '1:1 chat' : 'Unknown'}</span>
                  <span><i>NAME</i>{chatTitle(activeChat)}</span>
                  <span><i>UNREAD</i>{Number(activeChat.unreadCount) || 0}</span>
                </div>
              )}

              <div className="hrwa-stream" ref={streamRef}>
                {msgLoading && (
                  <div className="hrwa-msg-sk-wrap" role="status">
                    <span className="hrwa-sr">Loading messages…</span>
                    <div className="hrwa-sk-row is-in"><span className="hrwa-sk" style={{ width: '44%', height: 42, borderRadius: 12 }} /></div>
                    <div className="hrwa-sk-row is-out"><span className="hrwa-sk" style={{ width: '32%', height: 38, borderRadius: 12 }} /></div>
                    <div className="hrwa-sk-row is-in"><span className="hrwa-sk" style={{ width: '54%', height: 54, borderRadius: 12 }} /></div>
                    <div className="hrwa-sk-row is-out"><span className="hrwa-sk" style={{ width: '36%', height: 38, borderRadius: 12 }} /></div>
                  </div>
                )}
                {!msgLoading && msgError && (
                  <div className="hrwa-stream-state is-error">
                    <span>{msgError}</span>
                    <button type="button" className="hrwa-small-btn" onClick={() => loadMessages(session.sessionId, activeChatId)}>Retry</button>
                  </div>
                )}
                {!msgLoading && !msgError && streamItems.length === 0 && (
                  <div className="hrwa-stream-state">
                    <span className="hrwa-day-pill">No messages yet</span>
                  </div>
                )}
                {!msgLoading && !msgError && streamItems.map((item) => {
                  if (item.kind === 'divider') {
                    return <div key={item.key} className="hrwa-divider-wrap"><span className="hrwa-day-pill">{item.label}</span></div>
                  }
                  const m = item.msg
                  const outgoing = m.direction === 'outgoing'
                  const text = msgText(m)
                  const time = fmtClockTime(msgTimeMs(m))
                  const statusIcon = m.status === 'failed' ? 'error' : (m.status === 'read' || m.status === 'delivered' || m.status === 'sent') ? 'done_all' : 'schedule'
                  return (
                    <div key={item.key} className={`hrwa-msg-row${outgoing ? ' is-out' : ' is-in'}`}>
                      <div className={`hrwa-bubble${outgoing ? ' is-out' : ' is-in'}`}>
                        {text ? <span className="hrwa-bubble-text">{text}</span> : null}
                        <span className="hrwa-bubble-meta">
                          <span>{time}</span>
                          {outgoing && (
                            <span className={`material-symbols-outlined hrwa-tick${m.status === 'read' ? ' is-read' : ''}`} aria-hidden="true">{statusIcon}</span>
                          )}
                        </span>
                      </div>
                    </div>
                  )
                })}
              </div>

              <form className="hrwa-composer" onSubmit={sendMessage}>
                <button
                  type="button" className="hrwa-composer-ico"
                  aria-label="Attach file" title="Attach file"
                  onClick={() => toast('File sharing is available from the full WhatsApp desk.', 'info')}
                >
                  <span className="material-symbols-outlined" aria-hidden="true">add</span>
                </button>
                <div className="hrwa-menu-wrap">
                  <button
                    type="button" className="hrwa-composer-ico"
                    aria-label="Insert template" title="Insert template"
                    onClick={() => setTemplateOpen((v) => !v)}
                  >
                    <span className="material-symbols-outlined" aria-hidden="true">description</span>
                  </button>
                  {templateOpen && (
                    <div className="hrwa-menu is-up" role="menu">
                      {TEMPLATES.map((t) => (
                        <button key={t} type="button" role="menuitem" onClick={() => { setMsgText(t); setTemplateOpen(false) }}>
                          <span>{t}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <input
                  type="text"
                  className="hrwa-input"
                  placeholder="Type a message..."
                  aria-label="Type a message"
                  value={msgText}
                  onChange={(e) => setMsgText(e.target.value)}
                />
                <button
                  type="button" className="hrwa-composer-ico"
                  aria-label="Insert emoji" title="Insert emoji"
                  onClick={() => setMsgText((v) => `${v}🙂`)}
                >
                  <span className="material-symbols-outlined" aria-hidden="true">sentiment_satisfied</span>
                </button>
                <button type="submit" className="hrwa-send" aria-label="Send message" disabled={sending || !msgText.trim()}>
                  <span className="material-symbols-outlined" aria-hidden="true">{sending ? 'hourglass_top' : 'send'}</span>
                </button>
              </form>
            </>
          )}
        </div>
      </section>
    </div>
  )
}
