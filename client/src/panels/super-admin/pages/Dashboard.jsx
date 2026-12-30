import { useState, useEffect, useRef, useCallback, useMemo } from 'react'
import { getDashboard, getAccountsLeads, getRecruiterLeads, getWorkers, getAttendance, getLeaves, getAllTickets, getEvents, getReceiptStats } from '../api/endpoints'
import { api } from '../api/auth'
import { useRealtime } from '../../../hooks/useRealtime'
import { deptLabel } from '../../../lib/labels'
import './dashboardNew.css'

/* ============ PALETTE — mint theme, colour only where it carries meaning ============ */
const MINT = '#8CCDA4'
const MINT_DEEP = '#1d4ed8'
const MINT_DARK = '#1E4D3B'
const MINT_LIGHT = '#EAF7EE'
const BLUSH = '#F7B2AD'
const RED = '#C0473C'
const AMBER = '#D9962B'
const AMBER_LIGHT = '#F6C979'
const INK = '#1F332B'
const MUTED = '#64748b'

const PROJECT_LABELS = { mann: 'Mann Care Foundation', aflf: 'Ashray For Life Foundation', bsct: 'Being Sevak Charitable Trust' }
const NGO_PALETTE = [MINT_DEEP, RED, '#4C7C8C', AMBER, '#3F8760', '#7A5C8C', MINT_DARK, '#B07D4F']
const PERIODS = [
  { key: 'today', label: 'Today' }, { key: '7d', label: '7D' }, { key: '30d', label: '30D' }, { key: 'all', label: 'All Time' },
]
const PERFORMER_PERIODS = [
  { key: 'today', label: 'Today' }, { key: '7d', label: 'Weekly' }, { key: '1y', label: 'Yearly' }, { key: 'all', label: 'All Time' },
]
// Which ranking to show. Only one list renders at a time so the card keeps a
// fixed height instead of stretching the card beside it.
const PERFORMER_KINDS = [
  { key: 'fros', label: 'FROs' }, { key: 'recruiters', label: 'Recruiters' },
]

const ngoColorCache = {}
function ngoColor(name = '') {
  const n = name.toLowerCase()
  if (n.startsWith('man')) return '#e91e9a'
  if (n.startsWith('aflf')) return '#3b82f6'
  if (n.startsWith('bsct')) return '#38bdf8'
  if (!ngoColorCache[name]) ngoColorCache[name] = NGO_PALETTE[Object.keys(ngoColorCache).length % NGO_PALETTE.length]
  return ngoColorCache[name]
}
const isMainNgo = (name = '') => ['man', 'aflf', 'bsct'].some(p => name.toLowerCase().startsWith(p))

