import { useEffect, useMemo, useState } from 'react'
import {
  fetchCalendarEvents, fetchImportantDays, fetchWorkspaceNgos,
  fetchSectors, fetchActivities, createEvent, deleteEvent,
  getFestivalSuggestions, getPlannerManualRows,
} from '../../event-head/store'
// NGO filter lives in the top controls row in place of the month dropdown.
// Sectors/activities are still loaded for the Create Event form.
import './socialCalendar.css'

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const STATUSES = ['Draft', 'Submitted', 'Approved', 'Rejected', 'Completed', 'Closed', 'Cancelled', 'Postponed']
const PRIORITIES = ['Low', 'Medium', 'High']

const pad2 = (n) => String(n).padStart(2, '0')
const ymd = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
const parseYmd = (s) => {
  const [y, m, d] = String(s || '').split('-').map(Number)
  return new Date(y, (m || 1) - 1, d || 1)
}
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x }
const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
const ymdToLabel = (s, short = false) => {
  const d = parseYmd(s)
  if (Number.isNaN(d.getTime())) return '—'
  return short
    ? `${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)}`
    : `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`
}

const CATEGORY_META = {
  'international-day': { label: 'International Day', dot: '#0284c7', bg: '#E0F2FE', color: '#075985' },
  'national-holiday': { label: 'National / Civic', dot: '#b45309', bg: '#FEF3C7', color: '#78350f' },
  'ngo-campaign': { label: 'NGO Campaign', dot: '#1d4ed8', bg: '#eff6ff', color: '#1d4ed8' },
  'religious-observance': { label: 'Religious', dot: '#6D28D9', bg: '#EDE9FE', color: '#4C1D95' },
  'awareness-day': { label: 'Awareness Day', dot: '#dc2626', bg: '#fee2e2', color: '#991b1b' },
  'festival': { label: 'Festival', dot: '#2563eb', bg: '#eff6ff', color: '#1d4ed8' },
  'other': { label: 'Observance', dot: '#475569', bg: '#f1f5f9', color: '#475569' },
}

const deriveCategory = (name = '') => {
  const n = String(name).toLowerCase()
  if (!n) return 'other'
  if (['puja', 'chaturdasi', 'janmashtami', 'diwali', 'holi', 'eid', 'navratri', 'christmas', 'ganpati', 'festival'].some((w) => n.includes(w))) return 'festival'
  if (['international', 'world', 'day of', 'day for', 'universal', 'human rights', 'aids', 'soil'].some((w) => n.includes(w))) return 'international-day'
  if (['independence', 'republic', 'national', 'diwas', 'antodaya', 'farmers', 'slavery', 'pollution'].some((w) => n.includes(w))) return 'national-holiday'
  if (n.includes('campaign') || n.includes('drive') || n.includes('ngo') || n.includes('workshop')) return 'ngo-campaign'
  if (n.includes('day') || n.includes('awareness') || n.includes('welfare')) return 'awareness-day'
  return 'other'
}

const obsMeta = (o) => {
  const kind = String(o?.kind || '').toLowerCase()
  if (kind === 'festival' || kind === 'religious') return CATEGORY_META.festival
  if (kind === 'national') return CATEGORY_META['national-holiday']
  return CATEGORY_META['international-day']
}
const obsScopeLabel = (o) => (o?.scope === 'india' || o?.type === 'india' ? 'India' : 'Worldwide')
const programTitle = (s) => {
  const title = String(s?.title || '').trim()
  if (title) return title
  const festival = String(s?.festival || '').trim()
  if (festival && !festival.startsWith('+')) return festival
  return 'Programme'
}

const inputCls = 'sc-input'
const selectCls = 'sc-select'

function Modal({ title, onClose, children, width = 680 }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose?.() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="sc-modal-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose?.() }}>
      <div className="sc-modal" style={{ maxWidth: width }}>
        <div className="sc-modal-head">
          <h3>{title}</h3>
          <button type="button" className="sc-icon-btn" onClick={onClose} aria-label="Close">✕</button>
        </div>
        <div className="sc-modal-body">{children}</div>
      </div>
    </div>
  )
}

