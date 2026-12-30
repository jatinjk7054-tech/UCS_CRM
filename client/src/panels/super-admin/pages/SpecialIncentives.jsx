import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { api } from '../../../api/auth'
import { useRealtime } from '../../../hooks/useRealtime'
import { toast } from '../../../components/Toast'
import ConfirmDialog from '../../../components/ConfirmDialog'
import {
  Trophy, ClockCounterClockwise, X, PencilSimple, Trash,
  Camera, Sparkle, PaperPlaneTilt, CheckCircle, CaretRight, ArrowsClockwise,
  FileText, Timer, Clock,
} from '@phosphor-icons/react'
import { Zap } from 'lucide-react'

const NGO_META = [
  { key: 'all', label: 'All NGOs', accent: '#1d4ed8' },
  { key: 'bsct', label: 'BSCT', accent: '#1d4ed8' },
  { key: 'aflf', label: 'AFLF', accent: '#0284c7' },
  { key: 'mann', label: 'MANN', accent: '#b45309' },
]

const RANK_META = [
  { color: '#b45309', bg: '#FEF3C7' },
  { color: '#475569', bg: '#f1f5f9' },
  { color: '#78350f', bg: '#FEF3C7' },
]

const fmt = (n) => {
  const v = Number(n)
  return (Number.isFinite(v) ? v : 0).toLocaleString('en-IN')
}
const money = (v) => `₹${fmt(v)}`
const fmtDate = (d) => {
  if (!d) return '—'
  const dt = new Date(d)
  if (Number.isNaN(dt.getTime())) return '—'
  return dt.toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true })
}
const fmtTimeOnly = (d) => {
  if (!d) return '—'
  const dt = new Date(d)
  if (Number.isNaN(dt.getTime())) return '—'
  return dt.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true })
}
// Never negative: a bad end_at pair must not render a negative duration.
const fmtElapsed = (start, end) => {
  const ms = new Date(end).getTime() - new Date(start).getTime()
  if (!Number.isFinite(ms) || ms <= 0) return ''
  const mins = Math.round(ms / 60000)
  const h = Math.floor(mins / 60)
  const m = mins % 60
  if (!h) return `${m}m`
  return m ? `${h}h ${m}m` : `${h}h`
}
const fmtSpan = (start, end) => {
  if (!start) return '—'
  const s = new Date(start)
  if (Number.isNaN(s.getTime())) return '—'
  const e = end ? new Date(end) : null
  if (!e || Number.isNaN(e.getTime())) return `${fmtDate(start)} → —`
  const right = s.toDateString() === e.toDateString() ? fmtTimeOnly(end) : fmtDate(end)
  const dur = fmtElapsed(start, end)
  return `${fmtDate(start)} → ${right}${dur ? ` · ${dur}` : ''}`
}
const pad2 = (n) => String(n).padStart(2, '0')
const todayLocal = () => {
  const d = new Date()
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
}
const DEFAULT_END_TIME = '19:00'
const toTimeInput = (d) => {
  if (!d) return ''
  const dt = new Date(d)
  if (Number.isNaN(dt.getTime())) return ''
  return `${pad2(dt.getHours())}:${pad2(dt.getMinutes())}`
}
const todayAt = (hhmm) => {
  if (!hhmm) return null
  const dt = new Date(`${todayLocal()}T${hhmm}`)
  return Number.isNaN(dt.getTime()) ? null : dt
}
const initialsOf = (name) => String(name || 'S')
  .split(' ')
  .slice(0, 2)
  .map((s) => s[0]).join('').toUpperCase()

const matchNgoId = (ngos, key) => {
  if (key === 'all') return null
  const found = (ngos || []).find((n) => String(n.name || '').toUpperCase().includes(key.toUpperCase() === 'AFLF' ? 'AFL' : key.toUpperCase()))
  return found ? found.id : null
}