/* ============ HELPERS ============ */
const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`
const money = (n) => Number(n) >= 100000 ? `₹${(Number(n) / 100000).toFixed(1)}L` : inr(n)
const asList = (d) => { const l = d?.data || d || []; return Array.isArray(l) ? l : [] }
const lc = (v) => (v || '').toLowerCase()
const todayStr = () => new Date().toISOString().slice(0, 10)
const PIPELINE_STATES = ['hold', 'followed_up', 'call_back', 'scheduled']

/* ============ CSV EXPORT ============ */
function exportToExcel(data, period) {
  const { ngos = {}, workers = {}, attendance = {}, froAssignments = [] } = data
  const status = attendance.by_status || {}
  const src = attendance.today?.present !== undefined ? attendance.today : attendance.by_worker || {}
  const tot = (src.present || 0) + (src.late || 0) + (src.absent || 0)
  const attPct = tot > 0 ? Math.min(100, Math.round(((src.present || 0) + (src.late || 0)) / tot * 100)) : 0
  const rows = [
    ['DASHBOARD REPORT'],
    ['Generated', new Date().toLocaleString('en-IN')],
    ['Period', PERIODS.find(p => p.key === period)?.label || period],
    [],
    ['KEY METRICS'],
    ['Total NGOs', ngos.total || 0],
    ['Total Volunteers', workers.total || 0],
    ['Active Volunteers', workers.active || 0],
    ['Attendance % (today)', attPct + '%'],
    [],
    ['ATTENDANCE STATUS'],
    ['Present', status.present || 0], ['Late', status.late || 0], ['Absent', status.absent || 0],
    [],
    ['VOLUNTEERS BY DEPARTMENT'], ['Department', 'Volunteers'],
    ...Object.entries(workers.by_department || {}),
    [],
  ]
  if (froAssignments.length) {
    rows.push(['NGO WISE FRO ASSIGNMENTS'], ['FRO Name', 'Assigned NGOs'])
    froAssignments.forEach(f => rows.push([f.name, (f.ngos || []).join(' | ')]))
  } else if ((ngos.per_ngo || []).length) {
    rows.push(['NGO SUMMARY'], ['NGO', 'Volunteers'])
    ngos.per_ngo.forEach(n => rows.push([n.name, n.workers || 0]))
  }
  const csv = '\uFEFF' + rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\r\n')
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `dashboard-report-${period}-${todayStr()}.csv`
  document.body.appendChild(a); a.click(); document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

/* ============ SMALL SHARED COMPONENTS ============ */
function SectionCard({ icon, title, right, children, className = '', style }) {
  return (
    <section className={`nd-card ${className}`} style={style}>
      <header className="nd-sec-head">
        {icon && <span className="material-symbols-outlined nd-sec-icon">{icon}</span>}
        <h3 className="nd-section-title">{title}</h3>
        {right && <div className="nd-sec-right">{right}</div>}
      </header>
      {children}
    </section>
  )
}

function Modal({ title, icon, color = MINT_DEEP, badge, wide, onClose, children, footer }) {
  useEffect(() => {
    const h = e => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [onClose])
  return (
    <div className="nd-modal-overlay" onClick={onClose}>
      <div className={`nd-modal${wide ? ' nd-modal-wide' : ''}`} role="dialog" aria-modal="true" onClick={e => e.stopPropagation()}>
        <div className="nd-modal-head" style={{ borderColor: `${color}30` }}>
          {icon && <span className="material-symbols-outlined" style={{ fontSize: 20, color }}>{icon}</span>}
          {badge !== undefined && <span className="nd-modal-badge" style={{ background: `${color}18`, color }}>{badge}</span>}
          <h3 className="nd-modal-title">{title}</h3>
          <button className="nd-modal-close" aria-label="Close" onClick={onClose}><span className="material-symbols-outlined">close</span></button>
        </div>
        <div className="nd-modal-body">{children}</div>
        {footer && <div className="nd-modal-foot">{footer}</div>}
      </div>
    </div>
  )
}

function SearchBox({ value, onChange, placeholder }) {
  return (
    <div className="nd-modal-search">
      <span className="material-symbols-outlined nd-modal-search-icon">search</span>
      <input className="nd-modal-search-input" placeholder={placeholder} value={value} onChange={e => onChange(e.target.value)} autoFocus />
      {value && <button className="nd-modal-search-clear" aria-label="Clear" onClick={() => onChange('')}><span className="material-symbols-outlined">close</span></button>}
    </div>
  )
}

function Segmented({ options, value, onChange }) {
  return (
    <div className="nd-seg" role="tablist">
      {options.map(o => (
        <button key={o.key} role="tab" aria-selected={value === o.key} className={value === o.key ? 'on' : ''} onClick={() => onChange(o.key)}>
          {o.label}{o.badge > 0 && <span className="nd-seg-badge">{o.badge}</span>}
        </button>
      ))}
    </div>
  )
}

function DonutChart({ segments, size, centerValue, centerLabel, animated, onSegmentClick }) {
  const total = segments.reduce((s, x) => s + x.value, 0)
  if (total === 0) return null
  let offset = 0
  return (
    <div style={{ position: 'relative', width: size, height: size, flexShrink: 0 }}>
      <svg viewBox="0 0 36 36" style={{ width: '100%', height: '100%', transform: 'rotate(-90deg)' }}>
        <circle cx="18" cy="18" r="15.915" fill="transparent" stroke="#EEF4EF" strokeWidth="3" />
        {segments.map(seg => {
          const dash = ((seg.value / total) * 100).toFixed(1)
          const el = (
            <circle key={seg.label} cx="18" cy="18" r="15.915" fill="transparent" stroke={seg.color}
              strokeDasharray={animated ? `${dash} ${(100 - dash).toFixed(1)}` : '0 100'}
              strokeDashoffset={-offset} strokeLinecap="round" strokeWidth="4.5"
              style={{ transition: 'stroke-dasharray 1s ease', cursor: onSegmentClick ? 'pointer' : 'default' }}
              onClick={() => onSegmentClick?.(seg.label)} />
          )
          offset += animated ? parseFloat(dash) : 0
          return el
        })}
      </svg>
      <div className="nd-donut-center">
        <span style={{ fontSize: 24, fontWeight: 800, color: INK }}>{Number(centerValue).toLocaleString()}</span>
        {centerLabel && <span style={{ fontSize: 11, color: MUTED }}>{centerLabel}</span>}
      </div>
    </div>
  )
}

function PipelineFlow({ stages }) {
  const max = Math.max(...stages.map(s => s.value), 1)
  return (
    <div className="nd-pipeline">
      {stages.map(s => (
        <div key={s.label} className="nd-pipe-stage">
          <div style={{ height: 8, borderRadius: 4, width: `${Math.max(30, (s.value / max) * 100)}%`, background: s.color, margin: '0 auto 6px' }} />
          <div style={{ fontSize: 15, fontWeight: 800, color: INK }}>{s.value.toLocaleString()}</div>
          <div style={{ fontSize: 11, color: MUTED, fontWeight: 600 }}>{s.label}</div>
          {s.sub && <div style={{ fontSize: 11, color: '#94a3b8' }}>{s.sub}</div>}
        </div>
      ))}
    </div>
  )
}

function RankList({ title, items, valueKey, format = v => v, colors }) {
  const max = Math.max(...items.map(x => x[valueKey]), 1)
  return (
    <div>
      <div className="nd-sub-title">{title}</div>
      {items.map((x, i) => {
        const c = colors[i] || '#94a3b8'
        return (
          <div key={x.id || i} className="nd-rank">
            <span className="nd-rank-no" style={{ background: `${c}18`, color: c }}>{i + 1}</span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="nd-rank-top">
                <span className="nd-rank-name">{x.name}</span>
                <span style={{ fontWeight: 800, color: c }}>{format(x[valueKey])}</span>
              </div>
              <div className="nd-track"><div style={{ width: `${(x[valueKey] / max) * 100}%`, background: c }} /></div>
            </div>
          </div>
        )
      })}
    </div>
  )
}

/* ============ NAME LIST MODAL (attendance etc.) ============ */
function NameListModal({ title, color, names, onClose }) {
  const [q, setQ] = useState('')
  const nameOf = n => (typeof n === 'string' ? n : n.name || '')
  const filtered = q.trim() ? names.filter(n => lc(nameOf(n)).includes(lc(q.trim()))) : names
  return (
    <Modal title={title} color={color} badge={`${filtered.length}/${names.length}`} onClose={onClose}>
      <SearchBox value={q} onChange={setQ} placeholder="Search by name..." />
      {filtered.length === 0 ? <p className="nd-muted">{q ? 'No matching names.' : 'No records for this period.'}</p> :
        filtered.map((n, i) => {
          const p = typeof n === 'string' ? { name: n } : n
          return (
            <div key={i} className="nd-modal-row">
              <span className="nd-avatar" style={{ background: `${color}18`, color }}>{p.name?.charAt(0).toUpperCase() || '?'}</span>
              <div style={{ minWidth: 0 }}>
                <span className="nd-modal-name">{p.name}</span>
                {(p.dept || p.department) && <span className="nd-modal-dept">{deptLabel(p.dept || p.department)}</span>}
              </div>
              {p.time && <span className="nd-modal-time">{p.time}</span>}
            </div>
          )
        })}
    </Modal>
  )
}

/* ============ ONE TABLE MODAL for action-center items, accounts and recruiter lists ============ */
const ACC_STATUS = (s) => () => getAccountsLeads(s)
const LIST_CONFIGS = {
  pendingLeaves: { title: 'Pending Leave Requests', icon: 'event_busy', color: AMBER, load: getLeaves, keep: l => lc(l.status) === 'pending', cols: ['worker_name', 'from_date', 'to_date', 'reason'] },
  hrVerifiedTickets: { title: 'Tickets Ready to Approve', icon: 'verified', color: MINT_DEEP, load: getAllTickets, keep: t => lc(t.status) === 'hr_verified', cols: ['worker_name', 'date', 'correct_status'] },
  pendingTickets: { title: 'Pending Attendance Tickets', icon: 'confirmation_number', color: AMBER, load: getAllTickets, keep: t => lc(t.status) === 'pending', cols: ['worker_name', 'date', 'correct_status'] },
  pendingAccountsLeads: { title: 'Unverified Donor Leads', icon: 'receipt_long', color: AMBER, load: getAccountsLeads, keep: l => lc(l.accounts_status) === 'pending', cols: ['donor_name', 'donor_mobile', 'amount'] },
  submittedEvents: { title: 'Events Awaiting Approval', icon: 'event_upcoming', color: AMBER, load: getEvents, keep: e => lc(e.status) === 'submitted', cols: ['title', 'event_date', 'event_time'] },
  recruiterPipeline: { title: 'Recruiter Pipeline Leads', icon: 'person_search', color: MINT_DEEP, load: getRecruiterLeads, keep: l => PIPELINE_STATES.includes(lc(l.status)), cols: ['name', 'phone', 'status'] },
  acc_pending: { title: 'Accounts — Pending', icon: 'receipt_long', color: AMBER, load: ACC_STATUS('pending'), cols: ['donor_name', 'donor_mobile', 'amount', 'created_at'] },
  acc_verified: { title: 'Accounts — Verified', icon: 'receipt_long', color: MINT_DEEP, load: ACC_STATUS('verified'), cols: ['donor_name', 'donor_mobile', 'amount', 'created_at'] },
  acc_rejected: { title: 'Accounts — Rejected', icon: 'receipt_long', color: RED, load: ACC_STATUS('rejected'), cols: ['donor_name', 'donor_mobile', 'amount', 'created_at'] },
  acc_verified_today: { title: 'Accounts — Verified Today', icon: 'receipt_long', color: MINT_DEEP, load: ACC_STATUS('verified'), keep: r => r.verified_at?.slice(0, 10) === todayStr(), cols: ['donor_name', 'donor_mobile', 'amount', 'created_at'] },
}
const colTitle = c => c.replace(/_/g, ' ').replace(/\b\w/g, m => m.toUpperCase())
const cell = (r, c) => {
  const v = r[c]
  if (c.includes('amount')) return inr(v)
  if (c.includes('date') || c === 'created_at') return (v || '-').toString().slice(0, 10)
  return v || '-'
}

function ListModal({ type, onClose }) {
  const cfg = LIST_CONFIGS[type]
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState('')
  const [q, setQ] = useState('')

  useEffect(() => {
    setLoading(true)
    cfg.load()
      .then(d => setItems(cfg.keep ? asList(d).filter(cfg.keep) : asList(d)))
      .catch(e => setErr(e.message))
      .finally(() => setLoading(false))
  }, [type]) // eslint-disable-line

  const rows = q.trim() ? items.filter(r => JSON.stringify(r).toLowerCase().includes(lc(q.trim()))) : items
  return (
    <Modal title={cfg.title} icon={cfg.icon} color={cfg.color} badge={items.length} wide onClose={onClose}
      footer={<span>{rows.length} item{rows.length !== 1 ? 's' : ''}</span>}>
      <SearchBox value={q} onChange={setQ} placeholder="Search..." />
      {loading ? <p className="nd-muted">Loading...</p> : err ? <p className="nd-muted" style={{ color: RED }}>{err}</p> :
        rows.length === 0 ? <p className="nd-muted">{q ? 'No matching items.' : 'Nothing here right now.'}</p> : (
          <div className="nd-table-wrap">
            <table className="nd-table">
              <thead><tr><th>#</th>{cfg.cols.map(c => <th key={c}>{colTitle(c)}</th>)}</tr></thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={r.id || r.log_id || i}><td>{i + 1}</td>{cfg.cols.map(c => <td key={c}>{cell(r, c)}</td>)}</tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
    </Modal>
  )
}

/* ============ NGO STATION MODAL ============ */
const DISPOSITION_LABELS = {
  pending: 'Pending', contacted: 'Contacted', follow_up: 'Follow Up', scheduled: 'Scheduled', busy: 'Busy', ringing: 'Ringing',
  call_waiting: 'Call Waiting', unreachable: 'Unreachable', switched_off: 'Switched Off', out_of_coverage: 'Out of Coverage',
  wrong_number: 'Wrong Number', invalid_number: 'Invalid', rejected: 'Rejected', temporary_network_issue: 'Temporary Network Issue',
  voicemail: 'Voicemail', lead_done: 'Lead Done', visit_donate: 'Visit & Donate', will_donate_online: 'Will Donate Online',
  promise_to_pay: 'Promise to Pay', payment_pending: 'Payment Pending', already_donated: 'Already Donated', email_sent: 'Email Sent',
  whatsapp_sent: 'WhatsApp Sent', csr_inquiry: 'CSR Inquiry', wants_80g_details: 'Wants 80G Details', wants_trust_documents: 'Wants Trust Documents',
  not_interested: 'Not Interested', not_interested_now: 'Not Interested Now', dnd: 'DND', wrong_person: 'Wrong Person',
  call_disconnected: 'Call Disconnected', language_barrier: 'Language Barrier', transferred_senior: 'Transferred to Senior',
  query_complaint: 'Query/Complaint', receipt_request: 'Receipt Request', donation_collected: 'Donation Collected',
}
const DISPOSITION_GROUPS = [
  { label: 'Converted', color: '#16a34a', bg: '#f0fdf4', statuses: ['donation_collected', 'promise_to_pay', 'lead_done', 'visit_donate', 'will_donate_online', 'payment_pending', 'already_donated'] },
  { label: 'In Progress', color: '#d97706', bg: '#fffbeb', statuses: ['pending', 'contacted', 'follow_up', 'scheduled', 'email_sent', 'whatsapp_sent', 'csr_inquiry', 'wants_80g_details', 'wants_trust_documents'] },
  { label: 'Negative', color: '#dc2626', bg: '#fef2f2', statuses: ['not_interested', 'not_interested_now', 'dnd', 'wrong_person', 'call_disconnected', 'rejected', 'busy', 'ringing', 'call_waiting', 'unreachable', 'switched_off', 'out_of_coverage', 'wrong_number', 'invalid_number', 'temporary_network_issue', 'voicemail', 'language_barrier'] },
  { label: 'Other', color: '#1d4ed8', bg: '#f0f2ee', statuses: ['transferred_senior', 'query_complaint', 'receipt_request'] },
]
const groupOf = s => DISPOSITION_GROUPS.find(g => g.statuses.includes(s)) || DISPOSITION_GROUPS[3]

function NgoStationModal({ ngoName, ngoId, onClose }) {
  const [donors, setDonors] = useState([])
  const [stats, setStats] = useState(null)
  const [stations, setStations] = useState([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [page, setPage] = useState(1)
  const PER_PAGE = 30

  useEffect(() => {
    setLoading(true)
    // Scope station-stats with ngo_id the way the NGO-Admin panel does, then take
    // every key it returns. Station names are reused across NGOs ('DH-5' is BOD-15
    // for BSCT, AOD-15 for AFLF, MOD-15 for MANN), so matching keys against an
    // NGO-name prefix never hit and this modal always opened empty. Given ngo_id
    // the endpoint returns only this NGO's stations, so no name filter is needed.
    const statsParams = new URLSearchParams()
    if (ngoId) statsParams.set('ngo_id', ngoId)
    api(`/ngo-admin/dashboard/station-stats?${statsParams}`).then(async res => {
      const all = res?.stations || {}
      const matched = ngoId
        ? Object.keys(all).sort()
        : Object.keys(all).filter(k => k === ngoName || k.startsWith(ngoName + '-')).sort()
      setStations(matched)
      const agg = {}
      matched.forEach(st => Object.entries(all[st] || {}).forEach(([s, c]) => { agg[s] = (agg[s] || 0) + c }))
      setStats(agg)
      // Pass ngo_id: a station name can be shared between NGOs.
      const results = await Promise.all(matched.map(st => {
        const params = new URLSearchParams({ station: st })
        if (ngoId) params.set('ngo_id', ngoId)
        return api(`/ngo-admin/donors-by-station?${params}`).catch(() => [])
      }))
      setDonors(results.flatMap(r => (Array.isArray(r) ? r : [])))
    }).catch(e => console.error('API error:', e.message)).finally(() => setLoading(false))
  }, [ngoName, ngoId])

  const statuses = Object.entries(stats || {}).filter(([, v]) => v > 0)
  const total = statuses.reduce((t, [, v]) => t + v, 0)
  const groups = DISPOSITION_GROUPS.map(g => ({ ...g, total: g.statuses.reduce((t, s) => t + (stats?.[s] || 0), 0) })).filter(g => g.total > 0)
  const byStatus = statusFilter ? donors.filter(d => d.status === statusFilter) : donors
  const filtered = search ? byStatus.filter(d => [d.donor_name, d.donor_mobile, d.fro_name].some(v => lc(v).includes(lc(search)))) : byStatus
  const pages = Math.ceil(filtered.length / PER_PAGE)
  const visible = filtered.slice((page - 1) * PER_PAGE, page * PER_PAGE)

  return (
    <Modal title={ngoName} icon="corporate_fare" color={AMBER} wide onClose={onClose}
      badge={`${donors.length} donors · ${stations.length} station${stations.length !== 1 ? 's' : ''}`}>
      {loading ? <p className="nd-muted">Loading...</p> : stations.length === 0 ? <p className="nd-muted">No station data found for {ngoName}.</p> : (
        <>
          <div className="nd-stack-bar">{groups.map(g => <div key={g.label} style={{ width: `${(g.total / total) * 100}%`, background: g.color }} />)}</div>
          <div className="nd-chips">
            {groups.map(g => <span key={g.label} style={{ color: g.color, background: g.bg }}>{g.label}: {g.total}</span>)}
          </div>
          <div className="nd-chips">
            {statuses.map(([s, c]) => {
              const g = groupOf(s), on = statusFilter === s
              return (
                <button key={s} className="nd-chip-btn" aria-pressed={on}
                  style={{ borderColor: on ? g.color : 'transparent', background: on ? g.bg : '#f6faf7', color: on ? g.color : MUTED }}
                  onClick={() => { setStatusFilter(on ? '' : s); setPage(1) }}>
                  {DISPOSITION_LABELS[s] || s} <b style={{ color: g.color }}>{c}</b>
                </button>
              )
            })}
          </div>
          <SearchBox value={search} onChange={v => { setSearch(v); setPage(1) }} placeholder="Search donor name, phone, FRO..." />
          <div className="nd-table-wrap" style={{ maxHeight: '35vh' }}>
            <table className="nd-table">
              <thead><tr><th>#</th><th>Donor</th><th>Phone</th><th>FRO</th><th>Status</th></tr></thead>
              <tbody>
                {visible.length === 0 ? <tr><td colSpan={5} className="nd-muted" style={{ textAlign: 'center' }}>{!statusFilter && !search ? 'Pick a disposition above to view donors.' : 'No donors match.'}</td></tr> :
                  visible.map((d, i) => {
                    const g = groupOf(d.status)
                    return (
                      <tr key={d.id || i}>
                        <td>{i + 1 + (page - 1) * PER_PAGE}</td>
                        <td><b>{d.donor_name || '—'}</b></td>
                        <td>{d.donor_mobile || '—'}</td>
                        <td>{d.fro_name || 'Unassigned'}</td>
                        <td><span className="nd-pill" style={{ color: g.color, background: g.bg }}>{DISPOSITION_LABELS[d.status] || d.status}</span></td>
                      </tr>
                    )
                  })}
              </tbody>
            </table>
          </div>
          {pages > 1 && (
            <div className="nd-pager">
              <button disabled={page <= 1} onClick={() => setPage(p => p - 1)}>Prev</button>
              <span>{page}/{pages}</span>
              <button disabled={page >= pages} onClick={() => setPage(p => p + 1)}>Next</button>
            </div>
          )}
        </>
      )}
    </Modal>
  )
}

/* ============ FRO PERFORMANCE — TODAY ============ */
const num = (v) => Number(v || 0)

function statusOf(f) {
  if (f.status === 'on_call') return { label: 'On call', color: MINT_DEEP, rank: 0 }
  if (f.status === 'online') return { label: 'Online', color: MINT, rank: 1 }
  if (f.worker?.is_punched_in) return { label: 'Punched in', color: AMBER, rank: 2 }
  return { label: 'Offline', color: '#CBD5E1', rank: 3 }
}

const SORTS = [
  { key: 'today_collection', label: 'Collection' },
  { key: 'today_calls', label: 'Calls' },
  { key: 'data_used', label: 'Data used' },
]

function FroPerformanceToday({ froLiveData = [] }) {
  const [sortKey, setSortKey] = useState('today_collection')
  const [ngo, setNgo] = useState('all')
  const [q, setQ] = useState('')
  const [showAll, setShowAll] = useState(false)

  const rows = useMemo(() => froLiveData.map(f => ({
    id: f.worker?.id || f.worker?.login_id || f.worker?.name,
    name: f.worker?.name || f.worker?.login_id || 'Unknown',
    loginId: f.worker?.login_id,
    ngo: f.worker?.ngo_name || '—',
    collection: num(f.performance?.today_collection),
    calls: num(f.performance?.today_calls),
    data: num(f.performance?.data_used),
    st: statusOf(f),
  })), [froLiveData])

  const ngos = useMemo(() => [...new Set(rows.map(r => r.ngo))].sort(), [rows])

  const totals = useMemo(() => ({
    collection: rows.reduce((s, r) => s + r.collection, 0),
    calls: rows.reduce((s, r) => s + r.calls, 0),
    live: rows.filter(r => r.st.rank <= 1).length,
    punched: rows.filter(r => r.st.rank <= 2).length,
  }), [rows])

  const valueOf = (r) => (sortKey === 'today_collection' ? r.collection : sortKey === 'today_calls' ? r.calls : r.data)

  const sorted = useMemo(() => {
    const term = q.trim().toLowerCase()
    return rows
      .filter(r => (ngo === 'all' || r.ngo === ngo) && (!term || `${r.name} ${r.loginId || ''}`.toLowerCase().includes(term)))
      .sort((a, b) => valueOf(b) - valueOf(a) || a.name.localeCompare(b.name))
  }, [rows, ngo, q, sortKey]) // eslint-disable-line

  const visible = showAll ? sorted : sorted.slice(0, 10)
  const max = Math.max(...sorted.map(valueOf), 1)
  const fmtValue = (r) => (sortKey === 'today_collection' ? inr(r.collection) : valueOf(r).toLocaleString('en-IN'))

  const half = Math.ceil(visible.length / 2)
  const columns = [visible.slice(0, half), visible.slice(half)]

  const renderRow = (r, i) => (
    <li key={r.id || i} className={`fp-row${i < 3 && valueOf(r) > 0 ? ' top' : ''}`}>
      <span className={`fp-rank${i < 3 ? ` fp-rank-${i + 1}` : ''}`}>{i + 1}</span>
      <div className="fp-who">
        <span className="fp-name">{r.name}</span>
        <span className="fp-meta">
          <i style={{ background: r.st.color }} />{r.st.label}
          <em style={{ color: ngoColor(r.ngo), background: `${ngoColor(r.ngo)}14` }}>{r.ngo}</em>
        </span>
      </div>
      <div className="fp-bar">
        <div className="fp-track"><div style={{ width: `${(valueOf(r) / max) * 100}%` }} /></div>
      </div>
      <div className="fp-nums">
        <b>{fmtValue(r)}</b>
        <span>{sortKey === 'today_collection' ? `${r.calls} calls` : inr(r.collection)}</span>
      </div>
    </li>
  )

  const summary = [
    { label: 'Collection today', value: inr(totals.collection), color: MINT_DEEP },
    { label: 'Calls today', value: totals.calls.toLocaleString('en-IN') },
    { label: 'Live now', value: totals.live, sub: `of ${rows.length} FROs` },
    { label: 'Punched in', value: totals.punched, sub: `${rows.length - totals.punched} not in yet` },
  ]

  return (
    <section className="fp-wrap">
      <style>{FRO_CSS}</style>

      <header className="fp-head">
        <span className="material-symbols-outlined" style={{ fontSize: 18, color: MINT_DEEP }}>leaderboard</span>
        <h3>FRO performance — today</h3>
        <span className="fp-live"><i />Live</span>
      </header>

      <div className="fp-summary">
        {summary.map(s => (
          <div key={s.label}>
            <small>{s.label}</small>
            <b style={s.color ? { color: s.color } : undefined}>{s.value}</b>
            {s.sub && <span>{s.sub}</span>}
          </div>
        ))}
      </div>

      <div className="fp-tools">
        <div className="fp-search">
          <span className="material-symbols-outlined">search</span>
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search FRO..." aria-label="Search FRO" />
        </div>
        <select value={ngo} onChange={e => setNgo(e.target.value)} aria-label="Filter by NGO">
          <option value="all">All NGOs</option>
          {ngos.map(n => <option key={n} value={n}>{n}</option>)}
        </select>
        <div className="fp-seg" role="tablist">
          {SORTS.map(s => (
            <button key={s.key} role="tab" aria-selected={sortKey === s.key} className={sortKey === s.key ? 'on' : ''} onClick={() => setSortKey(s.key)}>{s.label}</button>
          ))}
        </div>
      </div>

      {sorted.length === 0 ? (
        <p className="fp-empty">No FROs match your filters.</p>
      ) : (
        <div className="fp-list">
          {columns.map((col, ci) => (
            <ol key={ci} className="fp-col">
              {col.map((r, j) => renderRow(r, ci === 0 ? j : half + j))}
            </ol>
          ))}
        </div>
      )}

      {sorted.length > 10 && (
        <button className="fp-more" onClick={() => setShowAll(v => !v)}>
          {showAll ? 'Show top 10' : `Show all ${sorted.length}`}
        </button>
      )}
    </section>
  )
}


/* ============ FRO LEADERBOARD (new executive design) ============ */
const FRO_TABS = [
  { key: 'today_collection', label: 'Collection' },
  { key: 'today_calls', label: 'Calls' },
  { key: 'data_used', label: 'Data' },
]
const froNgoKey = (name = '') => {
  const l = String(name).toLowerCase()
  if (l.includes('bsct') || l.includes('sevak')) return 'bsct'
  if (l.includes('aflf') || l.includes('ashray')) return 'aflf'
  if (l.includes('mann') || l.startsWith('man')) return 'mann'
  return 'other'
}
const froNgoLabel = (name = '', key = '') => {
  if (key === 'bsct') return 'BSCT'
  if (key === 'aflf') return 'AFLF'
  if (key === 'mann') return 'MANN'
  return name || 'NGO'
}
function FroLeaderboard({ froLiveData = [], ngoFilter = 'all' }) {
  const [sortKey, setSortKey] = useState('today_collection')
  const [q, setQ] = useState('')
  const [showAll, setShowAll] = useState(false)

  const rows = useMemo(() => froLiveData.map(f => ({
    id: f.worker?.id || f.worker?.login_id || f.worker?.name,
    name: f.worker?.name || f.worker?.login_id || 'Unknown',
    loginId: f.worker?.login_id,
    ngo: f.worker?.ngo_name || '',
    ngoKey: froNgoKey(f.worker?.ngo_name || ''),
    collection: num(f.performance?.today_collection),
    calls: num(f.performance?.today_calls),
    data: num(f.performance?.data_used),
    st: statusOf(f),
  })), [froLiveData])

  const valueOf = (r) => (sortKey === 'today_collection' ? r.collection : sortKey === 'today_calls' ? r.calls : r.data)

  const sorted = useMemo(() => {
    const term = q.trim().toLowerCase()
    return rows
      .filter(r => (ngoFilter === 'all' || r.ngoKey === ngoFilter))
      .filter(r => !term || `${r.name} ${r.loginId || ''}`.toLowerCase().includes(term))
      .sort((a, b) => valueOf(b) - valueOf(a) || a.name.localeCompare(b.name))
  }, [rows, ngoFilter, q, sortKey]) // eslint-disable-line react-hooks/exhaustive-deps

  const visible = showAll ? sorted : sorted.slice(0, 6)
  const fmtValue = (r) => (sortKey === 'today_collection' ? inr(r.collection) : valueOf(r).toLocaleString('en-IN'))
  const fmtSub = (r) => (sortKey === 'today_collection' ? `${r.calls.toLocaleString('en-IN')} calls` : inr(r.collection))

  return (
    <article className="sa-card sa-span-7">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <header className="sa-card-head">
          <div className="sa-card-title-wrap">
            <span className="material-symbols-outlined">leaderboard</span>
            <h2 className="sa-card-title">FRO performance — today</h2>
          </div>
          <div className="sa-fro-tabs" role="tablist" aria-label="FRO metric view">
            {FRO_TABS.map(t => (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={sortKey === t.key}
                className={`sa-fro-tab${sortKey === t.key ? ' is-active' : ''}`}
                onClick={() => setSortKey(t.key)}
              >{t.label}</button>
            ))}
          </div>
        </header>

        <div className="sa-fro-search">
          <span className="material-symbols-outlined" aria-hidden="true">search</span>
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search FRO by name..." aria-label="Search FRO" />
        </div>

        <div className="sa-fro-list">
          {visible.length === 0 ? (
            <p className="sa-empty-note">No FROs match your filter.</p>
          ) : visible.map((r, i) => (
            <div key={r.id || i} className="sa-fro-row">
              <div className="sa-fro-person">
                <span className={`sa-fro-rank ${i === 0 ? 'is-1' : i === 1 ? 'is-2' : i === 2 ? 'is-3' : 'is-rest'}`}>{i + 1}</span>
                <div className="sa-fro-copy">
                  <span className="sa-fro-name">{r.name}</span>
                  <div className="sa-fro-meta">
                    <span className={`sa-fro-status ${r.st.rank <= 1 ? 'is-online' : r.st.rank <= 2 ? 'is-punched' : 'is-off'}`}>● {r.st.label}</span>
                    <span className={`sa-fro-ngo is-${r.ngoKey}`}>{froNgoLabel(r.ngo, r.ngoKey)}</span>
                  </div>
                </div>
              </div>
              <div className="sa-fro-right">
                <span className={`sa-fro-value${i === 0 ? ' is-top' : ''}`}>{fmtValue(r)}</span>
                <span className="sa-fro-sub">{fmtSub(r)}</span>
              </div>
            </div>
          ))}
        </div>
      </div>
      {sorted.length > 6 && (
        <button type="button" className="sa-view-all" onClick={() => setShowAll(v => !v)}>
          {showAll ? 'Show top 6' : `View all ${sorted.length} FROs`}
        </button>
      )}
    </article>
  )
}

/* ================================================================ */
/*                            DASHBOARD                             */
/* ================================================================ */
function DashboardSkeleton() {
  const Sk = ({ w = '100%', h = 12, r = 6, style }) => (
    <span className="sa-sk" style={{ width: w, height: h, borderRadius: r, ...style }} />
  );
  return (
    <div className="sa-dash sa-dash-skel" aria-busy="true" aria-label="Loading dashboard overview">
      <style>{CSS}{SKEL_CSS}</style>

      {/* Header */}
      <header className="sa-head">
        <div className="sa-head-copy">
          <Sk w={230} h={26} r={99} />
          <Sk w={320} h={28} r={8} style={{ marginTop: 6 }} />
          <Sk w={460} h={12} style={{ marginTop: 4 }} />
        </div>
        <div className="sa-head-actions">
          <Sk w={140} h={36} r={8} />
          <Sk w={240} h={38} r={999} />
          <Sk w={104} h={36} r={8} />
        </div>
      </header>

      {/* KPI cards */}
      <section className="sa-kpi-grid">
        {[0, 1, 2, 3].map(i => (
          <div key={i} className="sa-kpi-card">
            <div className="sa-kpi-top">
              <Sk w="54%" h={11} />
              <Sk w={58} h={20} r={99} />
            </div>
            <Sk w={i === 1 ? '72%' : '64%'} h={28} />
            <Sk w="78%" h={10} />
          </div>
        ))}
      </section>

      {/* Revenue + NGO breakdown */}
      <section className="sa-grid-2">
        <article className="sa-card sa-span-8">
          <div className="sa-card-head">
            <div className="sa-card-title-wrap">
              <Sk w={36} h={36} r={12} />
              <div>
                <Sk w={240} h={14} />
                <Sk w={190} h={10} style={{ marginTop: 6 }} />
              </div>
            </div>
            <div className="sa-rev-stats">
              <div className="sa-rev-stat"><Sk w={64} h={10} /><Sk w={100} h={16} style={{ marginTop: 4 }} /></div>
              <div className="sa-rev-stat"><Sk w={74} h={10} /><Sk w={86} h={16} style={{ marginTop: 4 }} /></div>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: 8, height: 200, padding: '16px 4px 0' }}>
            {[34, 48, 40, 62, 52, 72, 60, 82, 68, 88, 78, 96].map((h, i) => (
              <span key={i} className="sa-sk" style={{ flex: 1, height: `${h}%`, borderRadius: '6px 6px 2px 2px' }} />
            ))}
          </div>
          <div className="sa-card-head" style={{ marginTop: -4 }}>
            {Array.from({ length: 12 }).map((_, i) => <Sk key={i} w={24} h={9} />)}
          </div>
        </article>

        <article className="sa-card sa-span-4">
          <div className="sa-card-head">
            <div className="sa-card-title-wrap"><Sk w={20} h={20} r={6} /><Sk w={132} h={14} /></div>
            <Sk w={66} h={18} r={99} />
          </div>
          <div className="sa-ngo-list">
            {[0, 1, 2].map(i => (
              <div key={i} className="sa-ngo-tile" style={{ cursor: 'default' }}>
                <div className="sa-ngo-tile-head">
                  <div className="sa-ngo-name-wrap"><Sk w={54} h={15} /><Sk w={56} h={18} r={6} /></div>
                  <Sk w={92} h={16} />
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
                  <Sk w={150} h={10} />
                  <Sk w={78} h={10} />
                </div>
              </div>
            ))}
          </div>
        </article>
      </section>

      {/* FRO leaderboard + attendance / verification */}
      <section className="sa-grid-3">
        <article className="sa-card sa-span-7">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div className="sa-card-head">
              <div className="sa-card-title-wrap"><Sk w={20} h={20} r={6} /><Sk w={190} h={14} /></div>
              <Sk w={210} h={32} r={8} />
            </div>
            <Sk w="100%" h={38} r={8} />
            <div className="sa-fro-list">
              {[0, 1, 2, 3, 4, 5].map(i => (
                <div key={i} className="sa-fro-row">
                  <div className="sa-fro-person">
                    <Sk w={28} h={28} r={99} />
                    <div className="sa-fro-copy">
                      <Sk w={110 + (i % 3) * 24} h={13} />
                      <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                        <Sk w={70} h={10} />
                        <Sk w={40} h={12} r={4} />
                      </div>
                    </div>
                  </div>
                  <div className="sa-fro-right">
                    <Sk w={74} h={13} />
                    <Sk w={46} h={10} style={{ marginTop: 5, marginLeft: 'auto' }} />
                  </div>
                </div>
              ))}
            </div>
          </div>
          <Sk w="100%" h={36} r={8} />
        </article>

        <div className="sa-stack sa-span-5">
          <article className="sa-card">
            <div className="sa-card-head">
              <div className="sa-card-title-wrap"><Sk w={20} h={20} r={6} /><Sk w={160} h={14} /></div>
              <Sk w={72} h={18} r={99} />
            </div>
            <div className="sa-att-body">
              <div className="sa-sk sa-att-donut" style={{ borderRadius: '50%' }} />
              <div className="sa-att-tiles">
                {[0, 1, 2].map(i => (
                  <div key={i} className="sa-att-tile" style={{ cursor: 'default' }}>
                    <Sk w="60%" h={10} />
                    <Sk w="48%" h={18} style={{ marginTop: 4 }} />
                  </div>
                ))}
              </div>
            </div>
          </article>

          <article className="sa-card">
            <div className="sa-card-head">
              <div className="sa-card-title-wrap"><Sk w={20} h={20} r={6} /><Sk w={210} h={14} /></div>
              <Sk w={78} h={18} r={99} />
            </div>
            <Sk w="100%" h={8} r={999} />
            <div className="sa-verify-tiles">
              {[0, 1, 2].map(i => (
                <div key={i} className="sa-verify-tile" style={{ cursor: 'default' }}>
                  <Sk w="60%" h={10} />
                  <Sk w="44%" h={18} style={{ marginTop: 4 }} />
                  <Sk w="52%" h={9} style={{ marginTop: 4 }} />
                </div>
              ))}
            </div>
          </article>
        </div>
      </section>

      {/* Bottom 3 cards */}
      <section className="sa-grid-4">
        <article className="sa-card">
          <div className="sa-card-head">
            <div className="sa-card-title-wrap"><Sk w={20} h={20} r={6} /><Sk w={140} h={14} /></div>
            <Sk w={104} h={28} r={8} />
          </div>
          <div className="sa-perf-list">
            {[0, 1, 2, 3, 4].map(i => (
              <div key={i} className="sa-perf-row">
                <div className="sa-perf-top"><Sk w={120 + (i % 2) * 30} h={12} /><Sk w={64} h={10} /></div>
                <Sk w="100%" h={6} r={999} />
              </div>
            ))}
          </div>
        </article>

        <article className="sa-card">
          <div className="sa-card-head">
            <div className="sa-card-title-wrap"><Sk w={20} h={20} r={6} /><Sk w={180} h={14} /></div>
            <Sk w={54} h={10} />
          </div>
          <div className="sa-receipt-list">
            {[0, 1, 2].map(i => (
              <div key={i} className="sa-receipt-card">
                <Sk w="64%" h={12} />
                <Sk w="54%" h={18} style={{ marginTop: 4 }} />
                <Sk w="50%" h={10} style={{ marginTop: 4 }} />
              </div>
            ))}
          </div>
        </article>

        <article className="sa-card">
          <div className="sa-card-head">
            <div className="sa-card-title-wrap"><Sk w={20} h={20} r={6} /><Sk w={130} h={14} /></div>
            <Sk w={30} h={18} r={99} />
          </div>
          <ul className="sa-act-list">
            {[0, 1, 2, 3, 4].map(i => (
              <li key={i} className="sa-act-row">
                <div className="sa-act-copy">
                  <Sk w={`${66 + (i % 3) * 10}%`} h={12} />
                  <Sk w="46%" h={9} style={{ marginTop: 6 }} />
                </div>
                <Sk w={34} h={10} />
              </li>
            ))}
          </ul>
        </article>
      </section>
    </div>
  );
}


export default function Dashboard() {
  const [period, setPeriod] = useState('all')
  const [loading, setLoading] = useState(false)
  const [data, setData] = useState(null)
  const [err, setErr] = useState('')
  const [animated, setAnimated] = useState(false)
  const [nameModal, setNameModal] = useState(null)
  const [listModal, setListModal] = useState(null)
  const [ngoStationModal, setNgoStationModal] = useState(null)
  const [froLiveData, setFroLiveData] = useState([])
  const [performerPeriod, setPerformerPeriod] = useState('all')
  const [performerKind, setPerformerKind] = useState('fros')
  const [receiptStats, setReceiptStats] = useState([])
  const [ngoCollections, setNgoCollections] = useState([])
  const [accLeads, setAccLeads] = useState([])
  const [recLeads, setRecLeads] = useState([])
  const [ready, setReady] = useState(false) // secondary requests wait for the main dashboard call
  const [ngoFilter, setNgoFilter] = useState('all')
  const [kpi, setKpi] = useState(null)
  const [kpiLoading, setKpiLoading] = useState(true)
  const kpiReqRef = useRef(0)

  /* ---------- one-time loads ---------- */
  useEffect(() => { const t = setTimeout(() => setAnimated(true), 150); return () => clearTimeout(t) }, [])
  useEffect(() => { if (!ready) return; getReceiptStats().then(d => setReceiptStats(Array.isArray(d?.statsByProject) ? d.statsByProject : [])).catch(() => {}) }, [ready])
  // Per-NGO accounts collection (today/month) — the same source the accounts
  // panel's Collections card reads, so the dashboard NGO cards agree with it.
  useEffect(() => { if (!ready) return; api('/accounts/collections', { _prefix: 'ucs' }).then(d => setNgoCollections(Array.isArray(d) ? d : [])).catch(() => {}) }, [ready])
  // Lead-verification counts come from the same /accounts/leads route the
  // Accounts modals and the accounts panel list use, so the tiles match the
  // modal that opens on click (the dashboard payload's own slice is scoped
  // narrower and disagreed with the panel).
  useEffect(() => { if (!ready) return; getAccountsLeads().then(d => setAccLeads(asList(d))).catch(() => {}) }, [ready])

  /* ---------- live data (refreshed via realtime) ---------- */
  const fetchDashboard = useCallback(() => getDashboard(period).then(d => { setData(d); setErr('') }).catch(e => setErr(e.message)), [period])
  useEffect(() => { setLoading(true); fetchDashboard().finally(() => { setLoading(false); setReady(true) }) }, [fetchDashboard])

  // Top KPI strip — one request scoped to the selected period + NGO so the four
  // cards actually change when either filter changes (and show a loading state
  // while the new numbers come in).
  const fetchKpi = useCallback(({ silent = false } = {}) => {
    const reqId = ++kpiReqRef.current
    if (!silent) setKpiLoading(true)
    return api(`/dashboard/super-admin-kpi?period=${period}&ngo=${ngoFilter}`)
      .then(d => { if (reqId === kpiReqRef.current) { setKpi(d); setKpiLoading(false) } })
      .catch(e => { if (reqId === kpiReqRef.current) setKpiLoading(false); console.error('KPI API error:', e.message) })
  }, [period, ngoFilter])
  useEffect(() => { fetchKpi() }, [fetchKpi])

  const fetchFroLive = useCallback(() => {
    api('/fro/status', { _prefix: 'ucs' }).then(d => setFroLiveData(Array.isArray(d) ? d : [])).catch(e => console.error('API error:', e.message))
  }, [])
  useEffect(() => { if (ready) fetchFroLive() }, [ready, fetchFroLive])

  // Recruiter leads feed the "Top recruiters" ranking; the period control below
  // filters them client-side (the /leads route ignores any period param).
  useEffect(() => { if (!ready) return; getRecruiterLeads().then(d => setRecLeads(asList(d))).catch(() => {}) }, [ready])

  /* ---------- realtime (debounced) ---------- */
  const timers = useRef({})
  const debounce = useCallback((key, fn, ms = 1200) => {
    clearTimeout(timers.current[key])
    timers.current[key] = setTimeout(fn, ms)
  }, [])
  useEffect(() => () => Object.values(timers.current).forEach(clearTimeout), [])

  const refreshAggregates = useCallback(() => debounce('agg', () => { fetchDashboard(); fetchKpi({ silent: true }) }), [debounce, fetchDashboard, fetchKpi])
  const refreshFro = useCallback(() => debounce('fro', () => { fetchFroLive(); fetchDashboard(); fetchKpi({ silent: true }) }), [debounce, fetchFroLive, fetchDashboard, fetchKpi])
  const rt = (fn) => ({ event: '*', onInsert: fn, onUpdate: fn, onDelete: fn })
  ;['leads', 'workers', 'attendance', 'events', 'leaves', 'attendance_corrections', 'receipts', 'fro_donor_logs', 'fro_assignments', 'salary_history'].forEach(t => useRealtime(t, rt(refreshAggregates))) // eslint-disable-line react-hooks/rules-of-hooks
  useRealtime('fro_live_status', rt(refreshFro))

  /* ---------- early states ---------- */
  if (err) return <div className="sa-err-card">Error: {err}</div>
  if (!data) return <DashboardSkeleton />

  /* ---------- derived data ---------- */
  const {
    ngos: ngosD = {}, workers: workersD = {}, attendance: attD = {},
    recent_activities: activities = [],
    froAssignments = [],
  } = data
  const ngoUserCounts = ngosD.per_ngo || []
  // Lead-verification tiles, derived from /accounts/leads (the accounts panel's
  // own list) so they match the accounts panel and the modal each tile opens.
  const acc = (() => {
    const out = { pending: 0, pendingAmount: 0, verified: 0, verifiedAmount: 0, today: 0, todayAmount: 0 }
    for (const l of accLeads) {
      const amt = Number(l.amount) || 0
      const st = lc(l.accounts_status)
      if (st === 'pending') { out.pending++; out.pendingAmount += amt }
      else if (st === 'verified') {
        out.verified++; out.verifiedAmount += amt
        if (l.verified_at?.slice(0, 10) === todayStr()) { out.today++; out.todayAmount += amt }
      }
    }
    return out
  })()

  // Monthly revenue — verified collections bucketed by the month they were
  // verified, from the same /accounts/leads rows `acc` uses. The backend's own
  // trend query omitted the lead filters, so it over-counted (its 12-month
  // total exceeded the all-time verified total); this stays consistent with the
  // Verified tile above.
  const monthlyRevenue = (() => {
    const now = new Date()
    const months = []
    for (let i = 11; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1)
      months.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`)
    }
    const bucket = Object.fromEntries(months.map(m => [m, { month: m, amount: 0, count: 0 }]))
    for (const l of accLeads) {
      if (lc(l.accounts_status) !== 'verified') continue
      const key = l.verified_at?.slice(0, 7)
      if (bucket[key]) { bucket[key].amount += Number(l.amount) || 0; bucket[key].count++ }
    }
    return months.map(m => bucket[m])
  })()

  // Top performers — derived client-side so the period control actually filters
  // (the dashboard endpoint hardcodes these all-time). FROs are ranked by
  // verified collection, recruiters by lead count, both within the window.
  const performers = (() => {
    const now = new Date()
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate())
    const windowStart =
      performerPeriod === 'all' ? null
        : performerPeriod === 'today' ? startOfToday
          : (() => { const d = new Date(startOfToday); d.setDate(d.getDate() - (performerPeriod === '7d' ? 6 : 364)); return d })()
    const inWindow = (ts) => {
      if (!windowStart) return true
      if (!ts) return false
      const t = new Date(ts).getTime()
      return !Number.isNaN(t) && t >= windowStart.getTime()
    }

    const froTotals = {}
    for (const l of accLeads) {
      if (lc(l.accounts_status) !== 'verified') continue
      if (!inWindow(l.verified_at || l.created_at)) continue
      const name = l.agent_name || 'Unknown'
      froTotals[name] = (froTotals[name] || 0) + (Number(l.amount) || 0)
    }
    const fros = Object.entries(froTotals)
      .map(([name, totalCollection], i) => ({ id: `fro-${i}`, name, totalCollection }))
      .filter(f => f.totalCollection > 0)
      .sort((a, b) => b.totalCollection - a.totalCollection)
      .slice(0, 5)

    const recTotals = {}
    for (const l of recLeads) {
      if (!inWindow(l.created_at)) continue
      const rid = l.recruiter_id || l.created_by
      if (!rid) continue
      const name = l.workers?.name || l.created_by_name || 'Unknown'
      const cur = recTotals[rid]
      if (cur) cur.leadCount++
      else recTotals[rid] = { id: `rec-${rid}`, name, leadCount: 1 }
    }
    const recruiters = Object.values(recTotals)
      .filter(r => r.leadCount > 0)
      .sort((a, b) => b.leadCount - a.leadCount)
      .slice(0, 5)

    return { fros, recruiters }
  })()

  const hasToday = attD.today?.present !== undefined
  const attSrc = hasToday ? attD.today : attD.by_worker || {}
  const attDetails = hasToday ? attD.today_details || {} : attD.details || {}
  // Percent from the same counts the card shows (backend `percent` is period-wide and can exceed 100).
  const attTotal = (attSrc.present ?? 0) + (attSrc.late ?? 0) + (attSrc.absent ?? 0)
  const attPercent = attTotal > 0 ? Math.min(100, Math.round((((attSrc.present ?? 0) + (attSrc.late ?? 0)) / attTotal) * 100)) : 0
  const attSegments = [
    { label: 'Present', value: attSrc.present ?? 0, color: MINT, text: MINT_DEEP },
    { label: 'Late', value: attSrc.late ?? 0, color: AMBER_LIGHT, text: '#9C6F14' },
    { label: 'Absent', value: attSrc.absent ?? 0, color: BLUSH, text: RED },
  ]
  const openAttendance = (label) => {
    const seg = attSegments.find(s => s.label === label)
    setNameModal({ title: `${label} Volunteers`, color: seg.text, names: attDetails[label.toLowerCase()] || [] })
  }

  const greeting = (h => (h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'))(new Date().getHours())
  const dateStr = new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })

  const revMax = Math.max(...monthlyRevenue.map(m => m.amount), 1)
  const revPts = monthlyRevenue.map((m, i) => `${(i / (monthlyRevenue.length - 1 || 1)) * 100},${95 - (m.amount / revMax) * 85}`)
  const revTotal = monthlyRevenue.reduce((s, m) => s + m.amount, 0)
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

  const ACTIVITY_ICONS = {
    verified: ['check_circle', MINT_DEEP], rejected: ['cancel', RED], lead_created: ['person_add', '#4C7C8C'],
    worker_joined: ['how_to_reg', MINT_DEEP], notification: ['notifications', AMBER],
  }
  const timeAgo = (t) => {
    const m = Math.floor((Date.now() - new Date(t)) / 60000)
    if (m < 1) return 'Just now'
    if (m < 60) return `${m}m ago`
    if (m < 1440) return `${Math.floor(m / 60)}h ago`
    return new Date(t).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
  }

  const NGO_CARDS = [
    { key: 'bsct', label: 'BSCT', tone: 'tertiary', match: (n) => lc(n).includes('bsct') || lc(n).includes('sevak') },
    { key: 'aflf', label: 'AFLF', tone: 'primary', match: (n) => lc(n).includes('aflf') || lc(n).includes('ashray') },
    { key: 'mann', label: 'MANN', tone: 'secondary', match: (n) => lc(n).includes('mann') || lc(n).startsWith('man') },
  ]
  const ngoSummaries = NGO_CARDS.map(card => {
    const ngoObj = ngoUserCounts.find(n => card.match(n.name))
    const coll = ngoCollections.find(c => c.project_id === card.key)
    const fros = froLiveData.filter(f => card.match(f.worker?.ngo_name || ''))
    const live = fros.filter(f => statusOf(f).rank <= 1).length
    const calls = fros.reduce((s, f) => s + num(f.performance?.today_calls), 0)
    const data = fros.reduce((s, f) => s + num(f.performance?.data_used), 0)
    return {
      ...card,
      name: ngoObj?.name || card.label,
      workers: ngoObj?.workers || ngoObj?.count || 0,
      today: Number(coll?.today_total || 0),
      month: Number(coll?.month_total || 0),
      live, calls, data,
    }
  })
  const visibleNgos = ngoFilter === 'all' ? ngoSummaries : ngoSummaries.filter(n => n.key === ngoFilter)
  const totalWorkers = workersD.total || 0
  const verifyTotal = acc.pending + acc.verified
  const verifyPct = verifyTotal > 0 ? Math.round((acc.verified / verifyTotal) * 1000) / 10 : 100
  const verifiedBarPct = verifyTotal > 0 ? (acc.verified / verifyTotal) * 100 : 100
  const currentYear = new Date().getFullYear()
  const revMaxVal = Math.max(...monthlyRevenue.map(m => m.amount), 1)
  const CHART_W = 640, CHART_TOP = 24, CHART_BOTTOM = 176
  const revCoords = monthlyRevenue.map((m, i) => ({
    x: Math.round((i / (monthlyRevenue.length - 1 || 1)) * CHART_W * 10) / 10,
    y: Math.round((CHART_BOTTOM - (m.amount / revMaxVal) * (CHART_BOTTOM - CHART_TOP)) * 10) / 10,
  }))
  const revLine = revCoords.map((p, i) => `${i ? 'L' : 'M'}${p.x},${p.y}`).join(' ')
  const revArea = `${revLine} L${revCoords.length ? revCoords[revCoords.length - 1].x : CHART_W},${CHART_BOTTOM} L${revCoords.length ? revCoords[0].x : 0},${CHART_BOTTOM} Z`
  const topPerfList = performerKind === 'fros' ? performers.fros : performers.recruiters
  const topPerfValue = (x) => (performerKind === 'fros' ? x.totalCollection : x.leadCount)
  const topPerfMax = Math.max(...topPerfList.map(topPerfValue), 1)
  const perfTones = ['secondary', 'primary', 'tertiary', 'muted', 'muted']
  const receiptCards = (receiptStats || []).slice(0, 3)
  const recentList = activities.slice(0, 5)

  // Top KPI strip — values come from /dashboard/super-admin-kpi scoped to the
  // selected period + NGO, so every timeframe / NGO change fetches fresh numbers.
  const kpiBusy = kpiLoading || !kpi
  const kpiPeriodLabel = PERIODS.find(p => p.key === period)?.label || 'All Time'
  const ngoLabelOf = (key) => ({ bsct: 'BSCT', aflf: 'AFLF', mann: 'MANN' }[key] || String(key || '').toUpperCase())
  const kpiNgoLabel = ngoFilter !== 'all' ? ngoLabelOf(ngoFilter) : null
  const kpiLiveCount = (() => {
    if (ngoFilter === 'all') return froLiveData.filter(f => statusOf(f).rank <= 1).length
    const card = NGO_CARDS.find(c => c.key === ngoFilter)
    return froLiveData.filter(f => card && card.match(f.worker?.ngo_name || '') && statusOf(f).rank <= 1).length
  })()
  const kpiCallsByNgo = (kpi?.outreach?.by_ngo || [])
    .filter(n => ngoFilter === 'all' || n.key === ngoFilter)
    .filter(n => n.calls > 0)
    .map(n => `${n.label} ${n.calls.toLocaleString('en-IN')}`)
    .join(' · ') || 'No calls logged yet'

  return (
    <div className="sa-dash">
      <style>{CSS}</style>

      {/* ---------- Top command header ---------- */}
      <header className="sa-head">
        <div className="sa-head-copy">
          <span className="sa-date-pill">
            <span className="material-symbols-outlined" aria-hidden="true">schedule</span>
            {dateStr} · {ngoUserCounts.length || ngosD.total || 0} NGOs active
          </span>
          <h1 className="sa-head-title">Executive Operations Overview</h1>
          <p className="sa-head-sub">Unified collections, live FRO activity, lead verification, and trust payroll in one workspace.</p>
        </div>
        <div className="sa-head-actions">
          <select
            className="sa-ngo-select"
            aria-label="Filter dashboard by NGO"
            value={ngoFilter}
            onChange={e => setNgoFilter(e.target.value)}
          >
            <option value="all">All NGOs ({ngoUserCounts.length || ngosD.total || 0})</option>
            <option value="bsct">BSCT</option>
            <option value="aflf">AFLF</option>
            <option value="mann">MANN</option>
          </select>
          <div className="sa-range-group" role="group" aria-label="Timeframe filter">
            {PERIODS.map(p => (
              <button
                key={p.key}
                type="button"
                className={`sa-range-btn${period === p.key ? ' is-active' : ''}`}
                disabled={loading}
                onClick={() => setPeriod(p.key)}
              >
                {loading && period === p.key ? '◉ ' : ''}{p.label}
              </button>
            ))}
          </div>
          <button type="button" className="sa-export-btn" onClick={() => exportToExcel(data, period)}>
            <span className="material-symbols-outlined" aria-hidden="true">download</span>
            <span>Export</span>
          </button>
        </div>
      </header>

      {/* ---------- Row 1: Executive KPI cards ---------- */}
      <section className="sa-kpi-grid" aria-label="Executive summary metrics" aria-busy={kpiBusy}>
        <article className={`sa-kpi-card${kpiBusy ? ' is-loading' : ''}`}>
          <div className="sa-kpi-top">
            <span className="sa-kpi-label">{period === 'today' ? 'Collection today' : `Collection · ${kpiPeriodLabel}`}</span>
            {kpiBusy
              ? <span className="sa-pill is-tertiary"><span className="sa-sk sa-kpi-sk-pill" /></span>
              : <span className="sa-pill is-tertiary">{kpiNgoLabel || `${kpi.ngo_count ?? ngoUserCounts.length} NGOs`}</span>}
          </div>
          {kpiBusy
            ? <span className="sa-sk sa-kpi-sk-value" aria-hidden="true" />
            : <span className="sa-kpi-value is-primary">{inr(kpi.collections.period_total)}</span>}
          {kpiBusy
            ? <span className="sa-sk sa-kpi-sk-foot" aria-hidden="true" />
            : <span className="sa-kpi-foot">Month: {inr(kpi.collections.month_total)}</span>}
        </article>

        <article className={`sa-kpi-card${kpiBusy ? ' is-loading' : ''}`}>
          <div className="sa-kpi-top">
            <span className="sa-kpi-label">Active workforce</span>
            {kpiBusy
              ? <span className="sa-pill is-primary"><span className="sa-sk sa-kpi-sk-pill" /></span>
              : <span className="sa-pill is-primary">{kpiLiveCount} live</span>}
          </div>
          {kpiBusy
            ? <span className="sa-sk sa-kpi-sk-value" aria-hidden="true" />
            : <span className="sa-kpi-value">{Number(kpi.workforce.active).toLocaleString('en-IN')} / {Number(kpi.workforce.total).toLocaleString('en-IN')}</span>}
          {kpiBusy
            ? <span className="sa-sk sa-kpi-sk-foot" aria-hidden="true" />
            : <span className="sa-kpi-foot">Punched in · {kpi.workforce.attendance_pct}% attendance</span>}
        </article>

        <article className={`sa-kpi-card${kpiBusy ? ' is-loading' : ''}`}>
          <div className="sa-kpi-top">
            <span className="sa-kpi-label">{period === 'today' ? 'Outreach volume today' : `Outreach volume · ${kpiPeriodLabel}`}</span>
            {kpiBusy
              ? <span className="sa-pill is-neutral"><span className="sa-sk sa-kpi-sk-pill" /></span>
              : <span className="sa-pill is-neutral">{Number(kpi.outreach.data).toLocaleString('en-IN')} data</span>}
          </div>
          {kpiBusy
            ? <span className="sa-sk sa-kpi-sk-value" aria-hidden="true" />
            : <span className="sa-kpi-value">{Number(kpi.outreach.calls).toLocaleString('en-IN')} calls</span>}
          {kpiBusy
            ? <span className="sa-sk sa-kpi-sk-foot" aria-hidden="true" />
            : <span className="sa-kpi-foot">{kpiCallsByNgo}</span>}
        </article>

        <article className={`sa-kpi-card${kpiBusy ? ' is-loading' : ''}`}>
          <div className="sa-kpi-top">
            <span className="sa-kpi-label">Monthly payroll payable</span>
            <span className="sa-pill is-secondary">Due</span>
          </div>
          {kpiBusy
            ? <span className="sa-sk sa-kpi-sk-value" aria-hidden="true" />
            : <span className="sa-kpi-value">{inr(kpi.payroll.salary)}</span>}
          {kpiBusy
            ? <span className="sa-sk sa-kpi-sk-foot" aria-hidden="true" />
            : <span className="sa-kpi-foot">Avg {inr(kpi.payroll.avg)} / volunteer</span>}
        </article>
      </section>

      {/* ---------- Row 2: Monthly revenue + NGO breakdown ---------- */}
      <section className="sa-grid-2" aria-label="Revenue trend and NGO comparison">
        <article className="sa-card is-elevated sa-span-8">
          <header className="sa-card-head">
            <div className="sa-card-title-wrap">
              <span className="sa-card-icon-tile"><span className="material-symbols-outlined" aria-hidden="true">trending_up</span></span>
              <div>
                <h2 className="sa-card-title">Monthly revenue &amp; collection velocity</h2>
                <span className="sa-card-sub">Verified trust receipts across {currentYear}</span>
              </div>
            </div>
            <div className="sa-rev-stats">
              <div className="sa-rev-stat">
                <span>YTD Total</span>
                <strong className="is-primary">{inr(revTotal)}</strong>
              </div>
              <div className="sa-rev-stat">
                <span>Monthly Avg</span>
                <strong>{inr(Math.round(revTotal / Math.max(monthlyRevenue.length, 1)))}</strong>
              </div>
            </div>
          </header>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <svg className="sa-chart-svg" viewBox="0 0 640 200" preserveAspectRatio="none" role="img" aria-label={`Monthly revenue area chart from January to December ${currentYear}`}>
              {[24, 74, 124].map(y => (
                <line key={y} x1="0" y1={y} x2="640" y2={y} stroke="#e2e8f0" strokeWidth="1" strokeDasharray="3 3" />
              ))}
              <line x1="0" y1="176" x2="640" y2="176" stroke="#e2e8f0" strokeWidth="1" />
              <polygon points={revArea} fill="#e0f2fe" fillOpacity="0.75" />
              <path d={revLine} fill="none" stroke="#1d4ed8" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
              {revCoords.length > 0 && (
                <circle cx={revCoords[revCoords.length - 1].x} cy={revCoords[revCoords.length - 1].y} r="5" fill="#0284c7" />
              )}
            </svg>
            <div className="sa-chart-labels">
              {monthlyRevenue.map(m => (
                <span key={m.month}>{MONTHS[Number(String(m.month).slice(5, 7)) - 1]}</span>
              ))}
            </div>
          </div>
        </article>

        <article className="sa-card sa-span-4">
          <header className="sa-card-head">
            <div className="sa-card-title-wrap">
              <span className="material-symbols-outlined" aria-hidden="true">apartment</span>
              <h2 className="sa-card-title">NGO breakdown</h2>
            </div>
            <span className="sa-pill is-outline">{Number(totalWorkers).toLocaleString('en-IN')} total</span>
          </header>

          <div className="sa-ngo-list">
            {visibleNgos.map(n => (
              <button
                key={n.key}
                type="button"
                className={`sa-ngo-tile${ngoFilter === n.key ? ' is-active' : ''}`}
                onClick={() => setNgoFilter(ngoFilter === n.key ? 'all' : n.key)}
              >
                <div className="sa-ngo-tile-head">
                  <div className="sa-ngo-name-wrap">
                    <span className={`sa-ngo-name is-${n.tone}`}>{n.label}</span>
                    <span className={`sa-pill ${n.tone === 'tertiary' ? 'is-tertiary' : n.tone === 'secondary' ? 'is-secondary' : 'is-primary'}`}>{n.live} live</span>
                  </div>
                  <span className={`sa-ngo-money${n.today === 0 ? ' is-zero' : ''}`}>{inr(n.today)}</span>
                </div>
                <div className="sa-ngo-meta">
                  <span>{n.workers} volunteers · {n.calls.toLocaleString('en-IN')} calls</span>
                  <span className="sa-mono">Mo: {money(n.month)}</span>
                </div>
              </button>
            ))}
          </div>
        </article>
      </section>

      {/* ---------- Row 3: FRO leaderboard + attendance / verification ---------- */}
      <section className="sa-grid-3" aria-label="FRO leaderboard and operational health">
        <FroLeaderboard froLiveData={froLiveData} ngoFilter={ngoFilter} />

        <div className="sa-stack sa-span-5">
          <article className="sa-card">
            <header className="sa-card-head">
              <div className="sa-card-title-wrap">
                <span className="material-symbols-outlined" aria-hidden="true">how_to_reg</span>
                <h2 className="sa-card-title">Attendance today</h2>
              </div>
              <span className="sa-pill is-neutral">{attPercent}% rate</span>
            </header>

            <div className="sa-att-body">
              <div className="sa-att-donut">
                <svg viewBox="0 0 120 120" aria-hidden="true">
                  <circle cx="60" cy="60" r="46" fill="none" stroke="#e2e8f0" strokeWidth="14" />
                  {(() => {
                    const C = 2 * Math.PI * 46
                    let offset = 0
                    return attSegments.map((seg, i) => {
                      if (!attTotal || !seg.value) return null
                      const len = (seg.value / attTotal) * C
                      const el = (
                        <circle
                          key={seg.label}
                          cx="60" cy="60" r="46" fill="none"
                          stroke={i === 0 ? '#0284c7' : i === 1 ? '#b45309' : '#dc2626'}
                          strokeWidth="14"
                          strokeDasharray={`${len} ${C - len}`}
                          strokeDashoffset={-offset}
                        />
                      )
                      offset += len
                      return el
                    })
                  })()}
                </svg>
                <div className="sa-att-donut-center">
                  <strong>{attTotal.toLocaleString('en-IN')}</strong>
                  <span>Total</span>
                </div>
              </div>

              <div className="sa-att-tiles">
                {attSegments.map((seg, i) => (
                  <button
                    key={seg.label}
                    type="button"
                    className={`sa-att-tile ${i === 0 ? 'is-present' : i === 1 ? 'is-late' : 'is-absent'}`}
                    onClick={() => openAttendance(seg.label)}
                  >
                    <span>{seg.label}</span>
                    <strong>{Number(seg.value || 0).toLocaleString('en-IN')}</strong>
                  </button>
                ))}
              </div>
            </div>
          </article>

          <article className="sa-card">
            <header className="sa-card-head">
              <div className="sa-card-title-wrap">
                <span className="material-symbols-outlined" aria-hidden="true">verified_user</span>
                <h2 className="sa-card-title">Accounts — lead verification</h2>
              </div>
              <span className="sa-pill is-tertiary">{verifyPct}% verified</span>
            </header>

            <div className="sa-verify-bar" aria-hidden="true">
              <span className="is-verified" style={{ width: `${verifiedBarPct}%` }} />
              <span className="is-pending" style={{ width: `${100 - verifiedBarPct}%` }} />
            </div>

            <div className="sa-verify-tiles">
              <button type="button" className="sa-verify-tile" onClick={() => setListModal('acc_pending')}>
                <span>Pending</span>
                <strong>{Number(acc.pending || 0).toLocaleString('en-IN')}</strong>
                <small>{inr(acc.pendingAmount)}</small>
              </button>
              <button type="button" className="sa-verify-tile" onClick={() => setListModal('acc_verified')}>
                <span>Verified</span>
                <strong>{Number(acc.verified || 0).toLocaleString('en-IN')}</strong>
                <small>{inr(acc.verifiedAmount)}</small>
              </button>
              <button type="button" className="sa-verify-tile" onClick={() => setListModal('acc_verified_today')}>
                <span>Today</span>
                <strong className="is-primary">{Number(acc.today || 0).toLocaleString('en-IN')}</strong>
                <small>{inr(acc.todayAmount)}</small>
              </button>
            </div>
          </article>
        </div>
      </section>

      {/* ---------- Row 4: Top performers / Receipts / Recent activity ---------- */}
      <section className="sa-grid-4" aria-label="Performers, receipts, and activity">
        <article className="sa-card">
          <header className="sa-card-head">
            <div className="sa-card-title-wrap">
              <span className="material-symbols-outlined" aria-hidden="true">emoji_events</span>
              <h2 className="sa-card-title">Top performers</h2>
            </div>
            <div className="sa-fro-tabs" role="tablist" aria-label="Performer type">
              {PERFORMER_KINDS.map(k => (
                <button
                  key={k.key}
                  type="button"
                  role="tab"
                  aria-selected={performerKind === k.key}
                  className={`sa-fro-tab${performerKind === k.key ? ' is-active' : ''}`}
                  onClick={() => setPerformerKind(k.key)}
                >{k.label}</button>
              ))}
            </div>
          </header>

          <div className="sa-perf-list">
            {topPerfList.length === 0 ? (
              <p className="sa-empty-note">{performerKind === 'fros' ? 'No FRO collection data yet' : 'No recruiter lead data yet'}</p>
            ) : topPerfList.map((x, i) => (
              <div key={x.id || i} className="sa-perf-row">
                <div className="sa-perf-top">
                  <span className="sa-perf-name">{i + 1}. {x.name}</span>
                  <span className={`sa-perf-val is-${perfTones[i] || 'muted'}`}>{performerKind === 'fros' ? inr(x.totalCollection) : `${x.leadCount} leads`}</span>
                </div>
                <div className="sa-perf-track">
                  <span className={`is-${perfTones[i] || 'muted'}`} style={{ width: `${Math.max(8, (topPerfValue(x) / topPerfMax) * 100)}%` }} />
                </div>
              </div>
            ))}
          </div>
        </article>

        <article className="sa-card">
          <header className="sa-card-head">
            <div className="sa-card-title-wrap">
              <span className="material-symbols-outlined" aria-hidden="true">receipt_long</span>
              <h2 className="sa-card-title">Trust receipt overview</h2>
            </div>
            <span className="sa-pill is-outline">All time</span>
          </header>
          <div className="sa-receipt-list">
            {receiptCards.length === 0 ? (
              <p className="sa-empty-note">No receipt data yet.</p>
            ) : receiptCards.map(g => (
              <div key={g.project_id || 'unknown'} className="sa-receipt-card">
                <span className="sa-receipt-name">{PROJECT_LABELS[g.project_id] || g.project_id || 'Unknown'}</span>
                <span className="sa-receipt-amt">{inr(g.total_amount)}</span>
                <span className="sa-receipt-meta">{Number(g.count || 0).toLocaleString('en-IN')} receipts · {Number(g.donors || 0).toLocaleString('en-IN')} donors</span>
              </div>
            ))}
          </div>
        </article>

        <article className="sa-card">
          <header className="sa-card-head">
            <div className="sa-card-title-wrap">
              <span className="material-symbols-outlined" aria-hidden="true">history</span>
              <h2 className="sa-card-title">Recent activity</h2>
            </div>
            <span className="sa-pill is-neutral">{activities.length}</span>
          </header>
          {recentList.length === 0 ? (
            <p className="sa-empty-note">No recent activity</p>
          ) : (
            <ul className="sa-act-list">
              {recentList.map((a, i) => (
                <li key={i} className="sa-act-row">
                  <div className="sa-act-copy">
                    <span className="sa-act-msg">{a.message}</span>
                    <span className="sa-act-meta">{a.detail}</span>
                  </div>
                  <span className="sa-act-time">{a.time ? timeAgo(a.time) : ''}</span>
                </li>
              ))}
            </ul>
          )}
        </article>
      </section>

      {/* ================= MODALS ================= */}
      {nameModal && <NameListModal {...nameModal} onClose={() => setNameModal(null)} />}
      {listModal && <ListModal type={listModal} onClose={() => setListModal(null)} />}
      {ngoStationModal && (
        <NgoStationModal ngoName={ngoStationModal} ngoId={ngoUserCounts.find(n => n?.name === ngoStationModal)?.id || ''} onClose={() => setNgoStationModal(null)} />
      )}
    </div>
  )
}