export default function SocialCalendar() {
  const today = useMemo(() => new Date(), [])
  const initial = useMemo(() => {
    const qs = new URLSearchParams(window.location.search)
    const raw = qs.get('date') || (qs.get('month') ? `${qs.get('month')}-01` : '')
    const d = raw ? parseYmd(raw) : new Date()
    return Number.isNaN(d.getTime()) ? new Date() : d
  }, [])
  const [cursor, setCursor] = useState({ y: initial.getFullYear(), m: initial.getMonth() })
  const [view, setView] = useState('month')
  const [scope, setScope] = useState('all')
  const [showObs, setShowObs] = useState(true)
  const [filterNgo, setFilterNgo] = useState('')
  const [ngos, setNgos] = useState([])
  const [events, setEvents] = useState([])
  const [festivalSel, setFestivalSel] = useState([])
  const [manualRows, setManualRows] = useState([])
  const [obs, setObs] = useState({ byDate: {}, list: [], available_years: [], lunar_years: [], source: 'server' })
  const [obsLoading, setObsLoading] = useState(false)
  const [obsError, setObsError] = useState('')
  const [loading, setLoading] = useState(false)
  const [loadKey, setLoadKey] = useState(0)
  const [notice, setNotice] = useState('')

  const [createOpen, setCreateOpen] = useState(false)
  const [form, setForm] = useState(null)
  const [formSectors, setFormSectors] = useState([])
  const [formActivities, setFormActivities] = useState([])
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const [detail, setDetail] = useState(null)

  const toast = (msg) => { setNotice(msg); window.setTimeout(() => setNotice(''), 2800) }

  /* ── Date window for the visible month (full 5–6 week grid) ── */
  const grid = useMemo(() => {
    const first = new Date(cursor.y, cursor.m, 1)
    const last = new Date(cursor.y, cursor.m + 1, 0)
    const start = addDays(first, -first.getDay())
    const end = addDays(last, 6 - last.getDay())
    const days = []
    for (let d = new Date(start); d <= end; d = addDays(d, 1)) days.push(new Date(d))
    return { start, end, days, firstYmd: ymd(first), lastYmd: ymd(last) }
  }, [cursor.y, cursor.m])

  const yearOptions = useMemo(() => {
    const set = new Set(obs.available_years || [])
    for (let y = cursor.y - 4; y <= cursor.y + 4; y++) set.add(y)
    set.add(today.getFullYear())
    return [...set].filter((y) => y >= 1990 && y <= 2100).sort((a, b) => a - b)
  }, [obs.available_years, cursor.y, today])

  /* ── Load option lists ── */
  useEffect(() => { fetchWorkspaceNgos().catch(() => []).then((n) => setNgos(Array.isArray(n) ? n : [])) }, [])

  /* ── Load events for the visible grid (NGO filter only) ── */
  const rangeStart = ymd(grid.start)
  const rangeEnd = ymd(addDays(grid.end, 1))
  useEffect(() => {
    let alive = true
    setLoading(true)
    fetchCalendarEvents({
      start: rangeStart, end: rangeEnd,
      ngoId: filterNgo || undefined,
    })
      .then((d) => { if (alive) setEvents(Array.isArray(d) ? d : []) })
      .catch(() => { if (alive) setEvents([]) })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [rangeStart, rangeEnd, filterNgo, loadKey])

  /* ── Load Important Days for the visible grid ── */
  useEffect(() => {
    let alive = true
    setObsLoading(true)
    setObsError('')
    fetchImportantDays({
      year: cursor.y, month: cursor.m + 1,
      start: rangeStart, end: rangeEnd, scope,
    })
      .then((d) => {
        if (!alive) return
        setObs({
          byDate: d?.by_date || {},
          list: Array.isArray(d?.observances) ? d.observances : (Array.isArray(d?.days) ? d.days : []),
          available_years: Array.isArray(d?.available_years) ? d.available_years : [],
          lunar_years: Array.isArray(d?.lunar_years) ? d.lunar_years : [],
          source: d?.source || 'server',
        })
        if (d?.ok === false) setObsError(d.error || 'Could not load the Important Days calendar.')
      })
      .catch((err) => {
        if (!alive) return
        setObs({ byDate: {}, list: [], available_years: [], lunar_years: [], source: 'server' })
        setObsError(err?.message || 'Could not load Important Days.')
      })
      .finally(() => { if (alive) setObsLoading(false) })
    return () => { alive = false }
  }, [cursor.y, cursor.m, rangeStart, rangeEnd, scope])

  /* ── Selected Monthly Planner programmes for this month ──
     Both selected AI suggestions AND the planner's typed/manual rows (including
     "+ Add another programme" rows and programmes added from Suggest Programmes)
     are loaded for the visible month, so navigating to next month shows its
     programmes automatically. */
  useEffect(() => {
    let alive = true
    Promise.all([
      getFestivalSuggestions({ month: cursor.m + 1, year: cursor.y, ngo_id: filterNgo || undefined }).catch(() => []),
      getPlannerManualRows({ month: cursor.m + 1, year: cursor.y, ngo_id: filterNgo || undefined }).catch(() => []),
    ]).then(([l, rows]) => {
      if (!alive) return
      setFestivalSel(Array.isArray(l) ? l : [])
      setManualRows(Array.isArray(rows) ? rows : [])
    })
    return () => { alive = false }
  }, [cursor.y, cursor.m, filterNgo, loadKey])

  const selectedPrograms = useMemo(() => {
    const fromSug = festivalSel.filter((s) => Boolean(s?.is_selected))
    const out = fromSug.map((s) => ({ ...s, observance_date: String(s.observance_date || '').slice(0, 10) }))
    const sugKey = (day, festival) => `${String(day || '').slice(0, 10)}::${String(festival || '').trim()}`
    const seenSug = new Set(out.map((s) => sugKey(s.observance_date, s.festival)))
    const seenTitle = new Set(out.map((s) => `${sugKey(s.observance_date, s.festival)}::${programTitle(s).toLowerCase()}`))
    for (const m of manualRows) {
      if (!m) continue
      const day = String(m.observance_date || '').slice(0, 10)
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) continue
      const festival = String(m.festival || '').trim()
      const typed = String(m.name || m.body_text || '').trim()
      const isCustom = festival.startsWith('+')
      const selected = Boolean(m.is_selected) || Boolean(typed)
      if (!selected) continue
      // The planner shows the selected AI suggestion instead of the row's
      // manual text for observances that already have a selected suggestion.
      if (!isCustom && seenSug.has(sugKey(day, festival))) continue
      const title = typed || (isCustom ? 'Programme' : festival) || 'Programme'
      const key = `${sugKey(day, festival)}::${title.toLowerCase()}`
      if (seenTitle.has(key)) continue
      seenTitle.add(key)
      out.push({
        id: `manual-${m.id || key}`,
        observance_date: day,
        festival,
        title,
        beneficiary: m.beneficiary || null,
        location: m.location || null,
        isManual: true,
      })
    }
    return out
  }, [festivalSel, manualRows])

  /* ── Normalise events to day objects ── */
  const dayEvents = useMemo(() => {
    const map = new Map()
    for (const ev of events) {
      const p = ev.extendedProps || {}
      const day = String(p.date || ev.startStr || ev.start || '').slice(0, 10)
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) continue
      const baseTitle = String(ev.title || 'Untitled Event').replace(/\s*·\s*[^·]+$/, '').trim() || 'Untitled Event'
      const cat = deriveCategory(baseTitle)
      if (!map.has(day)) map.set(day, [])
      map.get(day).push({
        id: ev.id,
        title: baseTitle,
        fullTitle: ev.title,
        date: day,
        startTime: p.startTime || null,
        endTime: p.endTime || null,
        venue: p.venue || null,
        description: p.description || null,
        status: p.status || null,
        priority: p.priority || null,
        ngoName: p.ngoName || null,
        sectorName: p.sectorName || null,
        activities: p.activities || [],
        category: cat,
        meta: CATEGORY_META[cat] || CATEGORY_META.other,
      })
    }
    for (const [day, items] of map.entries()) {
      items.sort((a, b) => String(a.startTime || '').localeCompare(String(b.startTime || '')) || a.title.localeCompare(b.title))
      map.set(day, items)
    }
    return map
  }, [events])

  /* Selected programme chips (from Monthly Planner) */
  const dayPrograms = useMemo(() => {
    const map = new Map()
    for (const s of selectedPrograms) {
      const day = String(s.observance_date || '').slice(0, 10)
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) continue
      if (!map.has(day)) map.set(day, [])
      map.get(day).push(s)
    }
    return map
  }, [selectedPrograms])

  const monthObservances = useMemo(() => {
    return (obs.list || []).filter((o) => {
      const day = String(o.date || '').slice(0, 10)
      return day >= grid.firstYmd && day <= grid.lastYmd
    }).sort((a, b) => String(a.date).localeCompare(String(b.date)))
  }, [obs.list, grid.firstYmd, grid.lastYmd])

  const monthGroups = useMemo(() => {
    const map = new Map()
    for (const o of monthObservances) {
      const day = String(o.date || '').slice(0, 10)
      if (!map.has(day)) map.set(day, [])
      map.get(day).push(o)
    }
    return [...map.entries()]
  }, [monthObservances])

  const monthPrograms = useMemo(() => {
    const map = new Map()
    for (const [day, items] of dayEvents.entries()) {
      if (day < grid.firstYmd || day > grid.lastYmd) continue
      map.set(day, items)
    }
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]))
  }, [dayEvents, grid.firstYmd, grid.lastYmd])

  const monthEventCount = useMemo(() => monthPrograms.reduce((n, [, items]) => n + items.length, 0), [monthPrograms])

  const monthPlannerPrograms = useMemo(() => {
    const map = new Map()
    for (const [day, items] of dayPrograms.entries()) {
      if (day < grid.firstYmd || day > grid.lastYmd) continue
      map.set(day, items)
    }
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]))
  }, [dayPrograms, grid.firstYmd, grid.lastYmd])

  const monthPlannerCount = useMemo(() => monthPlannerPrograms.reduce((n, [, items]) => n + items.length, 0), [monthPlannerPrograms])

  const railDays = useMemo(() => {
    const map = new Map()
    for (const [day, items] of monthPrograms) map.set(day, { day, events: items, programs: [] })
    for (const [day, items] of monthPlannerPrograms) {
      if (!map.has(day)) map.set(day, { day, events: [], programs: [] })
      map.get(day).programs = items
    }
    return [...map.values()].sort((a, b) => a.day.localeCompare(b.day))
  }, [monthPrograms, monthPlannerPrograms])

  /* ── Navigation ── */
  const gotoMonth = (y, m) => {
    const d = new Date(Number(y), Number(m), 1)
    if (Number.isNaN(d.getTime())) return
    setCursor({ y: d.getFullYear(), m: d.getMonth() })
  }
  const navMonth = (delta) => {
    const d = new Date(cursor.y, cursor.m + delta, 1)
    gotoMonth(d.getFullYear(), d.getMonth())
  }
  const goToday = () => gotoMonth(today.getFullYear(), today.getMonth())

  /* ── Create Event modal helpers ── */
  const openCreate = (dateStr = '') => {
    const defaultDate = dateStr || (cursor.y === today.getFullYear() && cursor.m === today.getMonth()
      ? ymd(today)
      : `${cursor.y}-${pad2(cursor.m + 1)}-01`)
    setForm({
      name: '', ngo_id: filterNgo || '', sector_id: '', activities: [],
      date: defaultDate, start_time: '', end_time: '', venue: '', description: '',
      status: 'Draft', priority: 'Medium', category: '',
    })
    setFormSectors([]); setFormActivities([]); setFormError('')
    setCreateOpen(true)
  }

  useEffect(() => {
    if (!createOpen || !form?.ngo_id) { setFormSectors([]); return }
    fetchSectors({ ngo_id: form.ngo_id }).catch(() => []).then((s) => setFormSectors(Array.isArray(s) ? s : []))
    if (!form.sector_id) setFormActivities([])
  }, [createOpen, form?.ngo_id]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!createOpen || !form?.ngo_id || !form?.sector_id) { setFormActivities([]); return }
    fetchActivities({ ngo_id: form.ngo_id, sector_id: form.sector_id }).catch(() => []).then((a) => setFormActivities(Array.isArray(a) ? a : []))
  }, [createOpen, form?.ngo_id, form?.sector_id])

  const onFormChange = (e) => {
    const { name, value } = e.target
    setForm((prev) => {
      const next = { ...prev, [name]: value }
      if (name === 'ngo_id') { next.sector_id = ''; next.activities = [] }
      if (name === 'sector_id') next.activities = []
      return next
    })
  }
  const toggleFormActivity = (id) => {
    setForm((prev) => {
      const set = new Set(prev.activities)
      const key = String(id)
      if (set.has(key)) set.delete(key); else set.add(key)
      return { ...prev, activities: [...set] }
    })
  }

  const submitCreate = async () => {
    setFormError('')
    if (!form.name.trim()) return setFormError('Event name is required')
    if (!form.ngo_id) return setFormError('NGO is required')
    if (!form.sector_id) return setFormError('Sector is required')
    if (!form.activities.length) return setFormError('Select at least one activity')
    if (!form.date) return setFormError('Event date is required')
    if (form.start_time && form.end_time && form.end_time < form.start_time) return setFormError('End time must be after start time')
    setSaving(true)
    try {
      await createEvent({
        name: form.name.trim(),
        ngo_id: form.ngo_id,
        sector_id: Number(form.sector_id),
        activity_ids: form.activities.map(Number),
        date: form.date,
        start_time: form.start_time || null,
        end_time: form.end_time || null,
        venue: form.venue || null,
        description: form.description || null,
        status: form.status,
        priority: form.priority,
        category: form.category || null,
      })
      setCreateOpen(false)
      setLoadKey((k) => k + 1)
      toast('Event created successfully.')
    } catch (err) {
      setFormError(err?.message || 'Could not create the event')
    } finally {
      setSaving(false)
    }
  }

  const removeEvent = async (ev) => {
    if (!window.confirm(`Delete “${ev.title}”?`)) return
    try {
      await deleteEvent(ev.id)
      setDetail(null)
      setLoadKey((k) => k + 1)
      toast('Event deleted.')
    } catch (err) {
      toast(err?.message || 'Could not delete the event')
    }
  }

  /* ── Download calendar as .ics ── */
  const downloadCalendar = () => {
    const esc = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;')
    const dt = (day) => String(day).replace(/-/g, '')
    const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//UCS CRM//Social Panel Calendar//EN']
    const stamp = new Date().toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z'
    for (const [day, items] of monthPrograms) {
      for (const ev of items) {
        lines.push('BEGIN:VEVENT', `UID:ucs-ev-${ev.id}-${dt(day)}@ucs`, `DTSTAMP:${stamp}`)
        if (ev.startTime) {
          const st = String(ev.startTime).slice(0, 5).replace(':', '')
          lines.push(`DTSTART:${dt(day)}T${st}00`)
          if (ev.endTime) lines.push(`DTEND:${dt(day)}T${String(ev.endTime).slice(0, 5).replace(':', '')}00`)
        } else {
          lines.push(`DTSTART;VALUE=DATE:${dt(day)}`, `DTEND;VALUE=DATE:${dt(ymd(addDays(parseYmd(day), 1)))}`)
        }
        lines.push(`SUMMARY:${esc(ev.title)}`)
        if (ev.venue) lines.push(`LOCATION:${esc(ev.venue)}`)
        if (ev.description) lines.push(`DESCRIPTION:${esc(ev.description)}`)
        lines.push('END:VEVENT')
      }
    }
    for (const o of monthObservances) {
      const day = String(o.date || '').slice(0, 10)
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) continue
      lines.push('BEGIN:VEVENT', `UID:ucs-obs-${dt(day)}-${esc(String(o.name || '').replace(/[^a-z0-9]/gi, '')).slice(0, 20)}@ucs`, `DTSTAMP:${stamp}`)
      lines.push(`DTSTART;VALUE=DATE:${dt(day)}`, `DTEND;VALUE=DATE:${dt(ymd(addDays(parseYmd(day), 1)))}`)
      lines.push(`SUMMARY:${esc(o.name)}`)
      lines.push('END:VEVENT')
    }
    lines.push('END:VCALENDAR')
    const blob = new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `social-calendar-${cursor.y}-${pad2(cursor.m + 1)}.ics`
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
  }

  /* ── Week view days ── */
  const weekDays = useMemo(() => {
    const inThisMonth = cursor.y === today.getFullYear() && cursor.m === today.getMonth()
    const anchor = inThisMonth ? today : new Date(cursor.y, cursor.m, 1)
    const start = addDays(anchor, -anchor.getDay())
    return Array.from({ length: 7 }, (_, i) => addDays(start, i))
  }, [cursor.y, cursor.m, today])

  const listDays = useMemo(() => {
    const out = []
    for (const d of grid.days) {
      const day = ymd(d)
      if (day < grid.firstYmd || day > grid.lastYmd) continue
      const evs = dayEvents.get(day) || []
      const progs = dayPrograms.get(day) || []
      const obss = showObs ? (obs.byDate[day] || []) : []
      if (evs.length || progs.length || obss.length) out.push({ day, date: d, evs, progs, obss })
    }
    return out
  }, [grid, dayEvents, dayPrograms, obs.byDate, showObs])

  const currentMonthObs = monthObservances.length

  const renderDayChips = (day, date, compact = false) => {
    const evs = dayEvents.get(day) || []
    const progs = dayPrograms.get(day) || []
    const obss = showObs ? (obs.byDate[day] || []) : []
    const pills = []
    for (const ev of evs.slice(0, compact ? 2 : 3)) {
      pills.push(
        <button key={`ev-${ev.id}`} type="button" className="sc-chip sc-chip-event" style={{ background: ev.meta.bg, color: ev.meta.color }}
          title={`${ev.title}${ev.ngoName ? ` · ${ev.ngoName}` : ''}${ev.venue ? ` · ${ev.venue}` : ''}`}
          onClick={(e) => { e.stopPropagation(); setDetail(ev) }}>
          {ev.title}
        </button>,
      )
    }
    for (const s of progs.slice(0, compact ? 1 : 2)) {
      pills.push(
        <span key={`fp-${s.id}`} className="sc-chip sc-chip-program" title={`${s.festival || ''} · ${programTitle(s)}`}>
          {programTitle(s)}
        </span>,
      )
    }
    for (const o of obss.slice(0, compact ? 2 : 3)) {
      const m = obsMeta(o)
      pills.push(
        <span key={`obs-${day}-${o.name}`} className="sc-chip sc-chip-obs" style={{ background: m.bg, color: m.color }} title={`${o.name}${o.note ? ` — ${o.note}` : ''}`}>
          {o.name}
        </span>,
      )
    }
    const total = evs.length + progs.length + obss.length
    const shown = (compact ? Math.min(evs.length, 2) + Math.min(progs.length, 1) + Math.min(obss.length, 2) : Math.min(evs.length, 3) + Math.min(progs.length, 2) + Math.min(obss.length, 3))
    const extra = Math.max(0, total - shown)
    return (
      <>
        {pills}
        {extra > 0 && <span className="sc-chip sc-chip-more">+{extra} more</span>}
      </>
    )
  }

  return (
    <div className="social-calendar">
      {notice && <div className="sc-toast">{notice}</div>}

      {/* Controls & filter card */}
      <section className="sc-card sc-controls" aria-label="Calendar Controls and Filters">
        <div className="sc-controls-row">
          <div className="sc-controls-left">
            <div className="sc-segmented" role="group" aria-label="Important days scope">
              {[['all', 'Worldwide + India'], ['worldwide', 'Worldwide only'], ['india', 'India only']].map(([value, label]) => (
                <button key={value} type="button" className={`sc-seg-btn${scope === value ? ' is-active' : ''}`} onClick={() => setScope(value)}>
                  {label}
                </button>
              ))}
            </div>
            <div className="sc-month-pickers">
              <select aria-label="NGO" className="sc-pill-select sc-select" value={filterNgo} onChange={(e) => setFilterNgo(e.target.value)}>
                <option value="">All NGOs</option>
                {ngos.map((n) => <option key={n.id} value={n.id}>{n.name || n.code}</option>)}
              </select>
              <select aria-label="Year" className="sc-pill-select sc-mono-select" value={cursor.y} onChange={(e) => gotoMonth(e.target.value, cursor.m)}>
                {yearOptions.map((y) => <option key={y} value={y}>{y}</option>)}
              </select>
            </div>
          </div>

          <div className="sc-controls-right">
            <button type="button" className="sc-btn sc-btn-secondary" onClick={downloadCalendar}>
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
              <span>Download Calendar</span>
            </button>
            <button
              type="button"
              role="switch"
              aria-checked={showObs}
              className={`sc-switch-btn${showObs ? ' is-on' : ''}`}
              onClick={() => setShowObs((v) => !v)}
            >
              <span className="sc-switch-track"><span className="sc-switch-thumb" /></span>
              <span>Show important days</span>
            </button>
          </div>
        </div>

        <div className="sc-legend">
          <span className="sc-label sc-legend-title">Legend</span>
          {Object.entries(CATEGORY_META).filter(([k]) => k !== 'festival').map(([k, m]) => (
            <span key={k} className="sc-legend-chip" style={{ background: m.bg, color: m.color }}>
              <span className="sc-legend-dot" style={{ background: m.dot }} />
              {m.label}
            </span>
          ))}
        </div>
      </section>

      {obsError && <div className="sc-warn">{obsError}</div>}

      {/* Main workspace grid */}
      <div className="sc-workspace">
        <section className="sc-card sc-calendar-card" aria-label={`${MONTHS[cursor.m]} ${cursor.y} Schedule`}>
          <div className="sc-cal-toolbar">
            <div className="sc-cal-nav">
              <button type="button" className="sc-round-btn" aria-label="Previous month" onClick={() => navMonth(-1)}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 18 9 12 15 6"/></svg>
              </button>
              <button type="button" className="sc-round-btn" aria-label="Next month" onClick={() => navMonth(1)}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 18 15 12 9 6"/></svg>
              </button>
              <button type="button" className="sc-today-btn" onClick={goToday}>Today</button>
            </div>

            <h2 className="sc-cal-month">{MONTHS[cursor.m]} {cursor.y}</h2>

            <div className="sc-segmented" role="group" aria-label="Calendar view mode">
              {[['month', 'Month'], ['week', 'Week'], ['list', 'List']].map(([value, label]) => (
                <button key={value} type="button" className={`sc-seg-btn sc-seg-sm${view === value ? ' is-active' : ''}`} onClick={() => setView(value)}>
                  {label}
                </button>
              ))}
            </div>
          </div>

          {loading && <div className="sc-loading">Loading calendar…</div>}

          {view === 'month' && (
            <div className="sc-month-wrap">
              <div className="sc-weekdays">
                {WEEKDAYS.map((d) => <span key={d}>{d}</span>)}
              </div>
              <div className="sc-month-grid">
                {grid.days.map((d) => {
                  const day = ymd(d)
                  const inMonth = d.getMonth() === cursor.m
                  const isToday = sameDay(d, today)
                  const hasAny = (dayEvents.get(day)?.length || 0) + (dayPrograms.get(day)?.length || 0) + ((showObs && obs.byDate[day]?.length) || 0) > 0
                  return (
                    <div
                      key={day}
                      className={`sc-day-tile${inMonth ? '' : ' is-outside'}${isToday ? ' is-today' : ''}`}
                      onClick={() => openCreate(day)}
                      title={`Click to add an event on ${ymdToLabel(day)}`}
                    >
                      <div className="sc-day-head">
                        {isToday
                          ? <span className="sc-day-num-today">{d.getDate()}</span>
                          : <span className="sc-day-num">{d.getDate()}</span>}
                        {isToday && <span className="sc-today-label">Today</span>}
                      </div>
                      {hasAny && <div className="sc-day-chips">{renderDayChips(day, d, true)}</div>}
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          {view === 'week' && (
            <div className="sc-week-grid">
              {weekDays.map((d) => {
                const day = ymd(d)
                const isToday = sameDay(d, today)
                return (
                  <div key={day} className={`sc-week-col${isToday ? ' is-today' : ''}`} onClick={() => openCreate(day)}>
                    <div className="sc-week-head">
                      <span className="sc-week-dow">{WEEKDAYS[d.getDay()]}</span>
                      <span className="sc-week-date">{d.getDate()}</span>
                    </div>
                    <div className="sc-day-chips">{renderDayChips(day, d, false)}</div>
                  </div>
                )
              })}
            </div>
          )}

          {view === 'list' && (
            <div className="sc-list-view">
              {listDays.length === 0 && (
                <div className="sc-empty-note">No events or important days in {MONTHS[cursor.m]} {cursor.y}.</div>
              )}
              {listDays.map(({ day, date, evs, progs, obss }) => (
                <div key={day} className="sc-list-day">
                  <div className="sc-list-day-head">
                    <span>{ymdToLabel(day)}</span>
                    <span>{date.toLocaleDateString('en-US', { weekday: 'long' })}</span>
                  </div>
                  <div className="sc-list-day-body">
                    {evs.map((ev) => (
                      <button key={`le-${ev.id}`} type="button" className="sc-list-row" onClick={() => setDetail(ev)}>
                        <span className="sc-list-time">{ev.startTime ? String(ev.startTime).slice(0, 5) : 'all-day'}</span>
                        <span className="sc-list-dot" style={{ background: ev.meta.dot }} />
                        <span className="sc-list-main">
                          <span className="sc-list-title">{ev.title}</span>
                          <span className="sc-list-sub">{[ev.ngoName, ev.sectorName, ev.venue].filter(Boolean).join(' · ')}</span>
                        </span>
                        <span className="sc-list-tag" style={{ background: ev.meta.bg, color: ev.meta.color }}>{ev.meta.label}</span>
                      </button>
                    ))}
                    {progs.map((s) => (
                      <div key={`lp-${s.id}`} className="sc-list-row sc-list-row-static">
                        <span className="sc-list-time">all-day</span>
                        <span className="sc-list-dot" style={{ background: '#2563eb' }} />
                        <span className="sc-list-main">
                          <span className="sc-list-title">{programTitle(s)}</span>
                          <span className="sc-list-sub">{[s.festival && !String(s.festival).startsWith('+') ? s.festival : null, s.beneficiary, s.activity_name].filter(Boolean).join(' · ')}</span>
                        </span>
                        <span className="sc-list-tag sc-list-tag-program">Planner Programme</span>
                      </div>
                    ))}
                    {obss.map((o) => {
                      const m = obsMeta(o)
                      return (
                        <div key={`lo-${o.name}`} className="sc-list-row sc-list-row-static">
                          <span className="sc-list-time">all-day</span>
                          <span className="sc-list-dot" style={{ background: m.dot }} />
                          <span className="sc-list-main">
                            <span className="sc-list-title">{o.name}</span>
                            <span className="sc-list-sub">{[obsScopeLabel(o), o.kind].filter(Boolean).join(' · ')}</span>
                          </span>
                          <span className="sc-list-tag" style={{ background: m.bg, color: m.color }}>{m.label}</span>
                        </div>
                      )
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Right context rail */}
        <aside className="sc-rail" aria-label="Programmes and Important Days">
          <article className="sc-card sc-rail-card">
            <header className="sc-rail-head">
              <div>
                <h3>Programmes</h3>
                <p>{MONTHS[cursor.m]} {cursor.y}</p>
              </div>
              <button type="button" className="sc-add-btn" onClick={() => openCreate()}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
                Add
              </button>
            </header>
            {railDays.length === 0 ? (
              <div className="sc-rail-empty">
                <div className="sc-rail-empty-title">Nothing planned in {MONTHS[cursor.m]} yet</div>
                <p>No programmes scheduled this month. Click a day on the grid, or use + Add to create one.</p>
              </div>
            ) : (
              <div className="sc-rail-list sc-no-scrollbar">
                <div className="sc-rail-count">{(monthEventCount + monthPlannerCount)} programme{(monthEventCount + monthPlannerCount) === 1 ? '' : 's'} across {railDays.length} day{railDays.length === 1 ? '' : 's'}</div>
                {railDays.map(({ day, events: dayEvs, programs: dayProgs }) => (
                  <div key={day} className="sc-rail-day">
                    <div className="sc-rail-date">{ymdToLabel(day, true)}</div>
                    {dayEvs.map((ev) => (
                      <button key={ev.id} type="button" className="sc-programme-row" onClick={() => setDetail(ev)}>
                        <span className="sc-programme-title">{ev.title}</span>
                        <span className="sc-programme-sub">{[ev.ngoName, ev.startTime ? String(ev.startTime).slice(0, 5) : null].filter(Boolean).join(' · ')}</span>
                      </button>
                    ))}
                    {dayProgs.map((s) => (
                      <div key={`rp-${s.id}`} className="sc-programme-row sc-programme-row-static">
                        <span className="sc-programme-title">{programTitle(s)}</span>
                        <span className="sc-programme-sub">{[s.festival && !String(s.festival).startsWith('+') ? s.festival : null, s.beneficiary, s.location].filter(Boolean).join(' · ') || 'Planner Programme'}</span>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </article>

          <article className="sc-card sc-rail-card">
            <header className="sc-rail-head">
              <div>
                <h3>Important Days</h3>
                <p>Verified dates · lunar dates flagged</p>
              </div>
              <span className="sc-pill-primary">{obsLoading ? '…' : `${currentMonthObs} total`}</span>
            </header>
            {obsError && <div className="sc-rail-error">{obsError}</div>}
            {!obsLoading && monthGroups.length === 0 && (
              <div className="sc-rail-empty"><p>No important days in {MONTHS[cursor.m]} {cursor.y} for this scope.</p></div>
            )}
            <div className="sc-important-list sc-no-scrollbar">
              {monthGroups.map(([date, items]) => (
                <div key={date} className="sc-important-day">
                  <div className="sc-rail-date">{ymdToLabel(date)}</div>
                  {items.map((o) => (
                    <div key={`${date}-${o.name}`} className="sc-important-row">
                      <span className="sc-important-name">{o.name}</span>
                      <span className="sc-badge-blue">{obsScopeLabel(o)}</span>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </article>
        </aside>
      </div>

      {/* Create Event modal */}
      {createOpen && form && (
        <Modal title="Create Event" onClose={() => { if (!saving) setCreateOpen(false) }}>
          {formError && <div className="sc-form-error">{formError}</div>}
          <div className="sc-form-grid">
            <label className="sc-form-field sc-span-2">
              <span className="sc-label">Event Name *</span>
              <input className={inputCls} name="name" value={form.name} onChange={onFormChange} placeholder="e.g. Diwali Campaign Reel" />
            </label>
            <label className="sc-form-field">
              <span className="sc-label">NGO *</span>
              <select className={`${selectCls} sc-rounded-md`} name="ngo_id" value={form.ngo_id} onChange={onFormChange}>
                <option value="">Select NGO</option>
                {ngos.map((n) => <option key={n.id} value={n.id}>{n.name || n.code}</option>)}
              </select>
            </label>
            <label className="sc-form-field">
              <span className="sc-label">Sector *</span>
              <select className={`${selectCls} sc-rounded-md`} name="sector_id" value={form.sector_id} onChange={onFormChange} disabled={!form.ngo_id}>
                <option value="">{form.ngo_id ? 'Select sector' : 'Select NGO first'}</option>
                {formSectors.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </label>
            <div className="sc-form-field sc-span-2">
              <span className="sc-label">Activities *</span>
              {!form.sector_id ? (
                <div className="sc-form-hint">Select a sector first to load its activities.</div>
              ) : formActivities.length === 0 ? (
                <div className="sc-form-hint">No activities under this NGO + sector yet.</div>
              ) : (
                <div className="sc-activity-grid">
                  {formActivities.map((a) => {
                    const on = form.activities.includes(String(a.id))
                    return (
                      <label key={a.id} className={`sc-activity-opt${on ? ' is-on' : ''}`}>
                        <input type="checkbox" checked={on} onChange={() => toggleFormActivity(a.id)} />
                        <span>{a.name}</span>
                      </label>
                    )
                  })}
                </div>
              )}
            </div>
            <label className="sc-form-field">
              <span className="sc-label">Date *</span>
              <input className={inputCls} type="date" name="date" value={form.date} onChange={onFormChange} />
            </label>
            <div className="sc-form-field">
              <span className="sc-label">Time (optional)</span>
              <div className="sc-time-row">
                <input className={inputCls} type="time" name="start_time" value={form.start_time} onChange={onFormChange} />
                <span>to</span>
                <input className={inputCls} type="time" name="end_time" value={form.end_time} onChange={onFormChange} />
              </div>
            </div>
            <label className="sc-form-field">
              <span className="sc-label">Status</span>
              <select className={`${selectCls} sc-rounded-md`} name="status" value={form.status} onChange={onFormChange}>
                {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </label>
            <label className="sc-form-field">
              <span className="sc-label">Priority</span>
              <select className={`${selectCls} sc-rounded-md`} name="priority" value={form.priority} onChange={onFormChange}>
                {PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
              </select>
            </label>
            <label className="sc-form-field sc-span-2">
              <span className="sc-label">Venue</span>
              <input className={inputCls} name="venue" value={form.venue} onChange={onFormChange} placeholder="Venue / location" />
            </label>
            <label className="sc-form-field sc-span-2">
              <span className="sc-label">Description</span>
              <textarea className={`${inputCls} sc-textarea`} name="description" value={form.description} onChange={onFormChange} rows={3} placeholder="Short note about this event" />
            </label>
          </div>
          <div className="sc-modal-footer">
            <button type="button" className="sc-btn sc-btn-secondary" onClick={() => setCreateOpen(false)} disabled={saving}>Cancel</button>
            <button type="button" className="sc-btn sc-btn-primary" onClick={submitCreate} disabled={saving}>{saving ? 'Saving…' : 'Create Event'}</button>
          </div>
        </Modal>
      )}

      {/* Event detail modal */}
      {detail && (
        <Modal title={detail.title} width={560} onClose={() => setDetail(null)}>
          <div className="sc-detail-grid">
            <div><span className="sc-label">Date</span><div>{ymdToLabel(detail.date)}</div></div>
            <div><span className="sc-label">Time</span><div>{detail.startTime ? `${String(detail.startTime).slice(0, 5)}${detail.endTime ? ` – ${String(detail.endTime).slice(0, 5)}` : ''}` : 'All day'}</div></div>
            <div><span className="sc-label">NGO</span><div>{detail.ngoName || '—'}</div></div>
            <div><span className="sc-label">Sector</span><div>{detail.sectorName || '—'}</div></div>
            <div><span className="sc-label">Status</span><div>{detail.status || '—'}</div></div>
            <div><span className="sc-label">Priority</span><div>{detail.priority || '—'}</div></div>
            <div><span className="sc-label">Venue</span><div>{detail.venue || '—'}</div></div>
            <div><span className="sc-label">Category</span><div>{detail.meta?.label || '—'}</div></div>
            {detail.activities?.length > 0 && (
              <div className="sc-span-2"><span className="sc-label">Activities</span><div>{detail.activities.map((a) => a.name || a).join(', ')}</div></div>
            )}
            {detail.description && (
              <div className="sc-span-2"><span className="sc-label">Description</span><div className="sc-detail-desc">{detail.description}</div></div>
            )}
          </div>
          <div className="sc-modal-footer">
            <button type="button" className="sc-btn sc-btn-danger" onClick={() => removeEvent(detail)}>Delete Event</button>
            <button type="button" className="sc-btn sc-btn-secondary" onClick={() => setDetail(null)}>Close</button>
          </div>
        </Modal>
      )}
    </div>
  )
}