/* ─── Avatar ─── */
function Avatar({ url, name, size = 30 }) {
  const [err, setErr] = useState(false)
  useEffect(() => { setErr(false) }, [url])
  const box = { width: size, height: size, fontSize: Math.max(10, size * 0.36) }
  if (url && !err) {
    return <img src={url} alt={name} onError={() => setErr(true)} className="si-avatar" style={box} />
  }
  return <span className="si-avatar" style={box}>{initialsOf(name)}</span>
}

/* ─── Top-3 performer row ─── */
function TopRow({ p, i, max }) {
  const rank = RANK_META[i] || RANK_META[2]
  const pct = max > 0 ? Math.min(100, Math.round((Number(p.collected) || 0) / max * 100)) : 0
  return (
    <div className="si-top-row">
      <span className="si-rank" style={{ background: rank.bg, color: rank.color }}>{i + 1}</span>
      <Avatar url={p.photo_url} name={p.name} size={30} />
      <span className="si-top-name">{p.name}</span>
      <span className="si-top-money">{money(p.collected)}</span>
      <span className="si-top-bar"><span style={{ width: `${pct}%` }} /></span>
    </div>
  )
}

/* ─── One NGO leaderboard card (Top 3 only) ─── */
function NgoCard({ meta, rows, onViewAll }) {
  const top3 = (rows || []).slice(0, 3)
  const max = top3.length ? Math.max(...top3.map((p) => Number(p.collected) || 0)) : 0
  return (
    <div className="si-ngo-card">
      <div className="si-ngo-head">
        <span className="si-ngo-title">{meta.label}</span>
        <button type="button" className="si-link-btn" onClick={onViewAll}>
          View All <CaretRight size={12} weight="bold" />
        </button>
      </div>
      <div className="si-ngo-body">
        <div className="si-ngo-sub">Top 3 performers</div>
        {top3.length === 0 ? (
          <div className="si-ngo-empty">
            <div className="si-ngo-empty-title">No verified collections yet</div>
            <div className="si-ngo-empty-sub">Top 3 performers will appear here.</div>
          </div>
        ) : (
          top3.map((p, i) => <TopRow key={`${meta.key}-${p.worker_id || i}`} p={p} i={i} max={max} />)
        )}
      </div>
    </div>
  )
}

/* ─── Winner celebration composer ─── */
function WinnerComposer({ inc, onSent }) {
  const [photo, setPhoto] = useState(null)
  const [message, setMessage] = useState(inc.congrats_message || inc.message || '')
  const [aiBusy, setAiBusy] = useState(false)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const fileRef = useRef(null)

  const pickPhoto = (file) => {
    if (!file) return
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) { setError('Photo must be JPG, PNG or WEBP'); return }
    if (file.size > 5 * 1024 * 1024) { setError('Photo must be under 5MB'); return }
    setError('')
    const reader = new FileReader()
    reader.onload = () => setPhoto({ dataUrl: reader.result, mime: file.type })
    reader.readAsDataURL(file)
  }

  const aiWrite = async () => {
    setAiBusy(true)
    setError('')
    try {
      const r = await api(`/incentive/special/${inc.id}/congrats`, { method: 'POST', _prefix: 'ucs' })
      if (r?.message) setMessage(r.message)
    } catch (e) { setError(e.message || 'AI write failed') }
    finally { setAiBusy(false) }
  }

  const send = async () => {
    setSending(true)
    setError('')
    try {
      let file_base64 = null
      let mime_type = null
      if (photo) {
        const parts = String(photo.dataUrl).split(',')
        file_base64 = parts[1] || null
        mime_type = photo.mime
      }
      await api(`/incentive/special/${inc.id}/celebrate`, {
        method: 'POST', _prefix: 'ucs',
        body: JSON.stringify({ file_base64, mime_type, message: message.trim() || '' }),
      })
      onSent()
    } catch (e) { setError(e.message || 'Send failed') }
    finally { setSending(false) }
  }

  return (
    <div className="inc-composer">
      {error && <div className="inc-inline-error">{error}</div>}
      <div className="inc-composer-row">
        <button type="button" className="inc-photo-btn" onClick={() => fileRef.current && fileRef.current.click()} disabled={sending} aria-label="Attach winner badge image">
          {photo ? <img src={photo.dataUrl} alt="Winner" /> : <Camera size={20} />}
        </button>
        <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" style={{ display: 'none' }}
          onChange={(e) => { pickPhoto(e.target.files && e.target.files[0]); e.target.value = '' }} />
        <textarea className="inc-composer-text" value={message} onChange={(e) => setMessage(e.target.value)} disabled={sending} rows={2}
          placeholder="Write a congratulation… or let AI write it" />
      </div>
      <div className="inc-composer-actions">
        <button type="button" className="inc-btn-ai" onClick={aiWrite} disabled={aiBusy || sending}>
          <Sparkle size={14} /> {aiBusy ? 'Writing…' : 'AI Write'}
        </button>
        <button type="button" className="inc-btn-send" onClick={send} disabled={sending}>
          <PaperPlaneTilt size={14} /> {sending ? 'Sending…' : 'Send to all panels'}
        </button>
      </div>
    </div>
  )
}

