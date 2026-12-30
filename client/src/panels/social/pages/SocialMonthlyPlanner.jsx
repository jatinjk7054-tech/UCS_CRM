import { useEffect, useMemo, useRef, useState } from 'react'
import {
  BENEFICIARY_CATEGORIES,
  fetchWorkspaceNgos,
  fetchActivities,
  fetchCalendarEvents,
  fetchImportantDays,
  getFestivalSuggestions,
  setFestivalSuggestionSelected,
  getPlannerManualRows,
  savePlannerManualRow,
  setFestivalSuggestionsBeneficiary,
  setFestivalSuggestionsLocation,
  suggestFestivalPrograms,
  getPlannerEventLinks,
  deletePlannerManualRow,
  deletePlannerEventLink,
  deleteEvent,
} from '../../event-head/store'
import {
  fetchTaskAssignees,
  fetchTaskMonthAssignments,
  fetchTaskAssignments,
  createTaskAssignment,
  deleteTaskAssignment,
  updateTaskAssignment,
} from '../../../api/taskAssignments'
import './socialMonthlyPlanner.css'

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const pad2 = (n) => String(n).padStart(2, '0')
const monthFromUrl = () => {
  try {
    const qs = new URLSearchParams(window.location.search)
    const raw = String(qs.get('month') || qs.get('date') || '')
    const year = Number(raw.slice(0, 4))
    const month = Number(raw.slice(5, 7))
    if (Number.isInteger(year) && year >= 1990 && year <= 2100 && Number.isInteger(month) && month >= 1 && month <= 12) {
      return { y: year, m: month - 1 }
    }
  } catch { /* no URL access */ }
  const n = new Date()
  return { y: n.getFullYear(), m: n.getMonth() }
}
const ngoFromUrl = () => {
  try {
    const qs = new URLSearchParams(window.location.search)
    return String(qs.get('ngo') || qs.get('ngo_id') || '')
  } catch { return '' }
}
const parseYmd = (s) => {
  const [y, m, d] = String(s || '').split('-').map(Number)
  return new Date(y, (m || 1) - 1, d || 1)
}
const shortDay = (dateStr) => {
  const d = parseYmd(dateStr)
  if (Number.isNaN(d.getTime())) return ''
  return `${MONTHS[d.getMonth()].slice(0, 3)} ${d.getDate()}`
}
const weekdayName = (dateStr) => {
  const d = parseYmd(dateStr)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-US', { weekday: 'long' })
}
const longDay = (dateStr) => {
  const d = parseYmd(dateStr)
  return Number.isNaN(d.getTime()) ? '' : `${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`
}
const mapKey = (date, festival) => `${String(date || '').slice(0, 10)}::${String(festival || '').trim()}`
const NGO_TAG_RE = /\[ngo:([^\]]+)\]/i
const taskNgoTag = (task) => {
  const m = NGO_TAG_RE.exec(String(task?.description || ''))
  return m ? m[1].trim() : ''
}
const cleanTaskDescription = (description) => String(description || '').replace(/\[ngo:[^\]]+\]\s*/gi, '').trim()
const buildTaskMap = (assignments, scopeNgoId, fallbackNgoId = '') => {
  const tm = {}
  for (const a of (assignments || [])) {
    // Tasks are stored in the shared social pool; the planner scopes each one
    // to its NGO via an [ngo:<id>] tag in the description. Legacy untagged
    // rows belong to the default (BSCT) planner scope.
    const owner = taskNgoTag(a) || fallbackNgoId || ''
    if (scopeNgoId && String(owner) !== String(scopeNgoId)) continue
    tm[`${a.task_date}::${a.title}::${a.content_type || ''}`] = a
  }
  return tm
}
const initialsOf = (name) => String(name || '').trim().split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join('').toUpperCase() || '?'
const firstNameCap = (name) => {
  const first = String(name || '').trim().split(/\s+/)[0] || ''
  return first ? first.charAt(0).toUpperCase() + first.slice(1) : ''
}

const NGO_MONTHLY_TARGET = { bsct: 25, mann: 15, aflf: 20 }
const DEFAULT_MONTHLY_TARGET = 15
const ngoCodeKey = (n) => String(n?.code || '').trim().toLowerCase()
const ngoShortLabel = (n) => String(n?.code || '').trim() || String(n?.name || '').trim() || 'NGO'
const monthlyTargetFor = (n) => NGO_MONTHLY_TARGET[ngoCodeKey(n)] ?? DEFAULT_MONTHLY_TARGET
const defaultNgoId = (list) => {
  const pick = (list || []).find((n) => ngoCodeKey(n) === 'bsct') || (list || []).find((n) => /being\s*sevak/i.test(String(n?.name || '')))
  return String(pick?.id ?? (list || [])[0]?.id ?? '')
}

const CONTENT_TYPES = [
  { value: 'Banner', short: 'Banner' },
  { value: 'YouTube Video', short: 'YouTube' },
  { value: 'Instagram Reels', short: 'Reels' },
  { value: 'Instagram Photos', short: 'Photos' },
  { value: 'Captions & Heading', short: 'Captions' },
]
const CATEGORY_STORAGE_KEY = 'social-mp-team-categories'
const loadContentTypes = () => {
  try {
    if (typeof localStorage === 'undefined') return CONTENT_TYPES
    const raw = localStorage.getItem(CATEGORY_STORAGE_KEY)
    if (!raw) return CONTENT_TYPES
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return CONTENT_TYPES
    return parsed
      .filter((c) => c && String(c.value || '').trim())
      .map((c) => ({ value: String(c.value).trim(), short: String(c.short || c.value).trim() }))
  } catch {
    return CONTENT_TYPES
  }
}

const LOCATIONS = ['Mumbai Central', 'Andheri Hub', 'Borivali', 'Thane', 'Navi Mumbai', 'Panvel']
const LOCATION_STORAGE_KEY = 'social-mp-team-locations'
const loadLocations = () => {
  try {
    if (typeof localStorage === 'undefined') return LOCATIONS
    const raw = localStorage.getItem(LOCATION_STORAGE_KEY)
    if (!raw) return LOCATIONS
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return LOCATIONS
    const seen = new Set()
    const list = []
    for (const item of parsed) {
      const value = String(item || '').trim()
      if (!value || seen.has(value.toLowerCase())) continue
      seen.add(value.toLowerCase())
      list.push(value)
    }
    return list
  } catch {
    return LOCATIONS
  }
}

function Modal({ title, subtitle, onClose, children, width = 640, footer = null }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose?.() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="mp-modal-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose?.() }}>
      <div className="mp-modal" style={{ maxWidth: width }}>
        <div className="mp-modal-head">
          <div>
            <h3>{title}</h3>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <button type="button" className="mp-modal-close" onClick={onClose} aria-label="Close">✕</button>
        </div>
        <div className="mp-modal-body">{children}</div>
        {footer && <div className="mp-modal-foot">{footer}</div>}
      </div>
    </div>
  )
}

function AutoGrowTextarea({ value, ...props }) {
  const ref = useRef(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return undefined
    const resize = () => {
      el.style.height = 'auto'
      el.style.height = `${el.scrollHeight}px`
    }
    resize()
    window.addEventListener('resize', resize)
    return () => window.removeEventListener('resize', resize)
  }, [value])
  return (
    <textarea
      {...props}
      ref={ref}
      rows={1}
      value={value}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.preventDefault()
        props.onKeyDown?.(e)
      }}
    />
  )
}

function AssignTaskModal({ monthStr, monthLabel, team, onClose, notify }) {
  const todayStr = new Date().toISOString().slice(0, 10)
  const [date, setDate] = useState(() => (todayStr.slice(0, 7) === monthStr ? todayStr : `${monthStr}-01`))
  const [form, setForm] = useState({ assignee_id: '', title: '', description: '' })
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)

  const loadRows = (d) => {
    setLoading(true)
    fetchTaskAssignments(d)
      .then((r) => setRows(Array.isArray(r?.created_by_me) ? r.created_by_me : []))
      .catch(() => setRows([]))
      .finally(() => setLoading(false))
  }
  useEffect(() => { loadRows(date) }, [date])

  const save = async () => {
    if (busy) return
    const member = team.find((a) => String(a.id) === form.assignee_id)
    if (!member) return notify('Choose a team member.')
    if (!form.title.trim()) return notify('Enter a task title.')
    setBusy(true)
    try {
      await createTaskAssignment({
        assignee_id: String(member.id),
        assignee_name: member.name,
        task_date: date,
        title: form.title.trim(),
        description: form.description.trim(),
      })
      setForm({ assignee_id: '', title: '', description: '' })
      loadRows(date)
      notify('Task assigned.')
      window.dispatchEvent(new CustomEvent('social-planner-task-changed'))
    } catch (e) {
      notify(e?.message || 'Could not assign the task.')
    } finally {
      setBusy(false)
    }
  }

  const remove = async (id) => {
    try {
      await deleteTaskAssignment(id)
      setRows((list) => list.filter((r) => String(r.id) !== String(id)))
      window.dispatchEvent(new CustomEvent('social-planner-task-changed'))
    } catch (e) {
      notify(e?.message || 'Could not remove the task.')
    }
  }

  const days = useMemo(() => {
    const [y, m] = monthStr.split('-').map(Number)
    const total = new Date(y, m, 0).getDate()
    return Array.from({ length: total }, (_, i) => `${monthStr}-${pad2(i + 1)}`)
  }, [monthStr])

  return (
    <Modal title="Assign Task" subtitle={`Social team · ${monthLabel}`} onClose={onClose} width={620}>
      <div className="mp-form-grid">
        <label className="mp-field mp-span-2">
          <span className="mp-label">Team member</span>
          <select className="mp-select mp-rounded" value={form.assignee_id} onChange={(e) => setForm({ ...form, assignee_id: e.target.value })}>
            <option value="">Select a member…</option>
            {team.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </label>
        <label className="mp-field">
          <span className="mp-label">Date</span>
          <select className="mp-select mp-rounded" value={date} onChange={(e) => setDate(e.target.value)}>
            {days.map((d) => <option key={d} value={d}>{shortDay(d)}</option>)}
          </select>
        </label>
        <label className="mp-field">
          <span className="mp-label">Task title</span>
          <input className="mp-input mp-rounded" value={form.title} placeholder="What should they do?" onChange={(e) => setForm({ ...form, title: e.target.value })} />
        </label>
        <label className="mp-field mp-span-2">
          <span className="mp-label">Details (optional)</span>
          <textarea className="mp-input mp-textarea" rows={3} value={form.description} placeholder="Brief, deliverables, links…" onChange={(e) => setForm({ ...form, description: e.target.value })} />
        </label>
      </div>
      <div className="mp-assign-list">
        <div className="mp-label">Assigned · {shortDay(date)}</div>
        {loading && <div className="mp-note">Loading…</div>}
        {!loading && rows.length === 0 && <div className="mp-note">Nothing assigned for this date yet.</div>}
        {!loading && rows.map((t) => (
          <div key={t.id} className="mp-assign-row">
            <div>
              <div className="mp-assign-title">{t.title}</div>
              <div className="mp-note">{t.assignee_name}{cleanTaskDescription(t.description) ? ` · ${cleanTaskDescription(t.description)}` : ''}</div>
            </div>
            <button type="button" className="mp-remove-link" onClick={() => remove(t.id)}>Remove</button>
          </div>
        ))}
      </div>
      <div className="mp-form-actions">
        <button type="button" className="mp-btn mp-btn-secondary" onClick={onClose}>Close</button>
        <button type="button" className="mp-btn mp-btn-primary" onClick={save} disabled={busy}>{busy ? 'Assigning…' : 'Assign Task'}</button>
      </div>
    </Modal>
  )
}