/* ================= STYLES (scoped with nd-) ================= */
const CSS = `
.nd-mb { margin-bottom: 20px; }
.nd-card { background:#fff; border:1px solid #DFEDE4; border-radius:16px; padding:18px 20px; box-shadow:0 1px 2px rgba(30,77,59,.04), 0 8px 24px -12px rgba(30,77,59,.08); font-family:inherit; text-align:left; }
.nd-auto-grid { display:grid; grid-template-columns:repeat(auto-fit, minmax(min(var(--min,280px),100%), 1fr)); gap:14px; }
.nd-sec-head { display:flex; align-items:center; gap:8px; margin-bottom:14px; flex-wrap:wrap; }
.nd-sec-icon { font-size:18px; color:${MINT_DEEP}; }
.nd-section-title { margin:0; font-size:14px; font-weight:700; color:${MINT_DARK}; }
.nd-sec-right { margin-left:auto; display:flex; align-items:center; gap:10px; flex-wrap:wrap; }
.nd-sec-note { font-size:12px; color:#94a3b8; font-weight:600; }
.nd-muted { color:#94a3b8; font-size:13px; margin:8px 0 0; }
.nd-greeting { display:inline-flex; align-items:center; gap:6px; padding:5px 12px; border-radius:99px; background:${MINT_LIGHT}; color:${MINT_DEEP}; font-size:12px; font-weight:700; }
button:focus-visible { outline:2px solid ${MINT_DARK}; outline-offset:2px; }

.nd-seg { display:inline-flex; gap:3px; background:#F1F5F2; border-radius:10px; padding:3px; }
.nd-seg button { border:none; background:transparent; border-radius:8px; padding:5px 12px; font:inherit; font-size:12px; font-weight:700; color:#94a3b8; cursor:pointer; display:flex; align-items:center; gap:6px; }
.nd-seg button.on { background:#fff; color:${MINT_DARK}; box-shadow:0 1px 4px rgba(0,0,0,.08); }
.nd-seg-badge { background:${RED}; color:#fff; border-radius:99px; padding:0 6px; font-size:11px; line-height:16px; }

/* Top performers: kind toggle + period toggle share one row (wraps when narrow). */
.nd-perf-filters { display:flex; flex-wrap:wrap; gap:8px; align-items:center; }

.nd-ngo-head { display:flex; align-items:center; gap:8px; margin-bottom:10px; font-size:14px; }
.nd-ngo-head span { margin-left:auto; font-size:12px; color:#94a3b8; font-weight:600; }
.nd-stat-grid { display:grid; grid-template-columns:1fr 1fr; gap:8px; }
.nd-stat-grid div { padding:8px 10px; border-radius:8px; background:#F6FAF7; }
.nd-stat-grid small { display:block; font-size:11px; font-weight:600; color:#94a3b8; }
.nd-stat-grid b { font-size:18px; color:${INK}; }

.nd-att { display:flex; align-items:center; gap:20px; flex-wrap:wrap; justify-content:center; }
.nd-att-list { flex:1; min-width:170px; display:flex; flex-direction:column; gap:6px; }
.nd-donut-center { position:absolute; inset:0; display:flex; flex-direction:column; align-items:center; justify-content:center; }
.nd-att-pill, .nd-ngo-row { display:flex; align-items:center; gap:10px; width:100%; padding:9px 12px; border-radius:12px; border:1px solid; background:transparent; cursor:pointer; font:inherit; font-size:13px; font-weight:600; color:${INK}; text-align:left; }
.nd-att-pill i, .nd-ngo-row i { width:9px; height:9px; border-radius:50%; flex-shrink:0; }
.nd-att-pill b { margin-left:auto; }
.nd-ngo-row { border-color:transparent; padding:5px 8px; }
.nd-ngo-row span { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.nd-ngo-row:hover, .nd-att-pill:hover { background:${MINT_LIGHT}; }
.nd-warn { display:flex; align-items:center; gap:10px; margin-top:14px; padding:8px 12px; border-radius:12px; background:rgba(247,178,173,.2); border:1px solid #F2C0BA; font-size:13px; color:${INK}; flex-wrap:wrap; }
.nd-warn .material-symbols-outlined { color:${RED}; font-size:18px; }
.nd-warn button { margin-left:auto; border:none; background:${RED}; color:#fff; border-radius:10px; padding:6px 14px; font:inherit; font-size:12px; font-weight:700; cursor:pointer; }

.nd-track { height:6px; background:#F1F5F2; border-radius:99px; overflow:hidden; }
.nd-track div { height:100%; border-radius:99px; transition:width .6s ease; }
.nd-pipeline { display:flex; gap:8px; padding:6px 0; }
.nd-pipe-stage { flex:1; min-width:0; text-align:center; }
.nd-mini { display:flex; flex-direction:column; gap:2px; padding:12px 14px; border:1px solid #DCEEE2; border-radius:12px; background:#fff; cursor:pointer; font-family:inherit; text-align:left; }
.nd-mini:hover { background:${MINT_LIGHT}; }
.nd-mini small { font-size:12px; font-weight:600; color:#94a3b8; }
.nd-mini b { font-size:24px; color:${INK}; }
.nd-mini span { font-size:12px; color:${MUTED}; font-weight:600; }

.nd-receipt { background:#F9FAFB; border:1px solid #E5E7EB; border-radius:12px; padding:14px; text-align:center; display:flex; flex-direction:column; gap:10px; }
.nd-receipt-name { font-size:13px; font-weight:700; color:#111827; }
.nd-receipt b { display:block; font-size:20px; color:${INK}; }
.nd-receipt small { font-size:11px; color:#6b7280; font-weight:600; }

.nd-line { width:100%; height:150px; }
.nd-line-labels { display:flex; }
.nd-line-labels span { flex:1; text-align:center; font-size:11px; color:#94a3b8; white-space:nowrap; }
.nd-line-foot { display:flex; justify-content:space-between; margin-top:10px; padding-top:8px; border-top:1px solid #DEE9E1; font-size:12px; font-weight:600; color:${MUTED}; }

.nd-sub-title { font-size:12px; font-weight:700; color:${MINT_DARK}; margin-bottom:8px; }
.nd-rank { display:flex; align-items:center; gap:8px; margin-bottom:8px; }
.nd-rank-no { width:20px; height:20px; border-radius:50%; font-size:11px; font-weight:800; display:flex; align-items:center; justify-content:center; flex-shrink:0; }
.nd-rank-top { display:flex; justify-content:space-between; gap:8px; font-size:12px; margin-bottom:4px; }
.nd-rank-name { font-weight:700; color:${INK}; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }

.nd-scroll { overflow-y:auto; display:flex; flex-direction:column; gap:10px; padding-right:4px; scrollbar-width:thin; }
.nd-act { display:flex; gap:10px; align-items:flex-start; }
.nd-act-icon { width:28px; height:28px; border-radius:8px; flex-shrink:0; display:flex; align-items:center; justify-content:center; }
.nd-act-icon .material-symbols-outlined { font-size:16px; }
.nd-act-msg { display:block; font-size:13px; font-weight:600; color:${INK}; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.nd-act-meta { display:flex; justify-content:space-between; font-size:11px; color:#94a3b8; }
.nd-salary { display:flex; align-items:center; gap:12px; flex-wrap:wrap; }
.nd-salary .material-symbols-outlined { color:${MINT_DEEP}; }
.nd-salary small { display:block; font-size:12px; font-weight:600; color:#94a3b8; }
.nd-salary b { font-size:22px; color:${MINT_DEEP}; }
.nd-salary .nd-sec-note { margin-left:auto; }

.nd-table-wrap { overflow:auto; max-height:55vh; }
.nd-table { width:100%; border-collapse:collapse; font-size:13px; }
.nd-table th { position:sticky; top:0; background:#fff; text-align:left; padding:9px 10px; font-size:12px; font-weight:700; color:#94a3b8; border-bottom:1px solid #EAF3EC; white-space:nowrap; }
.nd-table td { padding:9px 10px; border-bottom:1px solid #F0F7F2; vertical-align:middle; }
.nd-table tbody tr:hover { background:${MINT_LIGHT}; }

.nd-modal-overlay { position:fixed; inset:0; z-index:1000; background:rgba(31,51,43,.45); backdrop-filter:blur(3px); display:flex; align-items:center; justify-content:center; padding:20px; }
.nd-modal { background:#fff; border-radius:20px; width:100%; max-width:480px; max-height:80vh; display:flex; flex-direction:column; overflow:hidden; box-shadow:0 24px 60px -12px rgba(31,51,43,.35); animation:ndPop .25s ease; }
.nd-modal-wide { max-width:800px; }
@keyframes ndPop { from { opacity:0; transform:scale(.96) translateY(8px); } }
@media (prefers-reduced-motion: reduce) { .nd-modal { animation:none; } }
.nd-modal-head { display:flex; align-items:center; gap:12px; padding:16px 20px; border-bottom:1px solid; }
.nd-modal-badge { font-size:13px; font-weight:800; padding:5px 11px; border-radius:10px; }
.nd-modal-title { margin:0; flex:1; font-size:15px; font-weight:700; color:${INK}; }
.nd-modal-close { border:none; background:${MINT_LIGHT}; border-radius:10px; width:32px; height:32px; display:flex; align-items:center; justify-content:center; cursor:pointer; color:${MUTED}; }
.nd-modal-body { overflow-y:auto; padding:14px 18px 18px; }
.nd-modal-foot { display:flex; justify-content:flex-end; gap:8px; padding:10px 18px; border-top:1px solid #EAF3EC; font-size:12px; color:#94a3b8; }
.nd-modal-row { display:flex; align-items:center; gap:12px; padding:10px 6px; border-bottom:1px solid #F0F7F2; }
.nd-avatar { width:34px; height:34px; border-radius:50%; flex-shrink:0; display:flex; align-items:center; justify-content:center; font-weight:800; font-size:14px; }
.nd-modal-name { display:block; font-size:14px; font-weight:600; color:${INK}; }
.nd-modal-dept { display:block; font-size:12px; color:#94a3b8; }
.nd-modal-time { margin-left:auto; font-size:12px; color:${MUTED}; font-weight:600; }
.nd-modal-search { display:flex; align-items:center; gap:8px; padding:8px 12px; margin-bottom:10px; border:1px solid #DCEEE2; border-radius:12px; background:#F6FAF7; }
.nd-modal-search:focus-within { border-color:${MINT}; background:#fff; }
.nd-modal-search-icon { font-size:18px; color:#94a3b8; }
.nd-modal-search-input { flex:1; border:none; background:transparent; font:inherit; font-size:13px; color:${INK}; outline:none; }
.nd-modal-search-clear { border:none; background:transparent; cursor:pointer; color:#94a3b8; display:flex; }

.nd-stack-bar { height:8px; border-radius:4px; background:#e5e7eb; display:flex; overflow:hidden; margin-bottom:8px; }
.nd-chips { display:flex; flex-wrap:wrap; gap:6px; margin-bottom:12px; }
.nd-chips > span { font-size:12px; font-weight:600; padding:2px 10px; border-radius:10px; }
.nd-chip-btn { padding:3px 10px; border-radius:20px; border:1px solid; cursor:pointer; font:inherit; font-size:12px; font-weight:500; }
.nd-pill { font-size:12px; font-weight:600; padding:2px 8px; border-radius:10px; }
.nd-pager { display:flex; justify-content:center; align-items:center; gap:8px; margin-top:8px; font-size:12px; color:${MUTED}; }
.nd-pager button { border:1px solid #DCEEE2; background:#fff; border-radius:6px; padding:3px 10px; cursor:pointer; font:inherit; font-size:12px; }

.ps-grid { display:grid; grid-template-columns:repeat(auto-fit, minmax(150px, 1fr)); gap:12px; }
.ps-card { background:#F6FAF7; border-radius:14px; padding:14px 16px; display:flex; flex-direction:column; gap:2px; border:1px solid #DCEEE2; border-top:3px solid ${MINT}; }
.ps-label { font-size:12px; font-weight:700; color:#94a3b8; }
.ps-value { font-size:24px; font-weight:800; color:${INK}; line-height:1.2; }
.ps-sub { font-size:12px; color:${MUTED}; font-weight:600; }
@media (max-width: 640px) { .nd-pipeline { flex-wrap:wrap; } .nd-pipe-stage { flex:1 1 40%; } .nd-card { padding:16px; } }
`