const STATUS_META = {
  active: { label: 'Live', cls: 'is-active' },
  won: { label: 'Won', cls: 'is-won' },
  verified: { label: 'Verified', cls: 'is-verified' },
  ended: { label: 'Ended', cls: 'is-ended' },
  cancelled: { label: 'Cancelled', cls: 'is-cancelled' },
}

function StatusPill({ status }) {
  const m = STATUS_META[status] || STATUS_META.ended
  return <span className={`inc-pill ${m.cls}`}>{m.label}</span>
}

/* ─── One history card (all business actions preserved) ─── */
function HistoryRow({ inc, busyId, onEdit, onCancel, onArchive, onDelete, onSent }) {
  const isArchived = !!inc.archived_at
  const showWinner = inc.status === 'won' || inc.status === 'verified'
  return (
    <article className={`si-hcard${isArchived ? ' is-archived' : ''}`}>
      <div className="si-hcard-top">
        <div className="si-hcard-main">
          <h3 className="si-hcard-title">{inc.title}</h3>
          <div className="si-hcard-meta">
            {inc.ngo_name || 'All NGOs'} · {money(inc.target_amount)} target · {money(inc.incentive_amount)} reward
          </div>
          <div className="si-hcard-time" title={`${fmtDate(inc.start_at)} → ${fmtDate(inc.end_at)}`}>
            <Clock size={14} />
            <span>{fmtSpan(inc.start_at, inc.end_at)}</span>
          </div>
        </div>
        <div className="si-hcard-actions">
          <StatusPill status={inc.status} />
          {!isArchived && inc.status === 'active' && (
            <>
              <button type="button" className="si-icon-btn" onClick={() => onEdit(inc)} title="Edit incentive" aria-label={`Edit ${inc.title}`}>
                <PencilSimple size={14} />
              </button>
              <button type="button" className="si-mini-btn is-cancel" onClick={() => onCancel(inc.id)} disabled={busyId === inc.id}>
                {busyId === inc.id ? '…' : 'Cancel'}
              </button>
            </>
          )}
          {!isArchived && showWinner && (
            <button type="button" className="si-mini-btn" onClick={() => onArchive(inc.id)} disabled={busyId === inc.id}>
              {busyId === inc.id ? '…' : 'Archive'}
            </button>
          )}
          <button type="button" className="si-icon-btn is-danger" onClick={() => onDelete(inc)} disabled={busyId === inc.id} title="Delete incentive" aria-label={`Delete ${inc.title}`}>
            <Trash size={15} />
          </button>
        </div>
      </div>

      {showWinner && (
        <div className="si-winner-banner">
          <Trophy size={16} weight="fill" />
          <span className="si-winner-name">{inc.winner_name || 'Winner'}</span>
          <span>
            · won {money(inc.incentive_amount)} · {inc.claim_status === 'verified'
              ? `Prize issued${inc.claimed_at ? ` ${fmtDate(inc.claimed_at)}` : ''}`
              : 'Prize pending verification'}
          </span>
        </div>
      )}

      {inc.status === 'won' && !inc.celebrated_at && (
        <WinnerComposer key={inc.id} inc={inc} onSent={onSent} />
      )}

      {inc.celebrated_at && (
        <div className="si-celebrated">
          <div className="si-celebrated-label">
            <CheckCircle size={14} weight="fill" /> Sent to all panels
          </div>
          <div className="si-celebrated-body">
            {inc.winner_photo_url && (
              <img src={inc.winner_photo_url} alt={inc.winner_name} className="si-celebrated-img" />
            )}
            <div className="si-celebrated-text">
              {inc.congrats_message || inc.message || 'Celebration sent to all panels.'}
            </div>
          </div>
        </div>
      )}
    </article>
  )
}