export default function SocialMonthlyPlanner({ canAssign = false }) {
  const now = useMemo(() => new Date(), [])
  const [ngos, setNgos] = useState([])
  const [ngoId, setNgoId] = useState(ngoFromUrl)
  const [cursor, setCursor] = useState(monthFromUrl)

  const [activities, setActivities] = useState([])
  const [monthEvents, setMonthEvents] = useState([])
  const [observances, setObservances] = useState([])
  const [suggestions, setSuggestions] = useState([])
  const [manualMap, setManualMap] = useState({})
  const manualRef = useRef({})
  const [plannerLinks, setPlannerLinks] = useState({})
  const [tasks, setTasks] = useState({})
  const [team, setTeam] = useState([])
  const [doneMap, setDoneMap] = useState({})
  const [hiddenMap, setHiddenMap] = useState({})
  const [deliverableDoneMap, setDeliverableDoneMap] = useState({})
  const [doneModalRowKey, setDoneModalRowKey] = useState(null)
  const [detailRowKey, setDetailRowKey] = useState(null)
  const [activeCardKey, setActiveCardKey] = useState(null)
  const [contentTypes, setContentTypes] = useState(() => loadContentTypes())
  const [categoriesOpen, setCategoriesOpen] = useState(false)
  const [newCategory, setNewCategory] = useState('')
  const [locations, setLocations] = useState(() => loadLocations())
  const [locationsOpen, setLocationsOpen] = useState(false)
  const [newLocation, setNewLocation] = useState('')

  const [loading, setLoading] = useState(false)
  const [toast, setToast] = useState('')
  const [search, setSearch] = useState('')
  const [dateFilter, setDateFilter] = useState('all')
  const [busyKey, setBusyKey] = useState('')
  const [exporting, setExporting] = useState('')
  const [downloadMenuOpen, setDownloadMenuOpen] = useState(false)
  const downloadRef = useRef(null)
  const saveTimersRef = useRef({})

  const [suggestKey, setSuggestKey] = useState(null)
  const [teamMenu, setTeamMenu] = useState(null)
  const [generating, setGenerating] = useState(false)
  const [assignOpen, setAssignOpen] = useState(false)
  const [addOpen, setAddOpen] = useState(false)
  const [addForm, setAddForm] = useState({ date: '', name: '', beneficiary: '', location: '' })

  const monthStr = `${cursor.y}-${pad2(cursor.m + 1)}`
  const monthLabel = `${MONTHS[cursor.m]} ${cursor.y}`
  const gotoMonth = (y, m) => {
    const d = new Date(Number(y), Number(m), 1)
    if (Number.isNaN(d.getTime())) return
    setCursor({ y: d.getFullYear(), m: d.getMonth() })
  }
  const navMonth = (delta) => {
    const d = new Date(cursor.y, cursor.m + delta, 1)
    gotoMonth(d.getFullYear(), d.getMonth())
  }
  const goToday = () => {
    const d = new Date()
    gotoMonth(d.getFullYear(), d.getMonth())
  }
  const yearOptions = useMemo(() => {
    const years = new Set()
    for (let y = cursor.y - 3; y <= cursor.y + 3; y++) years.add(y)
    years.add(now.getFullYear())
    return [...years].sort((a, b) => a - b)
  }, [cursor.y, now])

  /* Keep the visible month + NGO in the URL so refreshing or opening from
     Suggest Programmes lands on the same month automatically. */
  useEffect(() => {
    try {
      const qs = new URLSearchParams(window.location.search)
      qs.set('month', monthStr)
      if (ngoId) qs.set('ngo', String(ngoId))
      else qs.delete('ngo')
      const next = `${window.location.pathname}?${qs.toString()}${window.location.hash || ''}`
      window.history.replaceState(window.history.state, '', next)
    } catch { /* ignore */ }
  }, [monthStr, ngoId])
  const doneStorageKey = ngoId ? `social-mp-done:${ngoId}:${monthStr}` : ''
  const hiddenStorageKey = ngoId ? `social-mp-hidden:${ngoId}:${monthStr}` : ''
  const deliverableStorageKey = ngoId ? `social-mp-deliverables:${ngoId}:${monthStr}` : ''

  useEffect(() => {
    if (!doneStorageKey) { setDoneMap({}); return }
    try {
      const raw = localStorage.getItem(doneStorageKey)
      const parsed = raw ? JSON.parse(raw) : {}
      setDoneMap(parsed && typeof parsed === 'object' ? parsed : {})
    } catch {
      setDoneMap({})
    }
  }, [doneStorageKey])

  useEffect(() => {
    if (!hiddenStorageKey) { setHiddenMap({}); return }
    try {
      const raw = localStorage.getItem(hiddenStorageKey)
      const parsed = raw ? JSON.parse(raw) : {}
      setHiddenMap(parsed && typeof parsed === 'object' ? parsed : {})
    } catch {
      setHiddenMap({})
    }
  }, [hiddenStorageKey])

  useEffect(() => {
    if (!deliverableStorageKey) { setDeliverableDoneMap({}); return }
    try {
      const raw = localStorage.getItem(deliverableStorageKey)
      const parsed = raw ? JSON.parse(raw) : {}
      setDeliverableDoneMap(parsed && typeof parsed === 'object' ? parsed : {})
    } catch {
      setDeliverableDoneMap({})
    }
  }, [deliverableStorageKey])

  const notify = (msg) => {
    setToast(msg)
    window.setTimeout(() => setToast(''), 3000)
  }

  // Close the Download menu when clicking outside it.
  useEffect(() => {
    const onDown = (e) => {
      if (downloadRef.current && !downloadRef.current.contains(e.target)) setDownloadMenuOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [])

  // Close the team assign/done menu when clicking outside it.
  useEffect(() => {
    if (!teamMenu) return undefined
    const onDown = (e) => {
      if (e.target.closest?.('.mp-team-menu') || e.target.closest?.('[data-team-trigger]')) return
      setTeamMenu(null)
    }
    const onKey = (e) => { if (e.key === 'Escape') setTeamMenu(null) }
    document.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [teamMenu])

  /* ── Workspace NGOs + Social team roster ── */
  useEffect(() => {
    fetchWorkspaceNgos()
      .then((list) => {
        const arr = Array.isArray(list) ? list : []
        setNgos(arr)
        setNgoId((cur) => {
          if (!cur) return defaultNgoId(arr)
          const hit = arr.find((n) => String(n.id) === String(cur) || ngoCodeKey(n) === String(cur).trim().toLowerCase())
          return hit ? String(hit.id) : defaultNgoId(arr)
        })
      })
      .catch(() => setNgos([]))
    fetchTaskAssignees()
      .then((r) => setTeam(Array.isArray(r?.employees) ? r.employees : []))
      .catch(() => setTeam([]))
  }, [])

  /* ── Load everything for the selected NGO + month ── */
  useEffect(() => {
    if (!ngoId) return undefined
    let alive = true
    setLoading(true)
    const start = `${cursor.y}-${pad2(cursor.m + 1)}-01`
    const next = new Date(cursor.y, cursor.m + 1, 1)
    const end = `${next.getFullYear()}-${pad2(next.getMonth() + 1)}-01`
    Promise.all([
      fetchActivities({ ngo_id: ngoId }).catch(() => []),
      fetchCalendarEvents({ start, end, ngoId }).catch(() => []),
      fetchImportantDays({ year: cursor.y, month: cursor.m + 1, scope: 'all' }).catch(() => ({ observances: [] })),
      getFestivalSuggestions({ month: cursor.m + 1, year: cursor.y, ngo_id: ngoId }).catch(() => []),
      getPlannerManualRows({ month: cursor.m + 1, year: cursor.y, ngo_id: ngoId }).catch(() => []),
      getPlannerEventLinks({ start, end, ngo_id: ngoId }).catch(() => []),
      fetchTaskMonthAssignments(monthStr).catch(() => ({ assignments: [] })),
    ]).then(([acts, evs, imp, sugg, mans, links, taskRes]) => {
      if (!alive) return
      setActivities(Array.isArray(acts) ? acts : [])
      setMonthEvents(Array.isArray(evs) ? evs : [])
      setObservances(Array.isArray(imp?.observances) ? imp.observances : (Array.isArray(imp?.days) ? imp.days : []))
      setSuggestions(Array.isArray(sugg) ? sugg : [])
      const mm = {}
      for (const r of (Array.isArray(mans) ? mans : [])) {
        if (!r) continue
        mm[mapKey(r.observance_date, r.festival)] = r
      }
      manualRef.current = mm
      setManualMap(mm)
      const lm = {}
      for (const l of (Array.isArray(links) ? links : [])) {
        if (l) lm[mapKey(l.observance_date, l.festival)] = l
      }
      setPlannerLinks(lm)
      setTasks(buildTaskMap(taskRes?.assignments, ngoId, defaultNgoId(ngos)))
    }).finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [ngoId, cursor.y, cursor.m, monthStr])

  /* Refresh deliverables strip when a task is assigned from the modal */
  useEffect(() => {
    const refresh = () => {
      fetchTaskMonthAssignments(monthStr)
        .then((r) => setTasks(buildTaskMap(r?.assignments, ngoId, defaultNgoId(ngos))))
        .catch(() => {})
    }
    window.addEventListener('social-planner-task-changed', refresh)
    return () => window.removeEventListener('social-planner-task-changed', refresh)
  }, [monthStr, ngoId, ngos])

  useEffect(() => { setSearch(''); setDateFilter('all'); setSuggestKey(null); setTeamMenu(null); setDetailRowKey(null) }, [ngoId, cursor.y, cursor.m])

  const ngo = useMemo(() => ngos.find((n) => String(n.id) === String(ngoId)) || null, [ngos, ngoId])
  const plannerTabNgos = useMemo(() => ngos.filter((n) => NGO_MONTHLY_TARGET[ngoCodeKey(n)] || String(n.id) === String(ngoId)), [ngos, ngoId])
  const ngoLabel = ngo ? ngoShortLabel(ngo) : 'NGO'

  /* ── Monthly target numbers ── */
  const target = monthlyTargetFor(ngo)
  const eventDoneCount = useMemo(() => (monthEvents || []).filter((ev) => {
    const p = ev.extendedProps || {}
    const id = String(p.ngoId ?? p.ngo_id ?? ev.ngo_id ?? '')
    return !ngoId || !id || id === String(ngoId)
  }).length, [monthEvents, ngoId])
  const totalActivities = Array.isArray(activities) ? activities.length : 0

  /* ── Index helpers ── */
  const suggestionsByKey = useMemo(() => {
    const map = new Map()
    for (const s of suggestions) {
      if (!s?.observance_date || !s?.festival) continue
      const k = mapKey(s.observance_date, s.festival)
      if (!map.has(k)) map.set(k, [])
      map.get(k).push(s)
    }
    return map
  }, [suggestions])

  /* ── Build activity cards (important days + AI/manual rows) ── */
  const rowModels = useMemo(() => {
    const monthPrefix = `${cursor.y}-${pad2(cursor.m + 1)}`
    const map = new Map()
    const ensure = (date, festival, opts = {}) => {
      const day = String(date || '').slice(0, 10)
      const name = String(festival || '').trim()
      if (!day || !name) return null
      const key = mapKey(day, name)
      if (!map.has(key)) map.set(key, { key, date: day, festival: name, isIndia: false, ...opts })
      else if (opts.isIndia) map.get(key).isIndia = true
      return map.get(key)
    }
    for (const o of observances) {
      if (!String(o?.date || '').startsWith(monthPrefix)) continue
      ensure(o.date, o.name, { isIndia: o.scope === 'india' || o.type === 'india' })
    }
    for (const s of suggestions) {
      ensure(s.observance_date, s.festival, {})
    }
    for (const [k, mr] of Object.entries(manualMap)) {
      if (!mr) continue
      ensure(mr.observance_date || k.slice(0, 10), mr.festival || k.slice(11), {})
    }
    // Every date in the month gets a row — dates with no festival / observance
    // still appear with their date so nothing is missing from the table.
    const list = [...map.values()]
    const datesCovered = new Set(list.map((r) => r.date))
    const daysInMonth = new Date(cursor.y, cursor.m + 1, 0).getDate()
    for (let d = 1; d <= daysInMonth; d++) {
      const day = `${monthPrefix}-${pad2(d)}`
      if (datesCovered.has(day)) continue
      const key = mapKey(day, '')
      map.set(key, { key, date: day, festival: '', isIndia: false, isPlaceholder: true })
    }
    return [...map.values()]
      .sort((a, b) => a.date.localeCompare(b.date) || a.festival.localeCompare(b.festival))
      .map((r) => {
        const suggs = suggestionsByKey.get(r.key) || []
        const mr = manualMap[r.key] || {}
        const selectedSugg = suggs.find((s) => Boolean(s.is_selected)) || null
        const manualOn = Boolean(mr.mode) || Boolean(String(mr.name || '').trim()) || Boolean(String(mr.body_text || '').trim())
        const mode = selectedSugg ? 'ai' : (manualOn ? 'manual' : 'none')
        const title = selectedSugg ? (selectedSugg.title || '') : (String(mr.name || '').trim() || String(mr.body_text || '').trim())
        const beneficiary = mr.beneficiary || suggs.map((s) => s.beneficiary).find(Boolean) || ''
        const location = mr.location || suggs.map((s) => s.location).find(Boolean) || ''
        const isSelected = selectedSugg ? true : (Boolean(mr.is_selected) || Boolean(title))
        const exported = Boolean(selectedSugg?.suggested_event_id || plannerLinks[r.key]?.event_id)
        const isCustom = r.festival.startsWith('+')
        const isBlank = !isCustom && !r.festival
        return {
          ...r,
          suggs,
          mr,
          selectedSugg,
          mode,
          title,
          beneficiary,
          location,
          selected: isSelected,
          exported,
          isCustom,
          isBlank,
          displayTitle: isCustom ? (String(mr.name || '').trim() || String(mr.body_text || '').trim() || 'Custom programme') : (r.festival || '—'),
          taskTitle: isCustom ? (String(mr.name || '').trim() || 'Programme') : (r.festival || 'Programme'),
          dateLabel: shortDay(r.date),
          done: Boolean(doneMap[r.key]),
        }
      })
      .filter((r) => (!r.isCustom || r.mode !== 'none' || r.selected) && !hiddenMap[r.key])
  }, [observances, suggestions, suggestionsByKey, manualMap, plannerLinks, doneMap, hiddenMap, cursor.y, cursor.m])

  const markedDoneCount = useMemo(() => rowModels.filter((r) => r.done).length, [rowModels])
  const done = Math.max(eventDoneCount, markedDoneCount)
  const remaining = Math.max(0, target - done)
  const pct = target > 0 ? Math.min(100, Math.round((done / target) * 100)) : 0

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase()
    return rowModels.filter((r) => {
      if (dateFilter !== 'all' && r.date !== dateFilter) return false
      if (!q) return true
      const hay = [r.displayTitle, r.festival, r.title, r.beneficiary, r.location, r.dateLabel, ngoLabel, ...r.suggs.map((s) => s.title)]
        .filter(Boolean).join(' ').toLowerCase()
      return hay.includes(q)
    })
  }, [rowModels, search, dateFilter, ngoLabel])

  /* ── Manual row persistence (auto-saved every edit) ── */
  useEffect(() => () => {
    Object.values(saveTimersRef.current).forEach((t) => clearTimeout(t))
  }, [])

  const scheduleManualSave = (row, patch) => {
    if (saveTimersRef.current[row.key]) clearTimeout(saveTimersRef.current[row.key])
    saveTimersRef.current[row.key] = setTimeout(() => {
      delete saveTimersRef.current[row.key]
      saveManual(row, patch)
    }, 550)
  }

  const updateManualLocal = (key, patch) => {
    const next = { ...(manualRef.current[key] || {}), ...patch }
    manualRef.current = { ...manualRef.current, [key]: next }
    setManualMap(manualRef.current)
  }

  const saveManual = async (row, patch = {}) => {
    const base = manualRef.current[row.key] || {}
    const merged = { ...base, ...patch }
    manualRef.current = { ...manualRef.current, [row.key]: merged }
    setManualMap(manualRef.current)
    try {
      const res = await savePlannerManualRow({
        month: cursor.m + 1,
        year: cursor.y,
        observance_date: row.date,
        festival: row.festival,
        ngo_id: ngoId || '',
        row_ngo_id: ngoId || '',
        name: merged.name || '',
        body_text: merged.body_text || '',
        is_selected: Boolean(merged.is_selected),
        mode: merged.mode || null,
        beneficiary: merged.beneficiary || null,
        location: merged.location || null,
      })
      if (res) {
        manualRef.current = { ...manualRef.current, [row.key]: { ...merged, ...res } }
        setManualMap(manualRef.current)
      }
      return res
    } catch (e) {
      notify(e?.message || 'Could not save this row.')
      return null
    }
  }

  /* ── Row interactions ── */
  const handleBeneficiary = async (row, value) => {
    updateManualLocal(row.key, { beneficiary: value })
    setSuggestions((prev) => prev.map((s) => (mapKey(s.observance_date, s.festival) === row.key ? { ...s, beneficiary: value || null } : s)))
    try {
      if (row.suggs.length) {
        await setFestivalSuggestionsBeneficiary({
          month: cursor.m + 1, year: cursor.y, ngo_id: ngoId,
          date: row.date, festival: row.festival, beneficiary: value,
        })
      }
      if (manualRef.current[row.key] || value) await saveManual(row, { beneficiary: value })
    } catch (e) {
      notify(e?.message || 'Could not save the beneficiary.')
    }
  }

  const handleLocation = async (row, value) => {
    updateManualLocal(row.key, { location: value })
    setSuggestions((prev) => prev.map((s) => (mapKey(s.observance_date, s.festival) === row.key ? { ...s, location: value || null } : s)))
    try {
      if (row.suggs.length) {
        await setFestivalSuggestionsLocation({
          month: cursor.m + 1, year: cursor.y, ngo_id: ngoId,
          date: row.date, festival: row.festival, location: value,
        })
      }
      if (manualRef.current[row.key] || value) await saveManual(row, { location: value })
    } catch (e) {
      notify(e?.message || 'Could not save the location.')
    }
  }

  const chooseSuggestion = async (row, s) => {
    if (busyKey) return
    setBusyKey(row.key)
    try {
      const others = (suggestionsByKey.get(row.key) || []).filter((x) => x.is_selected && Number(x.id) !== Number(s.id))
      await Promise.all([
        setFestivalSuggestionSelected(s.id, true),
        ...others.map((x) => setFestivalSuggestionSelected(x.id, false)),
      ])
      setSuggestions((prev) => prev.map((x) => (
        mapKey(x.observance_date, x.festival) === row.key
          ? { ...x, is_selected: Number(x.id) === Number(s.id) }
          : x
      )))
      if (manualRef.current[row.key]?.mode || manualRef.current[row.key]?.is_selected) {
        await saveManual(row, { mode: null, is_selected: false })
      }
      setSuggestKey(null)
      notify('Programme selected.')
    } catch (e) {
      notify(e?.message || 'Could not save the selection.')
    } finally {
      setBusyKey('')
    }
  }

  const generateSuggestions = async (row) => {
    if (!row.beneficiary) {
      notify('Pick a Beneficiary category for this row first.')
      return
    }
    setGenerating(true)
    try {
      const res = await suggestFestivalPrograms({
        month: monthStr,
        date: row.date,
        festival: row.festival,
        ngo_id: ngoId,
        beneficiary_group: row.beneficiary || null,
        location: row.location || null,
      })
      const added = Array.isArray(res?.suggestions) ? res.suggestions : []
      if (added.length) {
        const fresh = await getFestivalSuggestions({ month: cursor.m + 1, year: cursor.y, ngo_id: ngoId }).catch(() => [])
        setSuggestions(Array.isArray(fresh) ? fresh : [])
        notify(`${added.length} programme${added.length === 1 ? '' : 's'} suggested.`)
      } else if (res?.ai && res.ai.available === false) {
        notify(res.ai.reason || 'AI suggestions are not available right now.')
      } else {
        notify('No programmes could be generated for this row.')
      }
    } catch (e) {
      notify(e?.message || 'Could not generate suggestions.')
    } finally {
      setGenerating(false)
    }
  }

  /* ── Deliverables done (per category) → event done only when ALL are done ── */
  const syncEventDone = (row, allDone) => {
    setDoneMap((prev) => {
      const next = { ...prev }
      if (allDone) next[row.key] = true
      else delete next[row.key]
      if (doneStorageKey) {
        try { localStorage.setItem(doneStorageKey, JSON.stringify(next)) } catch { /* ignore quota */ }
      }
      return next
    })
  }

  const categoryIsDone = (row, ctValue, taskMap = tasks, localMap = deliverableDoneMap) => {
    const task = taskMap[`${row.date}::${row.taskTitle}::${ctValue}`]
    if (task) return String(task.status || '').toLowerCase() === 'done'
    return Boolean(localMap[row.key]?.[ctValue])
  }

  const allCategoriesDoneFor = (row, ctList = contentTypes, taskMap = tasks, localMap = deliverableDoneMap) => (
    ctList.length > 0 && ctList.every((ct) => categoryIsDone(row, ct.value, taskMap, localMap))
  )

  const openDoneModal = (row) => {
    // Re-evaluate the whole-event done state from the per-category work so a
    // stale tick can never leave an event "Done" while categories are pending.
    const allDone = allCategoriesDoneFor(row)
    syncEventDone(row, allDone)
    setDoneModalRowKey(row.key)
  }

  const toggleDeliverable = async (row, ct) => {
    const taskKey = `${row.date}::${row.taskTitle}::${ct.value}`
    const task = tasks[taskKey]
    const currentlyDone = categoryIsDone(row, ct.value)
    const nextDone = !currentlyDone

    if (task) {
      try {
        const res = await updateTaskAssignment(task.id, nextDone ? 'done' : 'pending')
        setTasks((prev) => ({
          ...prev,
          [taskKey]: { ...task, ...(res?.assignment || {}), status: nextDone ? 'done' : 'pending' },
        }))
        // Recompute with the just-updated task status.
        const nextTaskMap = { ...tasks, [taskKey]: { ...task, status: nextDone ? 'done' : 'pending' } }
        syncEventDone(row, allCategoriesDoneFor(row, contentTypes, nextTaskMap, deliverableDoneMap))
        if (nextDone && allCategoriesDoneFor(row, contentTypes, nextTaskMap, deliverableDoneMap)) {
          notify('All deliverables done — event marked as done.')
        }
      } catch (e) {
        notify(e?.message || 'Could not update the deliverable.')
      }
      return
    }

    const rowDone = { ...(deliverableDoneMap[row.key] || {}) }
    if (nextDone) rowDone[ct.value] = true
    else delete rowDone[ct.value]
    const nextLocalMap = { ...deliverableDoneMap, [row.key]: rowDone }
    setDeliverableDoneMap(nextLocalMap)
    if (deliverableStorageKey) {
      try { localStorage.setItem(deliverableStorageKey, JSON.stringify(nextLocalMap)) } catch { /* ignore */ }
    }
    const allDone = allCategoriesDoneFor(row, contentTypes, tasks, nextLocalMap)
    syncEventDone(row, allDone)
    if (allDone && nextDone) notify('All deliverables done — event marked as done.')
  }

  const deleteRow = async (row) => {
    if (busyKey) return false
    const label = row.title || (row.isBlank ? shortDay(row.date) : row.displayTitle)
    if (!window.confirm(`Delete “${label}”?`)) return false
    setBusyKey(row.key)
    try {
      // Remove the linked calendar event, if this row already produced one.
      const link = plannerLinks[row.key]
      if (link?.event_id) {
        await deleteEvent(link.event_id).catch(() => {})
        await deletePlannerEventLink({ observance_date: row.date, festival: row.festival, ngo_id: ngoId }).catch(() => {})
        setPlannerLinks((prev) => {
          if (!prev[row.key]) return prev
          const next = { ...prev }
          delete next[row.key]
          return next
        })
      }
      // Unselect every AI suggestion chosen for this row.
      const picked = (suggestionsByKey.get(row.key) || []).filter((s) => s.is_selected)
      if (picked.length) {
        await Promise.all(picked.map((s) => setFestivalSuggestionSelected(s.id, false).catch(() => null)))
        setSuggestions((prev) => prev.map((s) => (
          mapKey(s.observance_date, s.festival) === row.key ? { ...s, is_selected: false } : s
        )))
      }
      // Remove the saved manual row / typed programme for this card.
      if (manualRef.current[row.key] || row.mode === 'manual' || row.isCustom) {
        await deletePlannerManualRow({ observance_date: row.date, festival: row.festival, ngo_id: ngoId || '' }).catch(() => null)
        const nextManual = { ...manualRef.current }
        delete nextManual[row.key]
        manualRef.current = nextManual
        setManualMap(nextManual)
      }
      // Clear its done mark too.
      if (doneMap[row.key]) {
        setDoneMap((prev) => {
          const next = { ...prev }
          delete next[row.key]
          if (doneStorageKey) {
            try { localStorage.setItem(doneStorageKey, JSON.stringify(next)) } catch { /* ignore */ }
          }
          return next
        })
      }
      // Hide the card from this month's list (persisted for this NGO + month).
      setHiddenMap((prev) => {
        const next = { ...prev, [row.key]: true }
        if (hiddenStorageKey) {
          try { localStorage.setItem(hiddenStorageKey, JSON.stringify(next)) } catch { /* ignore */ }
        }
        return next
      })
      notify('Event deleted.')
      return true
    } catch (e) {
      notify(e?.message || 'Could not delete the event.')
      return false
    } finally {
      setBusyKey('')
    }
  }

  /* ── Team categories (add / delete deliverables) ── */
  const saveContentTypes = (next) => {
    setContentTypes(next)
    try { localStorage.setItem(CATEGORY_STORAGE_KEY, JSON.stringify(next)) } catch { /* ignore */ }
  }
  const addCategory = () => {
    const name = newCategory.trim()
    if (!name) { notify('Enter a category name.'); return }
    if (contentTypes.some((c) => c.value.toLowerCase() === name.toLowerCase())) {
      notify('That category already exists.')
      return
    }
    const short = name.length > 12 ? (name.split(/\s+/)[0] || name).slice(0, 12) : name
    saveContentTypes([...contentTypes, { value: name, short }])
    setNewCategory('')
    notify('Category added.')
  }
  const removeCategory = (value) => {
    if (!window.confirm(`Delete category “${value}”?`)) return
    saveContentTypes(contentTypes.filter((c) => c.value !== value))
    notify('Category removed.')
  }

  /* ── Team locations (add / delete dropdown options) ── */
  const saveLocations = (next) => {
    setLocations(next)
    try { localStorage.setItem(LOCATION_STORAGE_KEY, JSON.stringify(next)) } catch { /* ignore */ }
  }
  const addLocation = () => {
    const name = newLocation.trim()
    if (!name) { notify('Enter a location name.'); return }
    if (locations.some((l) => l.toLowerCase() === name.toLowerCase())) {
      notify('That location already exists.')
      return
    }
    saveLocations([...locations, name])
    setNewLocation('')
    notify('Location added.')
  }
  const removeLocation = (value) => {
    if (!window.confirm(`Delete location “${value}”?`)) return
    saveLocations(locations.filter((l) => l !== value))
    notify('Location removed.')
  }

  /* ── Deliverable assignment ── */
  const taskKeyFor = (row, contentType) => `${row.date}::${row.taskTitle}::${contentType}`

  const assignRow = async (row, contentType, assigneeId) => {
    const key = taskKeyFor(row, contentType)
    const existing = tasks[key]
    try {
      if (existing && String(existing.assignee_id) === String(assigneeId)) return
      if (existing) await deleteTaskAssignment(existing.id)
      let newRow = null
      if (assigneeId) {
        const member = team.find((t) => String(t.id) === String(assigneeId))
        if (member) {
          const res = await createTaskAssignment({
            assignee_id: String(member.id),
            assignee_name: member.name,
            task_date: row.date,
            title: row.taskTitle,
            content_type: contentType,
            description: `[ngo:${ngoId || ''}]`,
          })
          newRow = res?.assignment || {
            id: res?.id, task_date: row.date, title: row.taskTitle,
            assignee_id: String(member.id), assignee_name: member.name,
            content_type: contentType, status: 'pending',
          }
        }
      }
      const nextTasksMap = { ...tasks }
      if (newRow) nextTasksMap[key] = newRow
      else delete nextTasksMap[key]
      setTasks(nextTasksMap)
      // A reassigned / unassigned category starts pending: clear any local
      // done tick for it and recompute the whole event's Done state.
      let nextLocalMap = deliverableDoneMap
      const rowDone = deliverableDoneMap[row.key]
      if (rowDone && rowDone[contentType]) {
        const cleared = { ...rowDone }
        delete cleared[contentType]
        nextLocalMap = { ...deliverableDoneMap, [row.key]: cleared }
        setDeliverableDoneMap(nextLocalMap)
        if (deliverableStorageKey) {
          try { localStorage.setItem(deliverableStorageKey, JSON.stringify(nextLocalMap)) } catch { /* ignore */ }
        }
      }
      syncEventDone(row, allCategoriesDoneFor(row, contentTypes, nextTasksMap, nextLocalMap))
    } catch (e) {
      notify(e?.message || 'Could not update the assignment.')
    }
  }

  const openTeamMenu = (e, rowKey, ctValue) => {
    e.stopPropagation()
    // Read the button rect before the state updater runs — React clears
    // event.currentTarget once the click handler returns.
    const rect = e.currentTarget.getBoundingClientRect()
    setTeamMenu((cur) => {
      if (cur && cur.rowKey === rowKey && cur.ctValue === ctValue) return null
      const up = rect.bottom + 260 > window.innerHeight
      return {
        rowKey,
        ctValue,
        x: Math.min(rect.left, Math.max(8, window.innerWidth - 190)),
        y: up ? rect.top - 6 : rect.bottom + 6,
        up,
      }
    })
  }

  /* ── Add another programme ── */
  const openAddProgramme = () => {
    const todayStr = new Date().toISOString().slice(0, 10)
    const defaultDate = todayStr.slice(0, 7) === monthStr ? todayStr : `${monthStr}-01`
    setAddForm({ date: defaultDate, name: '', beneficiary: '', location: '' })
    setAddOpen(true)
  }

  const submitAddProgramme = async () => {
    if (!addForm.date || !addForm.name.trim()) {
      notify('Pick a date and enter a programme name.')
      return
    }
    const suffix = `+${Date.now().toString(36)}`
    const row = { key: mapKey(addForm.date, suffix), date: addForm.date, festival: suffix }
    const res = await saveManual(row, {
      name: addForm.name.trim(),
      mode: 'manual',
      is_selected: true,
      beneficiary: addForm.beneficiary || null,
      location: addForm.location || null,
    })
    if (res) {
      setAddOpen(false)
      notify('Programme added.')
    }
  }

  /* ── Downloads — the whole month (every date row, selected or not) ──
     The team / deliverable columns (Banner, YouTube, …, Overall Status) are
     only included when at least one programme in this month actually has a
     team member assigned or a deliverable marked done. A month with no team
     work downloads just the core columns (Date … Location). */
  const buildExportData = () => {
    const picked = rowModels
    const hasTeamWork = (r, ctValue) => Boolean(tasks[taskKeyFor(r, ctValue)]) || categoryIsDone(r, ctValue)
    const activeCats = contentTypes.filter((ct) => picked.some((r) => hasTeamWork(r, ct.value)))
    const includeTeamCols = activeCats.length > 0
    const headers = [
      'Date',
      'Festival / Important Day',
      'NGO',
      'Beneficiary',
      'Programme',
      'Location',
      ...(includeTeamCols ? [...activeCats.map((ct) => ct.value), 'Overall Status'] : []),
    ]
    const rows = picked.map((r) => {
      const base = [
        shortDay(r.date),
        r.isCustom ? r.displayTitle : (r.festival || '—'),
        ngoLabel,
        r.beneficiary || '—',
        r.title || '—',
        r.location || '—',
      ]
      if (!includeTeamCols) return base
      const deliverableCells = activeCats.map((ct) => {
        const task = tasks[taskKeyFor(r, ct.value)]
        const isDone = categoryIsDone(r, ct.value)
        if (task) return `${firstNameCap(task.assignee_name)} (${isDone ? 'Done' : 'Pending'})`
        return isDone ? '— (Done)' : '—'
      })
      return [...base, ...deliverableCells, r.done ? 'Done' : 'Not Done']
    })
    return { picked, headers, rows, activeCats, includeTeamCols }
  }

  const downloadExcel = async () => {
    const { picked, headers, rows, activeCats, includeTeamCols } = buildExportData()
    if (!picked.length) { notify('No activities in this month to download.'); return }
    setExporting('excel')
    try {
      const ExcelJS = (await import('exceljs')).default
      const wb = new ExcelJS.Workbook()
      wb.creator = 'UCS CRM'
      wb.created = new Date()
      const ws = wb.addWorksheet('Monthly Planner', {
        views: [{ state: 'frozen', ySplit: 1 }],
        pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
      })
      const widths = [
        11, 38, 9, 20, 38, 18,
        ...(includeTeamCols ? [...activeCats.map(() => 24), 15] : []),
      ]
      widths.forEach((w, i) => { ws.getColumn(i + 1).width = w })

      const thin = { style: 'thin', color: { argb: 'FFE3E8DF' } }
      const border = { top: thin, left: thin, bottom: thin, right: thin }
      const headerRow = ws.addRow(headers)
      headerRow.height = 30
      headerRow.eachCell((cell, col) => {
        cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF2E3C26' } }
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE9EFE4' } }
        cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true }
        cell.border = {
          top: { style: 'thin', color: { argb: 'FFDCE2D8' } },
          left: { style: 'thin', color: { argb: 'FFDCE2D8' } },
          bottom: { style: 'medium', color: { argb: 'FFB9C7AB' } },
          right: { style: 'thin', color: { argb: 'FFDCE2D8' } },
        }
      })

      const firstCatCol = 7
      const lastCatCol = includeTeamCols ? 6 + activeCats.length : 6
      const overallCol = lastCatCol + 1

      rows.forEach((cells, idx) => {
        const row = ws.addRow(cells)
        const approxLines = Math.max(...cells.map((c, i) => Math.ceil(String(c ?? '').length / Math.max(8, widths[i] - 3))))
        row.height = Math.max(24, approxLines * 14 + 10)
        row.eachCell({ includeEmpty: true }, (cell, col) => {
          const text = String(cell.value ?? '')
          const isCatCol = col >= firstCatCol && col <= lastCatCol
          const isOverall = col === overallCol
          const baseFill = idx % 2 === 0 ? 'FFF8FAF7' : 'FFFFFFFF'
          cell.font = { name: 'Calibri', size: 10.5, color: { argb: 'FF141912' } }
          cell.alignment = { vertical: 'middle', horizontal: isCatCol || isOverall ? 'center' : 'left', wrapText: true }
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: baseFill } }
          cell.border = border
          if (isCatCol && text) {
            if (text.includes('(Done)')) {
              cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCFCE7' } }
              cell.font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: 'FF166534' } }
            } else if (text.includes('(Pending)')) {
              cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF3C7' } }
              cell.font = { name: 'Calibri', size: 10.5, color: { argb: 'FF663500' } }
            } else if (text === '—') {
              cell.font = { name: 'Calibri', size: 10.5, color: { argb: 'FF94A08F' } }
            }
          }
          if (isOverall) {
            if (text === 'Done') {
              cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCFCE7' } }
              cell.font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: 'FF166534' } }
            } else {
              cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEE2E2' } }
              cell.font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: 'FF991B1B' } }
            }
          }
        })
      })

      ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: headers.length } }

      const buf = await wb.xlsx.writeBuffer()
      const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `monthly-planner-${ngoLabel}-${MONTHS[cursor.m]}-${cursor.y}.xlsx`
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
      notify('Excel downloaded.')
    } catch (e) {
      notify('Could not build the Excel file.')
    } finally {
      setExporting('')
    }
  }

  const downloadPdf = async () => {
    const { picked, headers, rows, activeCats, includeTeamCols } = buildExportData()
    if (!picked.length) { notify('No activities in this month to download.'); return }
    setExporting('pdf')
    try {
      const { default: jsPDF } = await import('jspdf')
      const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' })
      const PAD = 14
      const PAGE_H = 210
      const maxW = 297 - PAD * 2
      const rawWidths = [
        16, 40, 12, 20, 40, 18,
        ...(includeTeamCols ? [...activeCats.map(() => 22), 16] : []),
      ]
      const rawTotal = rawWidths.reduce((a, b) => a + b, 0)
      // Always stretch the table across the full usable page width.
      const scale = maxW / rawTotal
      const widths = rawWidths.map((w) => w * scale)
      let ypos = PAD
      const tableW = widths.reduce((a, b) => a + b, 0)
      const colX = []
      let acc = PAD
      for (const w of widths) { colX.push(acc); acc += w }
      const HEAD_H = 10
      const drawHead = () => {
        doc.setFillColor(233, 239, 228)
        doc.rect(PAD, ypos, tableW, HEAD_H, 'F')
        doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.setTextColor(46, 60, 38)
        headers.forEach((h, i) => {
          const lines = doc.splitTextToSize(String(h), widths[i] - 3).slice(0, 2)
          const startY = ypos + (lines.length > 1 ? 3.8 : 6)
          lines.forEach((ln, li) => doc.text(ln, colX[i] + 1.5, startY + li * 3.2))
        })
        doc.setDrawColor(220, 226, 216); doc.setLineWidth(0.2); doc.rect(PAD, ypos, tableW, HEAD_H)
        ypos += HEAD_H
      }
      drawHead()
      const lineH = 4.1
      rows.forEach((cells, idx) => {
        const wrapped = cells.map((c, i) => doc.splitTextToSize(String(c ?? ''), widths[i] - 3))
        const rowH = Math.max(6.4, Math.max(...wrapped.map((w) => w.length)) * lineH + 2.6)
        if (ypos + rowH > PAGE_H - 12) { doc.addPage(); ypos = PAD; drawHead() }
        if (idx % 2 === 0) { doc.setFillColor(248, 250, 247); doc.rect(PAD, ypos, tableW, rowH, 'F') }
        doc.setFont('helvetica', 'normal'); doc.setFontSize(8.4); doc.setTextColor(30, 36, 28)
        wrapped.forEach((lines, i) => {
          let yy = ypos + 4.8
          for (const ln of lines) { doc.text(ln, colX[i] + 1.5, yy); yy += lineH }
        })
        doc.setDrawColor(220, 226, 216); doc.setLineWidth(0.1); doc.rect(PAD, ypos, tableW, rowH)
        ypos += rowH
      })
      doc.save(`monthly-planner-${ngoLabel}-${MONTHS[cursor.m]}-${cursor.y}.pdf`)
      notify('PDF downloaded.')
    } catch (e) {
      notify('Could not build the PDF file.')
    } finally {
      setExporting('')
    }
  }

  const suggestRow = suggestKey ? rowModels.find((r) => r.key === suggestKey) || null : null
  const detailRow = detailRowKey ? rowModels.find((r) => r.key === detailRowKey) || null : null
  const doneModalRow = doneModalRowKey ? rowModels.find((r) => r.key === doneModalRowKey) || null : null

  return (
    <div className="social-mp">
      {toast && <div className="mp-toast">{toast}</div>}

      {/* Monthly target card */}
      <section className="mp-card mp-target-card" aria-label="Monthly Target">
        <div className="mp-target-head">
          <div className="mp-target-head-left">
            <span className="mp-label">MONTHLY TARGET</span>
          </div>
          <div className="mp-target-head-right">
            <button
              type="button"
              className="mp-btn mp-btn-soft"
              onClick={() => setLocationsOpen(true)}
              title="Add or delete locations"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 21s7-5.6 7-11a7 7 0 1 0-14 0c0 5.4 7 11 7 11z"/><circle cx="12" cy="10" r="2.6"/></svg>
              <span>Locations</span>
            </button>
            <button
              type="button"
              className="mp-btn mp-btn-soft"
              onClick={() => setCategoriesOpen(true)}
              title="Add or delete team categories"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><line x1="4" y1="6" x2="20" y2="6"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="18" x2="20" y2="18"/><circle cx="9" cy="6" r="2" fill="currentColor" stroke="none"/><circle cx="15" cy="12" r="2" fill="currentColor" stroke="none"/><circle cx="8" cy="18" r="2" fill="currentColor" stroke="none"/></svg>
              <span>Categories</span>
            </button>
            <button type="button" className="mp-add-btn" onClick={openAddProgramme}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
              <span>Add programme</span>
            </button>
            <div className="mp-download-wrap" ref={downloadRef}>
              <button
                type="button"
                className="mp-btn mp-btn-secondary mp-download-btn"
                onClick={() => setDownloadMenuOpen((v) => !v)}
                aria-haspopup="menu"
                aria-expanded={downloadMenuOpen}
                disabled={exporting === 'excel' || exporting === 'pdf'}
              >
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                <span>{exporting ? 'Building…' : 'Download'}</span>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
              </button>
              {downloadMenuOpen && (
                <div className="mp-download-menu" role="menu">
                  <button
                    type="button"
                    role="menuitem"
                    className="mp-download-item"
                    onClick={() => { setDownloadMenuOpen(false); downloadExcel() }}
                    disabled={exporting === 'excel'}
                  >
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v18M15 3v18"/></svg>
                    <span>Download Excel (.xlsx)</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="mp-download-item"
                    onClick={() => { setDownloadMenuOpen(false); downloadPdf() }}
                    disabled={exporting === 'pdf'}
                  >
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="16" y2="17"/></svg>
                    <span>Download PDF (.pdf)</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
        <div className="mp-target-grid">
          <div className="mp-tile">
            <span className="mp-label">ACTIVITIES</span>
            <span className="mp-tile-value">{totalActivities}</span>
          </div>
          <div className="mp-progress-tile">
            <div className="mp-progress-top">
              <span className="mp-progress-ngo">{ngoLabel}</span>
              <span className="mp-progress-count">{done} of {target}</span>
            </div>
            <div className="mp-progress-track" role="progressbar" aria-valuenow={pct} aria-valuemin="0" aria-valuemax="100" aria-label="Monthly target progress">
              <div className="mp-progress-bar" style={{ width: `${Math.max(pct, done > 0 ? 3 : 0)}%` }} />
            </div>
            <div className="mp-progress-meta">
              <span>{pct}% of target planned</span>
              <span>Target: <strong>{target}</strong> · Done: <strong>{done}</strong> · Remaining: <strong>{remaining}</strong></span>
            </div>
          </div>
        </div>
      </section>

      {/* Activities list card */}
      <section className="mp-card mp-list-card" aria-label="Planned Activities">
        <div className="mp-list-toolbar">
          <div className="mp-list-title-row">
            <span className="mp-label">ACTIVITIES</span>
            <div className="mp-month-nav" role="group" aria-label="Planner month">
              <button type="button" className="mp-month-btn" onClick={() => navMonth(-1)} aria-label="Previous month" title="Previous month">‹</button>
              <select
                className="mp-month-select"
                aria-label="Month"
                value={cursor.m}
                onChange={(e) => gotoMonth(cursor.y, Number(e.target.value))}
              >
                {MONTHS.map((name, i) => <option key={name} value={i}>{name}</option>)}
              </select>
              <select
                className="mp-month-select mp-year-select"
                aria-label="Year"
                value={cursor.y}
                onChange={(e) => gotoMonth(Number(e.target.value), cursor.m)}
              >
                {yearOptions.map((y) => <option key={y} value={y}>{y}</option>)}
              </select>
              <button type="button" className="mp-month-btn" onClick={() => navMonth(1)} aria-label="Next month" title="Next month">›</button>
              <button type="button" className="mp-today-btn" onClick={goToday} title="Jump to the current month">Today</button>
            </div>
          </div>
          <div className="mp-list-actions">
            <div className="mp-ngo-pills mp-ngo-pills-sm" role="tablist" aria-label="Select NGO">
              {plannerTabNgos.map((n) => {
                const id = String(n.id)
                const label = ngoShortLabel(n)
                return (
                  <button key={id} type="button" role="tab" aria-selected={String(ngoId) === id}
                    className={`mp-ngo-btn${String(ngoId) === id ? ' is-active' : ''}`}
                    onClick={() => setNgoId(id)}>
                    {label}
                  </button>
                )
              })}
            </div>
            <div className="mp-search-wrap mp-toolbar-search">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
              <input className="mp-search-input" type="search" placeholder="Search activities..." aria-label="Search activities" value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            <label className="mp-date-wrap" title="Filter by date">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
              <input
                type="date"
                className="mp-date-input"
                aria-label="Filter by date"
                value={dateFilter === 'all' ? '' : dateFilter}
                onChange={(e) => {
                  const value = e.target.value
                  if (!value) { setDateFilter('all'); return }
                  const [y, m] = value.split('-').map(Number)
                  if (Number.isInteger(y) && Number.isInteger(m) && (y !== cursor.y || m - 1 !== cursor.m)) {
                    // Picking a date in another month jumps the planner there
                    // (and shows the whole month, not just that single day).
                    setDateFilter('all')
                    gotoMonth(y, m - 1)
                    return
                  }
                  setDateFilter(value)
                }}
              />
            </label>
          </div>
        </div>

        {loading && <div className="mp-note">Loading planner…</div>}

        <div className="mp-table-wrap">
          <table className="mp-table">
            <thead>
              <tr>
                <th className="mp-col-date">Date</th>
                <th className="mp-col-event">Festival / Important Day</th>
                <th className="mp-col-ngo">NGO</th>
                <th className="mp-col-benef">Beneficiary</th>
                <th className="mp-col-programme">Programme</th>
                <th className="mp-col-location">Location</th>
                <th className="mp-col-team">Team &amp; Deliverables</th>
              </tr>
            </thead>
            <tbody>
              {!loading && filteredRows.length === 0 && (
                <tr>
                  <td colSpan={7} className="mp-table-empty">No activities match the current search / date filter for {monthLabel}.</td>
                </tr>
              )}
              {filteredRows.map((row) => (
                <tr
                  key={row.key}
                  className={`mp-row${activeCardKey === row.key ? ' is-active' : ''}${row.done ? ' is-done' : ''}`}
                  onClick={(e) => {
                    if (e.target.closest('select, input, textarea, button, label, a, .mp-team-menu')) return
                    setActiveCardKey(row.key)
                    setDetailRowKey(row.key)
                  }}
                >
                  <td className="mp-col-date">
                    <span className="mp-date-pill">{row.dateLabel}</span>
                    <span className="mp-date-weekday">{weekdayName(row.date)}</span>
                  </td>
                  <td className="mp-col-event">
                    <span className={`mp-event-title${row.isBlank ? ' is-blank' : ''}`}>{row.displayTitle}</span>
                    <span className="mp-event-tags">
                      {!row.isCustom && !row.isBlank && (
                        <span className={`mp-type-badge ${row.isIndia ? 'is-india' : 'is-intl'}`}>{row.isIndia ? 'India' : 'International'}</span>
                      )}
                      {row.done && <span className="mp-done-pill">✓ Done</span>}
                    </span>
                  </td>
                  <td className="mp-col-ngo">
                    <span className="mp-ngo-tag">{ngoLabel}</span>
                  </td>
                  <td className="mp-col-benef">
                    <select
                      aria-label={`Beneficiary for ${row.displayTitle}`}
                      className="mp-select mp-select-soft mp-beneficiary"
                      value={row.beneficiary || ''}
                      onChange={(e) => handleBeneficiary(row, e.target.value)}
                    >
                      <option value="">Select beneficiary</option>
                      {BENEFICIARY_CATEGORIES.map((b) => <option key={b} value={b}>{b}</option>)}
                      {row.beneficiary && !BENEFICIARY_CATEGORIES.includes(row.beneficiary) && <option value={row.beneficiary}>{row.beneficiary}</option>}
                    </select>
                  </td>
                  <td className="mp-col-programme">
                    <div className="mp-programme-cell">
                      {row.mode === 'ai' ? (
                        <div className="mp-programme-input-wrap is-readonly" title={row.title}>
                          <span className="mp-edit-icon">
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.4 2.6a2 2 0 0 1 2.8 2.8L12 14.6l-4 1 1-4z"/></svg>
                          </span>
                          <AutoGrowTextarea className="mp-programme-input" value={row.title} readOnly aria-label={`Programme name for ${row.displayTitle}`} />
                        </div>
                      ) : (
                        <div className="mp-programme-input-wrap">
                          <span className="mp-edit-icon">
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.4 2.6a2 2 0 0 1 2.8 2.8L12 14.6l-4 1 1-4z"/></svg>
                          </span>
                          <AutoGrowTextarea
                            className="mp-programme-input"
                            data-mp-input={row.key}
                            value={row.title}
                            placeholder="Write the programme name..."
                            aria-label={`Programme name for ${row.displayTitle}`}
                            onChange={(e) => {
                              const value = e.target.value
                              updateManualLocal(row.key, { name: value, mode: 'manual' })
                              scheduleManualSave(row, { name: value, mode: 'manual' })
                            }}
                            onBlur={(e) => {
                              if (saveTimersRef.current[row.key]) {
                                clearTimeout(saveTimersRef.current[row.key])
                                delete saveTimersRef.current[row.key]
                              }
                              saveManual(row, { name: e.target.value, mode: 'manual' })
                            }}
                          />
                        </div>
                      )}
                      <button
                        type="button"
                        className="mp-btn mp-btn-soft mp-btn-suggest mp-table-suggest"
                        onClick={() => setSuggestKey(row.key)}
                        title={row.mode === 'ai' ? 'View AI suggestions' : `Suggestions (${row.suggs.length})`}
                        aria-label={row.mode === 'ai' ? 'View AI suggestions' : `Suggestions (${row.suggs.length})`}
                      >
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m12 3 1.9 4.6L18.5 9.5l-4.6 1.9L12 16l-1.9-4.6L5.5 9.5l4.6-1.9z"/></svg>
                      </button>
                    </div>
                  </td>
                  <td className="mp-col-location">
                    <select
                      aria-label={`Location for ${row.displayTitle}`}
                      className="mp-select mp-select-soft mp-location"
                      value={row.location || ''}
                      onChange={(e) => handleLocation(row, e.target.value)}
                    >
                      <option value="">Select a location</option>
                      {locations.map((l) => <option key={l} value={l}>{l}</option>)}
                      {row.location && !locations.includes(row.location) && <option value={row.location}>{row.location}</option>}
                    </select>
                  </td>
                  <td className="mp-col-team">
                    <div className="mp-team-cell">
                      {contentTypes.length === 0 && <span className="mp-note">No categories</span>}
                      {contentTypes.map((ct) => {
                        const assigned = tasks[taskKeyFor(row, ct.value)]
                        const deliverableDone = categoryIsDone(row, ct.value)
                        const menuOpen = teamMenu?.rowKey === row.key && teamMenu?.ctValue === ct.value
                        if (assigned) {
                          return (
                            <button
                              key={ct.value}
                              type="button"
                              data-team-trigger
                              aria-haspopup="menu"
                              aria-expanded={menuOpen}
                              className={`mp-team-pill${deliverableDone ? ' is-done' : ''}${menuOpen ? ' is-open' : ''}`}
                              title={`${ct.value} · ${assigned.assignee_name}${deliverableDone ? ' · Done' : ''} — click for Done / Unassign`}
                              onClick={(e) => openTeamMenu(e, row.key, ct.value)}
                            >
                              <span className="mp-team-avatar">{initialsOf(assigned.assignee_name)}</span>
                              <span className="mp-team-role">{ct.short}</span>
                              <span className="mp-team-name">{firstNameCap(assigned.assignee_name)}</span>
                            </button>
                          )
                        }
                        return (
                          <button
                            key={ct.value}
                            type="button"
                            data-team-trigger
                            aria-haspopup="menu"
                            aria-expanded={menuOpen}
                            className={`mp-team-add${deliverableDone ? ' is-done' : ''}${menuOpen ? ' is-open' : ''}`}
                            title={`Assign ${ct.value}`}
                            onClick={(e) => openTeamMenu(e, row.key, ct.value)}
                          >
                            <span>{deliverableDone ? '✓ ' : '+ '}{ct.short}</span>
                          </button>
                        )
                      })}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Row details modal */}
      {detailRow && (() => {
        const detailDoneCount = contentTypes.filter((ct) => categoryIsDone(detailRow, ct.value)).length
        const detailType = detailRow.isCustom
          ? 'Custom programme'
          : (detailRow.isBlank ? 'No occasion' : (detailRow.isIndia ? 'India' : 'International'))
        const typeIsIndia = !detailRow.isCustom && !detailRow.isBlank && detailRow.isIndia
        return (
          <Modal
            title={detailRow.displayTitle}
            subtitle={`${longDay(detailRow.date)} · ${weekdayName(detailRow.date)} · ${ngoLabel}`}
            width={560}
            onClose={() => setDetailRowKey(null)}
            footer={(
              <>
                <button
                  type="button"
                  className="mp-btn mp-btn-danger"
                  disabled={busyKey === detailRow.key}
                  onClick={async () => {
                    const key = detailRow.key
                    const removed = await deleteRow(detailRow)
                    if (removed) setDetailRowKey((cur) => (cur === key ? null : cur))
                  }}
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
                  <span>{busyKey === detailRow.key ? 'Deleting…' : 'Delete Event'}</span>
                </button>
                <button type="button" className="mp-btn mp-btn-secondary" onClick={() => setDetailRowKey(null)}>Close</button>
              </>
            )}
          >
            <div className="mp-detail-hero">
              <div className="mp-detail-hero-tags">
                {detailRow.isCustom || detailRow.isBlank ? (
                  <span className="mp-detail-tag is-muted">{detailType}</span>
                ) : (
                  <span className={`mp-detail-tag ${typeIsIndia ? 'is-india' : 'is-intl'}`}>{detailType}</span>
                )}
                <span className="mp-detail-tag is-muted">{ngoLabel}</span>
                <span className={`mp-detail-status${detailRow.done ? ' is-done' : ''}`}>
                  {detailRow.done ? '✓ Done' : 'Pending'}
                </span>
              </div>
              <div className="mp-detail-facts">
                <div className="mp-detail-fact">
                  <span className="mp-label">Date</span>
                  <span>{longDay(detailRow.date)}</span>
                </div>
                <div className="mp-detail-fact">
                  <span className="mp-label">Beneficiary</span>
                  <span>{detailRow.beneficiary || '—'}</span>
                </div>
                <div className="mp-detail-fact">
                  <span className="mp-label">Location</span>
                  <span>{detailRow.location || '—'}</span>
                </div>
              </div>
              <div className="mp-detail-programme">
                <span className="mp-label">Programme</span>
                <p>{detailRow.title || 'No programme name written yet'}</p>
              </div>
            </div>

            <div className="mp-detail-team-head">
              <span className="mp-label">Team &amp; Deliverables</span>
              <span className={`mp-detail-progress${contentTypes.length > 0 && detailDoneCount === contentTypes.length ? ' is-done' : ''}`}>
                <b>{detailDoneCount}/{contentTypes.length}</b> done
              </span>
            </div>
            {contentTypes.length === 0 && <div className="mp-note">No team categories configured.</div>}
            <div className="mp-detail-team-grid">
              {contentTypes.map((ct) => {
                const task = tasks[taskKeyFor(detailRow, ct.value)]
                const isDone = categoryIsDone(detailRow, ct.value)
                return (
                  <div key={ct.value} className={`mp-detail-deliv${isDone ? ' is-done' : ''}`}>
                    <div className="mp-detail-deliv-top">
                      <span className="mp-detail-deliv-cat">{ct.value}</span>
                      <span className={`mp-detail-deliv-state${isDone ? ' is-done' : ''}`}>{isDone ? 'Done' : 'Pending'}</span>
                    </div>
                    <div className="mp-detail-deliv-member">
                      <span className="mp-team-avatar">{task ? initialsOf(task.assignee_name) : '—'}</span>
                      <span>{task ? firstNameCap(task.assignee_name) : 'Unassigned'}</span>
                    </div>
                  </div>
                )
              })}
            </div>
          </Modal>
        )
      })()}

      {/* AI Suggestions modal */}
      {suggestRow && (
        <Modal title={`AI Suggestions · ${suggestRow.displayTitle}`} subtitle={`${shortDay(suggestRow.date)} · ${ngoLabel} · ${monthLabel}`} width={640} onClose={() => setSuggestKey(null)}>
          {!suggestRow.beneficiary && (
            <div className="mp-form-hint">Pick a Beneficiary category on this row first so suggestions are aimed at the right group.</div>
          )}
          <div className="mp-sugg-list">
            {suggestRow.suggs.length === 0 && (
              <div className="mp-note">No suggestions stored for this row yet.</div>
            )}
            {suggestRow.suggs.map((s) => {
              const picked = Boolean(s.is_selected)
              return (
                <div key={s.id} className={`mp-sugg-card${picked ? ' is-picked' : ''}`}>
                  <div className="mp-sugg-main">
                    <div className="mp-sugg-title">{s.title}</div>
                    <div className="mp-sugg-meta">
                      {[s.format, s.priority, s.duration, s.audience].filter(Boolean).join(' · ')}
                    </div>
                    {s.objective && <div className="mp-sugg-desc">{s.objective}</div>}
                    {s.rationale && <div className="mp-sugg-desc">{s.rationale}</div>}
                  </div>
                  <button
                    type="button"
                    className={`mp-btn ${picked ? 'mp-btn-soft' : 'mp-btn-primary'}`}
                    disabled={busyKey === suggestRow.key}
                    onClick={() => chooseSuggestion(suggestRow, s)}
                  >
                    {picked ? 'Selected ✓' : 'Select'}
                  </button>
                </div>
              )
            })}
          </div>
          <div className="mp-form-actions">
            <button type="button" className="mp-btn mp-btn-secondary" onClick={() => setSuggestKey(null)}>Close</button>
            <button
              type="button"
              className="mp-btn mp-btn-primary"
              disabled={generating || !suggestRow.beneficiary}
              title={!suggestRow.beneficiary ? 'Pick a beneficiary category first' : 'Generate AI programme ideas for this day'}
              onClick={() => generateSuggestions(suggestRow)}
            >
              {generating ? 'Generating…' : suggestRow.suggs.length ? 'Generate more suggestions' : 'Generate suggestions'}
            </button>
          </div>
        </Modal>
      )}

      {/* Add another programme modal */}
      {addOpen && (
        <Modal title="Add another programme" subtitle={`${ngoLabel} · ${monthLabel}`} width={520} onClose={() => setAddOpen(false)}>
          <div className="mp-form-grid">
            <label className="mp-field">
              <span className="mp-label">Date</span>
              <input className="mp-input mp-rounded" type="date" min={`${monthStr}-01`} max={`${monthStr}-${pad2(new Date(cursor.y, cursor.m + 1, 0).getDate())}`} value={addForm.date} onChange={(e) => setAddForm({ ...addForm, date: e.target.value })} />
            </label>
            <label className="mp-field">
              <span className="mp-label">Beneficiary</span>
              <select className="mp-select mp-rounded" value={addForm.beneficiary} onChange={(e) => setAddForm({ ...addForm, beneficiary: e.target.value })}>
                <option value="">Select beneficiary</option>
                {BENEFICIARY_CATEGORIES.map((b) => <option key={b} value={b}>{b}</option>)}
              </select>
            </label>
            <label className="mp-field mp-span-2">
              <span className="mp-label">Programme name</span>
              <input className="mp-input mp-rounded" value={addForm.name} placeholder="e.g. Community kitchen drive" onChange={(e) => setAddForm({ ...addForm, name: e.target.value })} />
            </label>
            <label className="mp-field">
              <span className="mp-label">Location</span>
              <select className="mp-select mp-rounded" value={addForm.location} onChange={(e) => setAddForm({ ...addForm, location: e.target.value })}>
                <option value="">Select a location</option>
                {locations.map((l) => <option key={l} value={l}>{l}</option>)}
              </select>
            </label>
          </div>
          <div className="mp-form-actions">
            <button type="button" className="mp-btn mp-btn-secondary" onClick={() => setAddOpen(false)}>Cancel</button>
            <button type="button" className="mp-btn mp-btn-primary" onClick={submitAddProgramme}>Add programme</button>
          </div>
        </Modal>
      )}

      {/* Mark-as-Done deliverables modal */}
      {doneModalRow && (() => {
        const doneCount = contentTypes.filter((ct) => categoryIsDone(doneModalRow, ct.value)).length
        const allDone = contentTypes.length > 0 && doneCount === contentTypes.length
        return (
          <Modal
            title="Mark as Done"
            subtitle={`${doneModalRow.displayTitle} · ${shortDay(doneModalRow.date)} · ${ngoLabel}`}
            width={540}
            onClose={() => setDoneModalRowKey(null)}
          >
            <div className="mp-deliv-list">
              {contentTypes.length === 0 && (
                <div className="mp-note">No team categories configured. Add categories from the toolbar first.</div>
              )}
              {contentTypes.map((ct) => {
                const task = tasks[taskKeyFor(doneModalRow, ct.value)]
                const isDone = categoryIsDone(doneModalRow, ct.value)
                return (
                  <div key={ct.value} className={`mp-deliv-row${isDone ? ' is-done' : ''}`}>
                    <div className="mp-deliv-info">
                      <span className="mp-team-avatar">{task ? initialsOf(task.assignee_name) : '—'}</span>
                      <div>
                        <div className="mp-deliv-cat">{ct.value}</div>
                        <div className="mp-deliv-member">{task ? firstNameCap(task.assignee_name) : 'Unassigned'}</div>
                      </div>
                    </div>
                    <button
                      type="button"
                      className={`mp-btn mp-btn-done${isDone ? ' is-done' : ''}`}
                      onClick={() => toggleDeliverable(doneModalRow, ct)}
                    >
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9"/><path d="m8.5 12.2 2.4 2.4 4.6-4.8"/></svg>
                      <span>{isDone ? 'Done' : 'Mark as Done'}</span>
                    </button>
                  </div>
                )
              })}
            </div>
            {contentTypes.length > 0 && (
              <div className={`mp-deliv-summary${allDone ? ' is-all' : ''}`}>
                {doneCount} of {contentTypes.length} deliverables done{allDone ? ' · Event marked as Done' : ' · Mark all to complete the event'}
              </div>
            )}
            <div className="mp-form-actions">
              <button type="button" className="mp-btn mp-btn-secondary" onClick={() => setDoneModalRowKey(null)}>Close</button>
            </div>
          </Modal>
        )
      })()}

      {/* Team categories modal */}
      {categoriesOpen && (
        <Modal title="Team categories" subtitle="Add or delete the deliverable pills shown on every programme card." width={460} onClose={() => setCategoriesOpen(false)}>
          <div className="mp-cat-list">
            {contentTypes.length === 0 && <div className="mp-note">No categories yet. Add one below.</div>}
            {contentTypes.map((ct) => (
              <div key={ct.value} className="mp-cat-row">
                <span className="mp-cat-name">{ct.value}</span>
                <button
                  type="button"
                  className="mp-btn mp-btn-delete mp-cat-del"
                  onClick={() => removeCategory(ct.value)}
                  title={`Delete ${ct.value}`}
                  aria-label={`Delete ${ct.value}`}
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
                </button>
              </div>
            ))}
          </div>
          <div className="mp-cat-add-row">
            <input
              className="mp-input mp-rounded"
              value={newCategory}
              placeholder="New category name (e.g. Twitter Post)"
              onChange={(e) => setNewCategory(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addCategory() } }}
            />
            <button type="button" className="mp-btn mp-btn-primary" onClick={addCategory}>Add</button>
          </div>
          <div className="mp-form-actions">
            <button type="button" className="mp-btn mp-btn-secondary" onClick={() => setCategoriesOpen(false)}>Close</button>
          </div>
        </Modal>
      )}

      {/* Team locations modal */}
      {locationsOpen && (
        <Modal title="Team locations" subtitle="Add or delete the location options shown in every Location dropdown." width={460} onClose={() => setLocationsOpen(false)}>
          <div className="mp-cat-list">
            {locations.length === 0 && <div className="mp-note">No locations yet. Add one below.</div>}
            {locations.map((loc) => (
              <div key={loc} className="mp-cat-row">
                <span className="mp-cat-name">{loc}</span>
                <button
                  type="button"
                  className="mp-btn mp-btn-delete mp-cat-del"
                  onClick={() => removeLocation(loc)}
                  title={`Delete ${loc}`}
                  aria-label={`Delete ${loc}`}
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
                </button>
              </div>
            ))}
          </div>
          <div className="mp-cat-add-row">
            <input
              className="mp-input mp-rounded"
              value={newLocation}
              placeholder="New location (e.g. Andheri East)"
              onChange={(e) => setNewLocation(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addLocation() } }}
            />
            <button type="button" className="mp-btn mp-btn-primary" onClick={addLocation}>Add</button>
          </div>
          <div className="mp-form-actions">
            <button type="button" className="mp-btn mp-btn-secondary" onClick={() => setLocationsOpen(false)}>Close</button>
          </div>
        </Modal>
      )}

      {assignOpen && (
        <AssignTaskModal
          monthStr={monthStr}
          monthLabel={monthLabel}
          team={team}
          onClose={() => setAssignOpen(false)}
          notify={notify}
        />
      )}

      {/* Team category menu — assign a member, or Done / Unassign */}
      {teamMenu && (() => {
        const row = rowModels.find((r) => r.key === teamMenu.rowKey)
        const ct = contentTypes.find((c) => c.value === teamMenu.ctValue)
        if (!row || !ct) return null
        const assigned = tasks[taskKeyFor(row, ct.value)]
        const deliverableDone = categoryIsDone(row, ct.value)
        return (
          <div
            className="mp-team-menu"
            role="menu"
            style={{
              left: teamMenu.x,
              top: teamMenu.y,
              transform: teamMenu.up ? 'translateY(-100%)' : 'none',
            }}
            onMouseDown={(e) => e.stopPropagation()}
          >
            {assigned ? (
              <>
                <div className="mp-team-menu-head">{ct.value} · {firstNameCap(assigned.assignee_name)}</div>
                <button
                  type="button"
                  role="menuitem"
                  className={`mp-team-menu-item${deliverableDone ? ' is-done' : ''}`}
                  onClick={(e) => { e.stopPropagation(); setTeamMenu(null); toggleDeliverable(row, ct) }}
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9"/><path d="m8.5 12.2 2.4 2.4 4.6-4.8"/></svg>
                  <span>{deliverableDone ? 'Done ✓' : 'Done'}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="mp-team-menu-item is-danger"
                  onClick={(e) => { e.stopPropagation(); setTeamMenu(null); assignRow(row, ct.value, '') }}
                >
                  <span>Unassign</span>
                </button>
              </>
            ) : (
              <>
                <div className="mp-team-menu-head">Assign {ct.short}</div>
                {team.length === 0 && <div className="mp-team-menu-empty">No team members</div>}
                {team.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    role="menuitem"
                    className="mp-team-menu-item"
                    onClick={(e) => { e.stopPropagation(); setTeamMenu(null); assignRow(row, ct.value, String(m.id)) }}
                  >
                    <span className="mp-team-avatar">{initialsOf(m.name)}</span>
                    <span>{m.name}</span>
                  </button>
                ))}
              </>
            )}
          </div>
        )
      })()}
    </div>
  )
}
