import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useUcs } from '../../../store'
import { toast } from '../../../components/Toast'
import { chatApi, isAuthError, CHAT_PAGE_SIZE } from '../../../components/chat/chatApi'
import { resolveChatIdentity, isChatAdmin, roleLabel } from '../../../components/chat/chatIdentity'
import { formatListTime, formatTime, formatDayLabel } from '../../../components/chat/chatTime'
import './hrChat.css'

function initialsOf(name) {
  return String(name || '').trim().split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?'
}
function attachmentsOf(m) {
  const list = []
  if (Array.isArray(m?.gallery) && m.gallery.length) {
    m.gallery.forEach((att) => { if (att) list.push(att) })
  } else if (m?.attachment) {
    list.push(m.attachment)
  }
  return list
}
function writeLabel(convo) {
  if (!convo || convo.kind !== 'group') return 'Direct message'
  if (convo.write_mode === 'selected' || convo.write_mode === 'selected_depts') return 'Selected members only'
  if (convo.post_policy === 'admins_only') return 'Admins can post'
  return 'Open to all members'
}

export default function HrChatPage() {
  const { user } = useUcs()
  const me = useMemo(() => resolveChatIdentity(user), [user])

  const [conversations, setConversations] = useState([])
  const [status, setStatus] = useState('loading') // loading | ready | locked | error
  const [error, setError] = useState('')
  const [activeId, setActiveId] = useState(null)
  const [query, setQuery] = useState('')
  const [typeFilter, setTypeFilter] = useState('all')

  const [messages, setMessages] = useState([])
  const [msgStatus, setMsgStatus] = useState('idle') // idle | loading | ready | locked | error
  const [msgError, setMsgError] = useState('')
  const [draft, setDraft] = useState('')
  const [file, setFile] = useState(null)
  const [sending, setSending] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [chatSearch, setChatSearch] = useState('')

  const feedRef = useRef(null)
  const fileRef = useRef(null)

  const loadConversations = useCallback(async () => {
    if (!me.uid) return
    setStatus('loading')
    setError('')
    try {
      const list = await chatApi.listConversations(me)
      const arr = Array.isArray(list) ? list : []
      setConversations(arr)
      setStatus('ready')
      setActiveId((prev) => {
        if (prev && arr.some((c) => c.id === prev)) return prev
        const notices = arr.find((c) => c.kind === 'group' && /notice/i.test(String(c.title || '')))
        return notices?.id || arr.find((c) => c.kind === 'group')?.id || arr[0]?.id || null
      })
    } catch (e) {
      setError(e.message || 'Could not load conversations.')
      setStatus(isAuthError(e) ? 'locked' : 'error')
    }
  }, [me])

  useEffect(() => { loadConversations() }, [loadConversations])

  const refreshConversations = useCallback(async () => {
    if (!me.uid) return
    try {
      const list = await chatApi.listConversations(me)
      if (Array.isArray(list)) setConversations(list)
    } catch { /* keep current list */ }
  }, [me])

  const active = useMemo(
    () => conversations.find((c) => c.id === activeId) || null,
    [conversations, activeId]
  )

  const loadMessages = useCallback(async (convoId, { silent = false } = {}) => {
    if (!convoId || !me.uid) return
    if (!silent) { setMsgStatus('loading'); setMsgError('') }
    try {
      const res = await chatApi.getMessages(me, convoId, { limit: CHAT_PAGE_SIZE })
      const list = Array.isArray(res?.messages) ? res.messages : []
      const sorted = [...list].sort((a, b) => new Date(a.created_at || 0) - new Date(b.created_at || 0))
      setMessages(sorted)
      setMsgStatus('ready')
      const last = sorted[sorted.length - 1]
      if (last) {
        chatApi.markRead(me, convoId, last.id).catch(() => {})
        setConversations((prev) => prev.map((c) => (c.id === convoId ? { ...c, unread_count: 0 } : c)))
      }
    } catch (e) {
      if (!silent) {
        setMsgError(e.message || 'Could not load messages.')
        setMsgStatus(isAuthError(e) ? 'locked' : 'error')
      }
    }
  }, [me])

  useEffect(() => {
    setMessages([])
    setDraft('')
    setFile(null)
    setChatSearch('')
    setSearchOpen(false)
    setMsgStatus('idle')
    setMsgError('')
    if (activeId) loadMessages(activeId)
  }, [activeId, loadMessages])

  // Live updates: append new messages to the open room and keep the rail previews fresh.
  useEffect(() => {
    if (!me.uid) return undefined
    return chatApi.subscribe((evt) => {
      if (evt.type === 'conversation:created' && evt.conversation_id) {
        chatApi.rejoinRooms()
        refreshConversations()
      }
      if (evt.type === 'message:new' && evt.message) {
        const m = evt.message
        setConversations((prev) => prev.map((c) => {
          if (c.id !== m.conversation_id) return c
          return {
            ...c,
            last_message: {
              id: m.id,
              sender_name: m.sender_name,
              body: m.deleted_at
                ? 'This message was deleted'
                : m.notice_title
                  ? m.notice_title
                  : m.attachment && !m.body
                    ? (m.attachment.name || 'Attachment')
                    : m.body,
              created_at: m.created_at,
              deleted: !!m.deleted_at,
            },
            unread_count: m.sender_uid === me.uid ? c.unread_count : (m.conversation_id === activeId ? 0 : (c.unread_count || 0) + 1),
          }
        }))
        if (m.conversation_id === activeId) {
          setMessages((prev) => (prev.some((x) => x.id === m.id) ? prev : [...prev, m]))
          chatApi.markRead(me, activeId, m.id).catch(() => {})
        }
      }
    })
  }, [me, activeId, refreshConversations])

  const canWriteHere = useMemo(() => {
    if (!active) return false
    if (active.kind === 'group') {
      if (active.post_policy === 'admins_only') return isChatAdmin(me.role)
      if (active.write_mode === 'selected' || active.write_mode === 'selected_depts') {
        return isChatAdmin(me.role) || !!active.my_can_post
      }
      return me.canPost
    }
    return me.canPost
  }, [me, active])

  const groups = useMemo(() => conversations.filter((c) => c.kind === 'group'), [conversations])
  const dms = useMemo(() => conversations.filter((c) => c.kind !== 'group'), [conversations])
  const counts = { all: conversations.length, channel: groups.length, direct: dms.length }

  const matchesQuery = (c) => {
    const q = query.trim().toLowerCase()
    if (!q) return true
    return String(c.title || '').toLowerCase().includes(q)
      || String(c.last_message?.body || '').toLowerCase().includes(q)
  }
  const shownGroups = typeFilter === 'direct' ? [] : groups.filter(matchesQuery)
  const shownDms = typeFilter === 'channel' ? [] : dms.filter(matchesQuery)

  const visibleMessages = useMemo(() => {
    const q = chatSearch.trim().toLowerCase()
    if (!q) return messages
    return messages.filter((m) => [m.body, m.notice_title, m.sender_name]
      .some((v) => String(v || '').toLowerCase().includes(q)))
  }, [messages, chatSearch])

  // Keep the newest post in view.
  useEffect(() => {
    const el = feedRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [visibleMessages, msgStatus, activeId])

  const selectConversation = (c) => {
    if (!c) return
    setActiveId(c.id)
    if (c.kind !== 'group') {
      setConversations((prev) => prev.map((x) => (x.id === c.id ? { ...x, unread_count: 0 } : x)))
      return
    }
    if ((c.unread_count || 0) > 0) {
      setConversations((prev) => prev.map((x) => (x.id === c.id ? { ...x, unread_count: 0 } : x)))
    }
  }

  const sendMessage = async (e) => {
    e?.preventDefault?.()
    const body = draft.trim()
    if (!active || sending || !canWriteHere) return
    if (!body && !file) return
    setSending(true)
    try {
      const clientId = `local-${Date.now()}-${Math.random().toString(36).slice(2)}`
      await chatApi.sendMessage(me, active.id, { body, file, clientId })
      setDraft('')
      setFile(null)
      if (fileRef.current) fileRef.current.value = ''
      await loadMessages(active.id, { silent: true })
      await refreshConversations()
    } catch (err) {
      toast(err.message || 'Could not send the message', 'error')
    } finally {
      setSending(false)
    }
  }

  const renderChannelCard = (c) => {
    const last = c.last_message
    const isActive = c.id === activeId
    const unread = Number(c.unread_count) || 0
    const isGroup = c.kind === 'group'
    const adminsOnly = isGroup && (c.post_policy === 'admins_only' || c.write_mode === 'selected' || c.write_mode === 'selected_depts')
    const preview = last
      ? (last.body || (last.deleted ? 'This message was deleted' : 'Attachment'))
      : 'No messages yet'
    return (
      <button
        key={c.id}
        type="button"
        className={`hrc-channel${isActive ? ' is-active' : ''}`}
        aria-current={isActive ? 'true' : 'false'}
        onClick={() => selectConversation(c)}
      >
        <span className={`hrc-channel-ico${isActive ? ' is-active' : ''}`}>
          <span className="material-symbols-outlined" aria-hidden="true">{isGroup ? (adminsOnly ? 'campaign' : 'tag') : 'person'}</span>
        </span>
        <span className="hrc-channel-body">
          <span className="hrc-channel-top">
            <b>{c.title || (isGroup ? 'Channel' : 'Direct message')}</b>
            {last && <span className="hrc-channel-time">{formatListTime(last.created_at)}</span>}
          </span>
          <span className="hrc-channel-preview">{preview}</span>
          <span className="hrc-channel-members">
            <span>{isGroup ? `${Number(c.member_count) || 0} members` : 'Direct message'}</span>
            {unread > 0 && <span className="hrc-unread">{unread > 99 ? '99+' : unread}</span>}
          </span>
        </span>
      </button>
    )
  }

  const renderPost = (m) => {
    const own = m.sender_uid === me.uid
    const sender = own ? (m.sender_name || me.name || 'You') : (m.sender_name || 'Staff')
    const role = roleLabel(m.sender_role) || (own ? me.roleLabel : 'Staff')
    const atts = m.deleted_at ? [] : attachmentsOf(m)
    const hasContent = m.body || m.notice_title || atts.length
    return (
      <div key={m.id || `${m.created_at}-${m.client_id || ''}`} className="hrc-post">
        <span className={`hrc-post-avatar${m.is_notice ? ' is-notice' : ''}`}>{initialsOf(sender)}</span>
        <div className="hrc-post-body">
          <div className="hrc-post-head">
            <b>{own ? 'You' : sender}</b>
            <span className="hrc-post-role">{role}</span>
            <span className="hrc-post-time">{formatTime(m.created_at)}</span>
          </div>
          <div className={`hrc-post-card${m.is_notice ? ' is-notice' : ''}`}>
            {m.deleted_at ? (
              <p className="hrc-post-text is-muted">This message was deleted</p>
            ) : (
              <>
                {m.is_notice && m.notice_title && <p className="hrc-notice-title">{m.notice_title}</p>}
                {m.body && <p className="hrc-post-text">{m.body}</p>}
                {atts.map((att, i) => (
                  <a
                    key={i}
                    className="hrc-attachment"
                    href={att.url || undefined}
                    target="_blank"
                    rel="noreferrer"
                    onClick={(e) => { if (!att.url) e.preventDefault() }}
                  >
                    <span className="hrc-attachment-ico">
                      <span className="material-symbols-outlined" aria-hidden="true">description</span>
                    </span>
                    <span className="hrc-attachment-copy">
                      <b>{att.name || 'Attachment'}</b>
                      <span>{att.mime ? String(att.mime).split('/')[1]?.toUpperCase() || 'FILE' : 'Attachment'}</span>
                    </span>
                  </a>
                ))}
                {!hasContent && <p className="hrc-post-text is-muted">Empty message</p>}
              </>
            )}
            <div className="hrc-post-foot">
              <span>{own ? 'Sent' : 'Received'}</span>
              {own && <span className="material-symbols-outlined" aria-hidden="true">done</span>}
            </div>
          </div>
        </div>
      </div>
    )
  }

  if (status === 'loading' && !conversations.length) {
    return (
      <div className="hrc-page">
        <section className="hrc-shell">
          <div className="hrc-state">
            <span className="hrc-spinner" aria-hidden="true" />
            <p>Loading conversations…</p>
          </div>
        </section>
      </div>
    )
  }

  if (status === 'locked' || status === 'error') {
    return (
      <div className="hrc-page">
        <section className="hrc-shell">
          <div className="hrc-state">
            <span className="hrc-state-ico"><span className="material-symbols-outlined" aria-hidden="true">forum</span></span>
            <h2>UCS Chat</h2>
            <p>{error || 'You do not have access to these conversations.'}</p>
            {status === 'error' && <button type="button" className="hrc-btn" onClick={loadConversations}>Try again</button>}
          </div>
        </section>
      </div>
    )
  }

  const activeIsGroup = active ? active.kind === 'group' : false
  const activeMembers = Number(active?.member_count) || 0
  const activeSubtitle = active
    ? (activeIsGroup ? `${activeMembers} members · ${writeLabel(active)}` : 'Direct message')
    : ''
  const activeBadge = activeIsGroup ? 'Group Channel' : 'Direct'

  return (
    <div className="hrc-page">
      <section className="hrc-shell" aria-label="UCS Chat Channels">
        {/* Left pane: channels & rooms */}
        <div className="hrc-left">
          <div className="hrc-left-tools">
            <label className="hrc-search">
              <span className="material-symbols-outlined" aria-hidden="true">search</span>
              <input
                type="search"
                placeholder="Search conversations..."
                aria-label="Search conversations"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
            <div className="hrc-filters" role="tablist" aria-label="Conversation filters">
              {[
                { key: 'all', label: 'All' },
                { key: 'channel', label: 'Channels' },
                { key: 'direct', label: 'Direct' },
              ].map((f) => (
                <button
                  key={f.key} type="button" role="tab"
                  aria-selected={typeFilter === f.key}
                  className={`hrc-filter${typeFilter === f.key ? ' is-active' : ''}`}
                  onClick={() => setTypeFilter(f.key)}
                >
                  {f.label} ({counts[f.key] || 0})
                </button>
              ))}
            </div>
          </div>

          {!me.canDm && (
            <div className="hrc-readonly">
              <span className="material-symbols-outlined" aria-hidden="true">lock</span>
              <span>Read-only — you can follow the rooms below</span>
            </div>
          )}

          <div className="hrc-left-list">
            {typeFilter !== 'direct' && (
              <>
                <span className="hrc-list-label">CHANNELS</span>
                <div className="hrc-channel-list">
                  {shownGroups.map(renderChannelCard)}
                  {!shownGroups.length && (
                    <p className="hrc-list-empty">{query.trim() ? 'No channels match your search.' : 'No channels yet.'}</p>
                  )}
                </div>
              </>
            )}
            {typeFilter !== 'channel' && shownDms.length > 0 && (
              <>
                <span className="hrc-list-label">DIRECT MESSAGES</span>
                <div className="hrc-channel-list">
                  {shownDms.map(renderChannelCard)}
                </div>
              </>
            )}
            {conversations.length === 0 && (
              <p className="hrc-list-empty">No conversations yet.</p>
            )}
          </div>
        </div>

        {/* Right pane: active channel feed */}
        <div className="hrc-right">
          {!active ? (
            <div className="hrc-state">
              <span className="hrc-state-ico"><span className="material-symbols-outlined" aria-hidden="true">forum</span></span>
              <h2>Select a channel</h2>
              <p>Pick a channel from the left to follow its posts.</p>
            </div>
          ) : (
            <>
              <div className="hrc-chat-head">
                <div className="hrc-chat-id">
                  <span className="hrc-chat-ico">
                    <span className="material-symbols-outlined" aria-hidden="true">{activeIsGroup ? 'campaign' : 'forum'}</span>
                  </span>
                  <div className="hrc-chat-copy">
                    <div className="hrc-chat-title-row">
                      <h1>{active.title || (activeIsGroup ? 'Channel' : 'Direct message')}</h1>
                      <span className="hrc-pill">{activeBadge}</span>
                    </div>
                    <span className="hrc-chat-sub">{activeSubtitle}</span>
                  </div>
                </div>
                <button
                  type="button"
                  className="hrc-icon-btn"
                  aria-label="Search in channel"
                  aria-pressed={searchOpen}
                  title="Search in channel"
                  onClick={() => { setSearchOpen((v) => !v); if (searchOpen) setChatSearch('') }}
                >
                  <span className="material-symbols-outlined" aria-hidden="true">search</span>
                </button>
              </div>

              {searchOpen && (
                <div className="hrc-chat-search">
                  <label className="hrc-search">
                    <span className="material-symbols-outlined" aria-hidden="true">search</span>
                    <input
                      type="search"
                      placeholder={`Search in ${active.title || 'channel'}...`}
                      aria-label="Search messages in this channel"
                      value={chatSearch}
                      onChange={(e) => setChatSearch(e.target.value)}
                    />
                  </label>
                </div>
              )}

              <div className="hrc-pinned">
                <div className="hrc-pinned-left">
                  <span className="material-symbols-outlined" aria-hidden="true">push_pin</span>
                  <span><strong>Pinned:</strong> Important updates in {active.title || 'this channel'} stay visible here.</span>
                </div>
                <span className="hrc-pinned-count">{activeIsGroup ? `${activeMembers} members` : 'Direct'}</span>
              </div>

              <div className="hrc-feed" ref={feedRef}>
                {msgStatus === 'loading' && (
                  <div className="hrc-feed-state"><span className="hrc-spinner" aria-hidden="true" /><span>Loading messages…</span></div>
                )}
                {msgStatus === 'locked' && (
                  <div className="hrc-feed-state"><span>You do not have access to this conversation.</span></div>
                )}
                {msgStatus === 'error' && (
                  <div className="hrc-feed-state is-error">
                    <span>{msgError}</span>
                    <button type="button" className="hrc-btn is-sm" onClick={() => loadMessages(activeId)}>Try again</button>
                  </div>
                )}
                {msgStatus === 'ready' && visibleMessages.length === 0 && (
                  <div className="hrc-feed-state">
                    <span className="hrc-feed-empty-ico"><span className="material-symbols-outlined" aria-hidden="true">forum</span></span>
                    <b>{chatSearch.trim() ? 'No matching messages' : `No messages yet in #${active.title || 'Channel'}`}</b>
                    <span>{chatSearch.trim() ? 'Try a different search term.' : 'Channel announcements and updates will appear here.'}</span>
                  </div>
                )}
                {msgStatus === 'ready' && visibleMessages.map((m, i) => {
                  const day = formatDayLabel(m.created_at)
                  const prev = i > 0 ? visibleMessages[i - 1] : null
                  const prevDay = prev ? formatDayLabel(prev.created_at) : null
                  return (
                    <div key={`wrap-${m.id || i}`}>
                      {day && day !== prevDay && (
                        <div className="hrc-day-wrap"><span className="hrc-day-pill">{day}</span></div>
                      )}
                      {renderPost(m)}
                    </div>
                  )
                })}
              </div>

              {activeIsGroup && active.post_policy === 'admins_only' && !canWriteHere && (
                <div className="hrc-locked-note">
                  <span className="material-symbols-outlined" aria-hidden="true">lock</span>
                  <span>Only admins can post in this channel.</span>
                </div>
              )}

              <form className="hrc-composer" onSubmit={sendMessage}>
                <input
                  ref={fileRef}
                  type="file"
                  style={{ display: 'none' }}
                  onChange={(e) => setFile(e.target.files?.[0] || null)}
                />
                <button
                  type="button"
                  className="hrc-composer-ico"
                  aria-label="Attach file"
                  title={canWriteHere ? 'Attach file' : 'Read-only channel'}
                  disabled={!canWriteHere}
                  onClick={() => fileRef.current?.click()}
                >
                  <span className="material-symbols-outlined" aria-hidden="true">attach_file</span>
                </button>
                <div className="hrc-composer-main">
                  {file && (
                    <span className="hrc-file-chip">
                      <span className="material-symbols-outlined" aria-hidden="true">description</span>
                      <span>{file.name}</span>
                      <button
                        type="button"
                        aria-label="Remove attachment"
                        onClick={() => { setFile(null); if (fileRef.current) fileRef.current.value = '' }}
                      >
                        <span className="material-symbols-outlined" aria-hidden="true">close</span>
                      </button>
                    </span>
                  )}
                  <input
                    type="text"
                    className="hrc-input"
                    placeholder={canWriteHere ? 'Write a message...' : 'Read-only channel'}
                    aria-label="Write a message"
                    value={draft}
                    disabled={!canWriteHere}
                    onChange={(e) => setDraft(e.target.value)}
                  />
                </div>
                <button
                  type="submit"
                  className="hrc-send"
                  disabled={!canWriteHere || sending || (!draft.trim() && !file)}
                >
                  <span>{sending ? 'Sending…' : 'Send'}</span>
                  <span className="material-symbols-outlined" aria-hidden="true">send</span>
                </button>
              </form>
            </>
          )}
        </div>
      </section>
    </div>
  )
}