/* ─── Create / Edit incentive modal ─── */
function IncentiveModal({ initial, ngoOptions, saving, error, onSave, onClose }) {
  const [form, setForm] = useState(() => ({
    ngo_id: initial?.ngo_id || '',
    title: initial?.title || '',
    message: initial?.message || '',
    target_amount: initial?.target_amount ?? '',
    incentive_amount: initial?.incentive_amount ?? '',
    end_at: initial?.end_at ? toTimeInput(initial.end_at) : '',
  }))
  const [aiBusy, setAiBusy] = useState(false)
  const [aiError, setAiError] = useState('')
  const set = (k, v) => setForm((p) => ({ ...p, [k]: v }))

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = prev }
  }, [])

  const aiWrite = async () => {
    const target = Number(form.target_amount) || 0
    const reward = Number(form.incentive_amount) || 0
    if (!(target > 0) || !(reward > 0)) {
      setAiError('Enter Target and Reward first, then AI writes the title and message.')
      return
    }
    setAiBusy(true)
    setAiError('')
    try {
      const ngoName = form.ngo_id
        ? (ngoOptions.find((n) => String(n.id) === String(form.ngo_id))?.name || 'NGO')
        : 'All NGOs'
      const r = await api('/incentive/special/ai-draft', {
        method: 'POST', _prefix: 'ucs',
        body: JSON.stringify({ target_amount: target, incentive_amount: reward, ngo_name: ngoName }),
      })
      if (r?.title) set('title', r.title)
      if (r?.message) set('message', r.message)
    } catch (e) {
      setAiError(e.message || 'AI write failed')
    }
    finally { setAiBusy(false) }
  }

  const pills = [{ id: '', name: 'All NGOs' }, ...(ngoOptions || [])]
  const isAllActive = String(form.ngo_id || '') === ''

  return (
    <div className="inc-modal-overlay" onClick={onClose}>
      <div className="si-modal" onClick={(e) => e.stopPropagation()}>
        <div className="si-modal-head">
          <span className="si-modal-ico"><Trophy size={18} weight="fill" /></span>
          <div className="si-modal-head-copy">
            <h2>{initial ? 'Edit Incentive' : 'Create Incentive'}</h2>
            <p>Reward top performers for an NGO</p>
          </div>
          <button type="button" className="si-modal-close" onClick={onClose} aria-label="Close modal">
            <X size={16} weight="bold" />
          </button>
        </div>

        <div className="si-modal-form">
          {error && <div className="inc-inline-error">{error}</div>}

          <div className="si-modal-group">
            <span className="si-modal-label">NGO</span>
            <div className="si-ngo-pills">
              {pills.map((n) => {
                const isActive = String(form.ngo_id || '') === String(n.id || '')
                return (
                  <button key={n.id || 'all'} type="button"
                    className={`si-ngo-pill${isActive ? ' is-active' : ''}`}
                    onClick={() => set('ngo_id', n.id || '')}>
                    {n.name}
                  </button>
                )
              })}
            </div>
          </div>

          <div className="si-modal-grid2">
            <label className="si-modal-field">
              <span>Target (₹)</span>
              <input type="number" value={form.target_amount} onChange={(e) => set('target_amount', e.target.value)} placeholder="12000" />
            </label>
            <label className="si-modal-field">
              <span>Reward (₹)</span>
              <input type="number" value={form.incentive_amount} onChange={(e) => set('incentive_amount', e.target.value)} placeholder="500" />
            </label>
          </div>

          <div className="si-modal-group">
            <div className="si-label-row">
              <span className="si-modal-label">Title</span>
              <button type="button" className="si-ai-link" onClick={aiWrite} disabled={aiBusy || saving}>
                <Sparkle size={14} /> <span>{aiBusy ? 'Writing…' : 'AI Write'}</span>
              </button>
            </div>
            <input className="si-modal-input" value={form.title} onChange={(e) => set('title', e.target.value)} placeholder="e.g. BSCT Collection Race" />
            {aiError && <div className="inc-inline-error" style={{ marginTop: 8, marginBottom: 0 }}>{aiError}</div>}
          </div>

          <label className="si-modal-field">
            <span>Message</span>
            <textarea rows={3} value={form.message} onChange={(e) => set('message', e.target.value)} placeholder="Whoever collects the fastest…" />
          </label>

          <label className="si-modal-field">
            <span>End Time <span className="si-modal-opt">(optional — defaults to 7:00 PM today)</span></span>
            <input type="time" value={form.end_at} onChange={(e) => set('end_at', e.target.value)} />
            <span className="si-modal-help">This race starts 3 minutes after you click start and counts until this time.</span>
          </label>
        </div>

        <div className="si-modal-foot">
          <button type="button" className="si-modal-cancel" onClick={onClose} disabled={saving}>Cancel</button>
          <button type="button" className="si-modal-submit" onClick={() => onSave(form)} disabled={saving}>
            {saving ? 'Saving…' : (initial ? 'Save' : 'Start')}
          </button>
        </div>
      </div>
    </div>
  )
}