const SKEL_CSS = `
.sa-sk { display:block; background:#e2e8f0; border-radius:6px; animation:saSkPulse 1.45s ease-in-out infinite; }
@keyframes saSkPulse { 0%, 100% { opacity:1; } 50% { opacity:.42; } }
.sa-skel-row { display:flex; align-items:center; gap:10px; }
.sa-skel-between { display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap; }
.sa-skel-periods { display:flex; align-items:center; gap:6px; padding:4px; border-radius:12px; background:#f1f5f9; }
.sa-skel-tile-grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:8px; }
.sa-skel-tile-grid.is-three { grid-template-columns:repeat(3,minmax(0,1fr)); gap:12px; }
.sa-skel-tile-grid.is-four { grid-template-columns:repeat(4,minmax(0,1fr)); gap:10px; }
.sa-skel-tile { padding:12px 14px; border:1px solid #e2e8f0; border-radius:12px; background:#f8fafc; min-width:0; }
.sa-skel-tile.is-center { display:flex; flex-direction:column; align-items:center; }
.sa-skel-donut-wrap { display:flex; align-items:center; gap:20px; flex-wrap:wrap; justify-content:center; }
.sa-skel-donut { width:130px; height:130px; border-radius:50%; flex-shrink:0; }
.sa-skel-list { flex:1; min-width:170px; display:flex; flex-direction:column; gap:8px; width:100%; }
.sa-skel-pill-row { display:flex; align-items:center; gap:10px; }
.sa-skel-chart { height:150px; display:flex; align-items:flex-end; gap:6px; padding:6px 2px 0; }
@media (max-width: 720px) {
  .sa-skel-tile-grid.is-four { grid-template-columns:repeat(2,minmax(0,1fr)); }
  .sa-skel-tile-grid.is-three { grid-template-columns:1fr; }
}
@media (prefers-reduced-motion: reduce) { .sa-sk { animation:none; } }
`

const FRO_CSS = `
.fp-wrap { background:#fff; border:1px solid #DFEDE4; border-radius:16px; padding:18px 20px; margin-bottom:20px; box-shadow:0 1px 2px rgba(30,77,59,.04), 0 8px 24px -12px rgba(30,77,59,.08); }
.fp-head { display:flex; align-items:center; gap:8px; margin-bottom:14px; }
.fp-head h3 { margin:0; font-size:14px; font-weight:700; color:${MINT_DARK}; }
.fp-live { margin-left:auto; display:inline-flex; align-items:center; gap:5px; font-size:12px; font-weight:600; color:${MINT_DEEP}; }
.fp-live i { width:7px; height:7px; border-radius:50%; background:${MINT_DEEP}; animation:fpPulse 2s ease-in-out infinite; }
@keyframes fpPulse { 50% { opacity:.4; } }
@media (prefers-reduced-motion: reduce) { .fp-live i { animation:none; } }

.fp-summary { display:grid; grid-template-columns:repeat(auto-fit, minmax(150px, 1fr)); gap:10px; margin-bottom:16px; }
.fp-summary > div { background:#F6FAF7; border-radius:12px; padding:10px 14px; display:flex; flex-direction:column; }
.fp-summary small { font-size:12px; font-weight:600; color:#94a3b8; }
.fp-summary b { font-size:22px; font-weight:800; color:${INK}; line-height:1.2; }
.fp-summary span { font-size:12px; color:${MUTED}; }

.fp-tools { display:flex; gap:10px; flex-wrap:wrap; align-items:center; margin-bottom:12px; }
.fp-search { flex:1; min-width:160px; display:flex; align-items:center; gap:6px; padding:6px 10px; border:1px solid #DCEEE2; border-radius:10px; background:#F6FAF7; }
.fp-search:focus-within { border-color:${MINT}; background:#fff; }
.fp-search .material-symbols-outlined { font-size:18px; color:#94a3b8; }
.fp-search input { flex:1; border:none; background:transparent; outline:none; font:inherit; font-size:13px; color:${INK}; }
.fp-tools select { padding:7px 10px; border:1px solid #DCEEE2; border-radius:10px; background:#fff; font:inherit; font-size:13px; color:${INK}; }
.fp-seg { display:inline-flex; gap:3px; background:#F1F5F2; border-radius:10px; padding:3px; }
.fp-seg button { border:none; background:transparent; border-radius:8px; padding:5px 12px; font:inherit; font-size:12px; font-weight:700; color:#94a3b8; cursor:pointer; }
.fp-seg button.on { background:#fff; color:${MINT_DARK}; box-shadow:0 1px 4px rgba(0,0,0,.08); }
.fp-wrap button:focus-visible, .fp-wrap select:focus-visible { outline:2px solid ${MINT_DARK}; outline-offset:2px; }

.fp-list { list-style:none; margin:0; padding:0; display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:8px 12px; align-items:start; }
.fp-col { list-style:none; margin:0; padding:0; display:flex; flex-direction:column; gap:8px; }
.fp-row { display:grid; grid-template-columns:28px minmax(0, 1fr) auto; align-items:center; gap:6px 10px; padding:10px 12px; border:1px solid #EAF3ED; border-radius:12px; }
.fp-row:hover { background:${MINT_LIGHT}; }
.fp-rank { grid-column:1; grid-row:1 / 3; width:26px; height:26px; border-radius:50%; background:#F1F5F2; color:${MUTED}; font-size:12px; font-weight:800; display:flex; align-items:center; justify-content:center; }
.fp-rank-1 { background:linear-gradient(135deg,#FFE07A,#E0A800); color:#5A4300; box-shadow:0 0 0 2px #FFF3C4, 0 2px 6px rgba(224,168,0,.35); }
.fp-rank-2 { background:linear-gradient(135deg,#EDF1F5,#AEB8C2); color:#374151; box-shadow:0 0 0 2px #F3F6F9, 0 2px 6px rgba(120,132,145,.3); }
.fp-rank-3 { background:linear-gradient(135deg,#F3C79C,#C97B45); color:#4A2A10; box-shadow:0 0 0 2px #FBE6D2, 0 2px 6px rgba(201,123,69,.3); }
.fp-who { grid-column:2; grid-row:1; min-width:0; display:flex; flex-direction:column; gap:3px; }
.fp-name { font-size:14px; font-weight:700; color:${INK}; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.fp-meta { display:flex; align-items:center; gap:6px; font-size:12px; color:${MUTED}; flex-wrap:wrap; }
.fp-meta i { width:8px; height:8px; border-radius:50%; }
.fp-meta em { font-style:normal; font-weight:700; padding:1px 8px; border-radius:99px; font-size:11px; }
.fp-track { height:8px; background:#F1F5F2; border-radius:99px; overflow:hidden; }
.fp-track div { height:100%; background:${MINT}; border-radius:99px; transition:width .6s ease; }
.fp-row.top .fp-track div { background:${MINT_DEEP}; }
.fp-bar { grid-column:2 / 4; grid-row:2; }
.fp-nums { grid-column:3; grid-row:1; text-align:right; display:flex; flex-direction:column; }
.fp-nums b { font-size:15px; font-weight:800; color:${INK}; font-variant-numeric:tabular-nums; }
.fp-nums span { font-size:12px; color:#94a3b8; }
.fp-empty { color:#94a3b8; font-size:13px; margin:8px 0 0; }
.fp-more { width:100%; margin-top:10px; padding:9px 0; border:1.5px dashed ${MINT_DEEP}; background:${MINT_LIGHT}; color:${MINT_DEEP}; border-radius:12px; font:inherit; font-size:13px; font-weight:700; cursor:pointer; }

@media (max-width: 640px) {
  .fp-wrap { padding:16px; }
  .fp-list { grid-template-columns:1fr; }
}
`