/* ─── View All modal (full leaderboard, dashboard stays Top 3) ─── */
function ViewAllModal({ meta, rows, onClose }) {
  const max = rows.length ? Math.max(...rows.map((p) => Number(p.collected) || 0)) : 0
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = prev }
  }, [])
  return (
    <div className="inc-modal-overlay" onClick={onClose}>
      <div className="si-vmodal" onClick={(e) => e.stopPropagation()}>
        <div className="si-vmodal-head">
          <Trophy size={16} weight="fill" />
          <div className="si-vmodal-copy">
            <div className="si-vmodal-title">{meta.label} · Leaderboard</div>
            <div className="si-vmodal-sub">{rows.length} performer{rows.length !== 1 ? 's' : ''}</div>
          </div>
          <button type="button" className="si-modal-close" onClick={onClose} aria-label="Close">
            <X size={14} weight="bold" />
          </button>
        </div>
        <div className="si-vmodal-body">
          {rows.length === 0 && <div className="si-vmodal-empty">No verified collections yet.</div>}
          {rows.map((p, i) => <TopRow key={p.worker_id || i} p={p} i={i} max={max} />)}
        </div>
      </div>
    </div>
  )
}

/* ─── Main page ─── */
export default function SpecialIncentives() {
  const [history, setHistory] = useState([])
  const [ngos, setNgos] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(null)
  const [busyId, setBusyId] = useState(null)
  const [confirm, setConfirm] = useState(null)
  const [confirmBusy, setConfirmBusy] = useState(false)
  const [modal, setModal] = useState(null)
  const [modalSaving, setModalSaving] = useState(false)
  const [modalError, setModalError] = useState('')
  const [viewAll, setViewAll] = useState(null)
  const [histFilter, setHistFilter] = useState('ended')

  const loadHistory = useCallback(async () => {
    try {
      setLoadError(null)
      const h = await api('/incentive/special')
      setHistory(Array.isArray(h) ? h : [])
    } catch (e) {
      setLoadError(e.message || 'Failed to load')
    }
    finally { setLoading(false) }
  }, [])

  useEffect(() => { loadHistory() }, [loadHistory])
  useEffect(() => {
    const open = () => { setModalError(''); setModal({ mode: 'create' }) }
    window.addEventListener('sa:create-incentive', open)
    return () => window.removeEventListener('sa:create-incentive', open)
  }, [])
  useEffect(() => {
    let alive = true
    api('/ngos').then((list) => { if (alive) setNgos(Array.isArray(list) ? list : []) }).catch(() => {})
    return () => { alive = false }
  }, [])

  // Realtime only (no polling).
  const reloadTimer = useRef(null)
  const reloadSoon = useCallback(() => {
    clearTimeout(reloadTimer.current)
    reloadTimer.current = setTimeout(() => { loadHistory() }, 1200)
  }, [loadHistory])
  useEffect(() => () => clearTimeout(reloadTimer.current), [])
  useRealtime('special_incentives', { event: '*', onInsert: reloadSoon, onUpdate: reloadSoon, onDelete: reloadSoon })
  useRealtime('special_incentive_progress', { event: '*', onInsert: reloadSoon, onUpdate: reloadSoon, onDelete: reloadSoon })

  const buckets = useMemo(() => NGO_META.map((m) => ({
    ...m,
    ngo_id: matchNgoId(ngos, m.key),
  })), [ngos])

  const activeOf = useCallback((key, ngo_id) => (history || []).filter((i) =>
    i.status === 'active' && !i.archived_at && (key === 'all' ? true : String(i.ngo_id) === String(ngo_id))
  ), [history])

  const boards = useMemo(() => {
    const out = {}
    const rowOf = (r, ngoLabel) => ({
      worker_id: r.worker_id,
      name: r.workers?.name || 'Unknown',
      photo_url: r.photo_url || null,
      collected: Number(r.collected_amount) || 0,
      ngo: ngoLabel,
    })
    for (const b of buckets) {
      const incs = b.key === 'all'
        ? (history || []).filter((i) => i.status === 'active' && !i.archived_at)
        : activeOf(b.key, b.ngo_id)
      const merged = []
      for (const inc of incs) {
        for (const r of inc.leaderboard || []) {
          merged.push(rowOf(r, inc.ngo_name || b.label))
        }
      }
      merged.sort((a, b2) => (b2.collected || 0) - (a.collected || 0))
      const seen = new Set()
      out[b.key] = merged.filter((p) => {
        if (seen.has(p.worker_id)) return false
        seen.add(p.worker_id)
        return true
      })
    }
    return out
  }, [buckets, history, activeOf])

  // History filters: Ended (all closed / won races) | Archived.
  const endedList = useMemo(
    () => (history || []).filter((i) => i.status !== 'active' && !i.archived_at),
    [history]
  )
  const archivedList = useMemo(
    () => (history || []).filter((i) => !!i.archived_at),
    [history]
  )
  const visibleHistory = histFilter === 'archived' ? archivedList : endedList

  // A race is live only after its start moment — it starts 3 minutes after
  // being created, so the board doesn't flash a "LIVE" card before that.
  const hasLive = (history || []).some((i) =>
    i.status === 'active' && !i.archived_at && new Date(i.start_at).getTime() <= Date.now()
  )

  const refresh = async () => {
    setLoading(true)
    await loadHistory()
  }

  const saveModal = async (form) => {
    if (!String(form.title).trim()) { setModalError('Title is required'); return }
    if (!(Number(form.target_amount) > 0)) { setModalError('Target must be more than zero'); return }
    if (!(Number(form.incentive_amount) > 0)) { setModalError('Reward must be more than zero'); return }
    const startAt = modal?.mode === 'edit' && modal.inc?.start_at
      ? new Date(modal.inc.start_at)
      : new Date(Date.now() + 3 * 60 * 1000)
    const endAt = todayAt(form.end_at || DEFAULT_END_TIME)
    if (!endAt || endAt <= startAt) {
      setModalError('End time must be later than start (3 minutes from now)'); return
    }
    setModalSaving(true)
    setModalError('')
    try {
      const payload = {
        title: String(form.title).trim(),
        message: String(form.message || ''),
        ngo_id: form.ngo_id || null,
        target_amount: Number(form.target_amount),
        incentive_amount: Number(form.incentive_amount),
        start_at: startAt.toISOString(),
        end_at: endAt.toISOString(),
      }
      if (modal?.mode === 'edit') {
        await api(`/incentive/special/${modal.inc.id}`, { method: 'PUT', _prefix: 'ucs', body: JSON.stringify(payload) })
      } else {
        await api('/incentive/special', { method: 'POST', _prefix: 'ucs', body: JSON.stringify(payload) })
      }
      setModal(null)
      loadHistory()
    } catch (e) {
      setModalError(e.message || 'Failed to save')
    } finally { setModalSaving(false) }
  }

  const cancelInc = (id) => {
    if (busyId) return
    setConfirm({
      title: 'Cancel this incentive?',
      message: 'It will be closed with no winner. This cannot be undone.',
      confirmLabel: 'Cancel incentive',
      variant: 'warning',
      run: async () => {
        setBusyId(id)
        try {
          await api(`/incentive/special/${id}/cancel`, { method: 'POST', _prefix: 'ucs', body: JSON.stringify({}) })
          toast('Incentive cancelled', 'success')
          loadHistory()
        } catch (e) { toast(e.message || 'Could not cancel the incentive', 'error') }
        finally { setBusyId(null) }
      },
    })
  }

  const archiveInc = (id) => {
    if (busyId) return
    setConfirm({
      title: 'Archive this incentive?',
      message: 'Its winner and photo popups will stop showing on all panels.',
      confirmLabel: 'Archive',
      variant: 'primary',
      run: async () => {
        setBusyId(id)
        try {
          await api(`/incentive/special/${id}/archive`, { method: 'POST', _prefix: 'ucs', body: JSON.stringify({}) })
          toast('Incentive archived', 'success')
          loadHistory()
        } catch (e) { toast(e.message || 'Could not archive the incentive', 'error') }
        finally { setBusyId(null) }
      },
    })
  }

  const removeInc = (inc) => {
    if (busyId) return
    const message = inc.status === 'active'
      ? 'Stop this incentive on all FRO panels and delete it permanently? All live popups will be removed immediately. This cannot be undone.'
      : 'Delete this incentive permanently? This cannot be undone.'
    setConfirm({
      title: 'Delete this incentive?',
      message,
      confirmLabel: 'Delete permanently',
      variant: 'danger',
      run: async () => {
        setBusyId(inc.id)
        try {
          await api(`/incentive/special/${inc.id}`, { method: 'DELETE', _prefix: 'ucs' })
          toast('Incentive deleted', 'success')
          loadHistory()
        } catch (e) { toast(e.message || 'Could not delete the incentive', 'error') }
        finally { setBusyId(null) }
      },
    })
  }

  const runConfirm = async () => {
    if (!confirm) return
    setConfirmBusy(true)
    try { await confirm.run() }
    finally { setConfirmBusy(false); setConfirm(null) }
  }

  const ngoOptions = useMemo(
    () => (ngos || []).filter((n) => (n.name || '').trim().toUpperCase() !== 'OTHER').map((n) => ({ id: n.id, name: n.name })),
    [ngos]
  )

  return (
    <div className="si-scope">
      <div className="si-grid">
        {/* Left Column: Leaderboard */}
        <div className="si-col">
          <section className="si-panel">
            <div className="si-panel-head">
              <span className="si-head-ico is-amber"><Trophy size={18} weight="fill" /></span>
              <div className="si-head-copy">
                <h2>Leaderboard</h2>
                <p>Top 3 performers for each NGO</p>
              </div>
            </div>

            {loading ? (
              <div className="si-pad-list">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="si-shimmer" style={{ height: 148, borderRadius: 12 }} />
                ))}
              </div>
            ) : loadError ? (
              <div className="si-state">
                <div className="si-state-title">Unable to load leaderboard</div>
                <div className="si-state-sub">{loadError}</div>
                <button type="button" className="si-btn-outline" onClick={refresh}>
                  <ArrowsClockwise size={14} /> Retry
                </button>
              </div>
            ) : !hasLive ? (
              <div className="si-empty">
                <span className="si-empty-ico"><Timer size={22} /></span>
                <div className="si-empty-copy">
                  <p className="si-empty-title">No active race right now</p>
                  <p className="si-empty-sub">Start an NGO collection race to track live top 3 performers across BSCT, MANN, and AFLF.</p>
                </div>
                <button type="button" className="si-btn-ghost" onClick={() => { setModalError(''); setModal({ mode: 'create' }) }}>
                  <Zap size={15} />
                  <span>Launch quick race</span>
                </button>
              </div>
            ) : (
              <div className="si-live-list">
                {buckets
                  .filter((b) => (boards[b.key] || []).length > 0 || activeOf(b.key, b.ngo_id).length > 0)
                  .map((b) => (
                    <NgoCard key={b.key} meta={b} rows={boards[b.key] || []} onViewAll={() => setViewAll(b.key)} />
                  ))}
              </div>
            )}
          </section>
        </div>

        {/* Right Column: History */}
        <div className="si-col">
          <section className="si-panel">
            <div className="si-panel-head si-panel-head-split">
              <div className="si-panel-head-left">
                <span className="si-head-ico is-sky"><ClockCounterClockwise size={18} /></span>
                <div className="si-head-copy">
                  <h2>History</h2>
                  <p>All incentives across NGOs</p>
                </div>
              </div>
              <div className="si-seg" role="tablist" aria-label="History filter">
                <button type="button" className={histFilter === 'ended' ? 'is-active' : ''} onClick={() => setHistFilter('ended')}>Ended</button>
                <button type="button" className={histFilter === 'archived' ? 'is-active' : ''} onClick={() => setHistFilter('archived')}>
                  Archived{archivedList.length ? ` (${archivedList.length})` : ''}
                </button>
              </div>
            </div>

            {loading ? (
              <div className="si-pad-list">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="si-shimmer" style={{ height: 96, borderRadius: 12 }} />
                ))}
              </div>
            ) : loadError ? (
              <div className="si-state">
                <div className="si-state-title">Unable to load history</div>
                <div className="si-state-sub">{loadError}</div>
                <button type="button" className="si-btn-outline" onClick={refresh}>
                  <ArrowsClockwise size={14} /> Retry
                </button>
              </div>
            ) : visibleHistory.length === 0 ? (
              <div className="si-state si-state-tall">
                <span className="si-state-ico"><FileText size={24} /></span>
                <div className="si-state-title">{histFilter === 'ended' ? 'No ended incentives' : 'No archived incentives'}</div>
                <div className="si-state-sub">Incentives will appear here when they close.</div>
              </div>
            ) : (
              <div className="si-history-list">
                {visibleHistory.map((inc) => (
                  <HistoryRow
                    key={inc.id}
                    inc={inc}
                    busyId={busyId}
                    onEdit={(row) => { setModalError(''); setModal({ mode: 'edit', inc: row }) }}
                    onCancel={cancelInc}
                    onArchive={archiveInc}
                    onDelete={removeInc}
                    onSent={() => loadHistory()}
                  />
                ))}
              </div>
            )}
          </section>
        </div>
      </div>

      {modal && (
        <IncentiveModal
          initial={modal.mode === 'edit' ? modal.inc : null}
          ngoOptions={ngoOptions}
          saving={modalSaving}
          error={modalError}
          onSave={saveModal}
          onClose={() => setModal(null)}
        />
      )}

      {viewAll && (() => {
        const meta = buckets.find((b) => b.key === viewAll) || buckets[0]
        return <ViewAllModal meta={meta} rows={boards[meta.key] || []} onClose={() => setViewAll(null)} />
      })()}

      <ConfirmDialog
        open={!!confirm}
        title={confirm?.title}
        message={confirm?.message}
        confirmLabel={confirm?.confirmLabel}
        variant={confirm?.variant}
        busy={confirmBusy}
        onConfirm={runConfirm}
        onCancel={() => { if (!confirmBusy) setConfirm(null) }}
      />
    </div>
  )
}
