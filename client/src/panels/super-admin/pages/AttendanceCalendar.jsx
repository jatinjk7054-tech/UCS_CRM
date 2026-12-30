import { useState, useEffect, useRef } from 'react'
import { api } from '../api/auth'
import { ChevronLeft, ChevronRight } from 'lucide-react'

// Status -> colour mapping (UFS super-admin blue mockup)
const STATUS_STYLES = {
  present:    { bg: 'rgba(224, 242, 254, 0.55)', border: 'rgba(2, 132, 199, 0.3)', text: '#075985', label: 'Present' },
  absent:     { bg: '#fee2e2', border: '#fca5a5', text: '#991b1b', label: 'Absent' },
  leave:      { bg: '#eff6ff', border: '#bfdbfe', text: '#1d4ed8', label: 'Leave' },
  late:       { bg: 'rgba(254, 243, 199, 0.5)', border: 'rgba(180, 83, 9, 0.35)', text: '#78350f', label: 'Late' },
  'half-day': { bg: '#f1f5f9', border: '#cbd5e1', text: '#475569', label: 'Half-day' },
  holiday:    { bg: '#f8fafc', border: '#e2e8f0', text: '#64748b', label: 'Holiday' },
}

// Single source for the legend, in the mockup order.
const LEGEND = ['present', 'absent', 'leave', 'late', 'half-day', 'holiday']
  .map(k => ({ key: k, ...STATUS_STYLES[k] }))

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

const STATUS_OPTIONS = [
  { value: 'present', label: 'Present' },
  { value: 'late', label: 'Late' },
  { value: 'half-day', label: 'Half-day' },
  { value: 'leave', label: 'Leave' },
  { value: 'absent', label: 'Absent' },
]

const IST_OFFSET = 5.5 * 60 * 60 * 1000
const pad2 = (n) => String(n).padStart(2, '0')

// ISO timestamp -> HH:mm in IST (backend stores IST wall-clock time in UTC fields)
const toTimeInput = (iso) => {
  if (!iso) return ''
  const d = new Date(iso)
  if (isNaN(d.getTime())) return ''
  const ist = new Date(d.getTime() + IST_OFFSET)
  return `${pad2(ist.getUTCHours())}:${pad2(ist.getUTCMinutes())}`
}

// Date (YYYY-MM-DD) + "HH:mm" (IST) -> ISO timestamp (inverse of toTimeInput)
const toIsoTimestamp = (dateStr, time) => {
  if (!time) return null
  const [hh, mm] = time.split(':').map(Number)
  const [y, m, d] = dateStr.split('-').map(Number)
  const ms = Date.UTC(y, m - 1, d) - IST_OFFSET + ((hh * 60 + mm) * 60000)
  return new Date(ms).toISOString()
}

// "HH:mm" -> "09:54 AM" (used by the wheel picker readouts)
const toTime12 = (t) => {
  if (!t) return '--:--'
  const [h, m] = t.split(':').map(Number)
  if (!Number.isFinite(h) || !Number.isFinite(m)) return '--:--'
  const ampm = h >= 12 ? 'PM' : 'AM'
  const h12 = h % 12 || 12
  return `${pad2(h12)}:${pad2(m)} ${ampm}`
}

const shiftDate = (dateStr, delta) => {
  const [y, m, d] = dateStr.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d + delta))
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`
}
const shortDateLabel = (dateStr) => {
  const [y, m, d] = dateStr.split('-').map(Number)
  const dt = new Date(y, m - 1, d)
  return `${DAY_SHORT[dt.getDay()]} ${pad2(d)} ${MONTHS_SHORT[m - 1]}`
}
const longDateLabel = (dateStr) => {
  const [y, m, d] = dateStr.split('-').map(Number)
  const dt = new Date(y, m - 1, d)
  return `${d} ${MONTHS[m - 1]} ${y} · ${DAY_NAMES[dt.getDay()]}`
}

const HOUR_OPTIONS = Array.from({ length: 12 }, (_, i) => pad2(i + 1))
const MIN_OPTIONS = Array.from({ length: 60 }, (_, i) => pad2(i))
const AMPM_OPTIONS = ['AM', 'PM']

function WheelColumn({ label, options, value, onChange, render, className = '' }) {
  const colRef = useRef(null)
  useEffect(() => {
    const col = colRef.current
    const el = col?.querySelector('.vd-wheel-opt.is-active')
    if (col && el) {
      // Centre the active option inside the wheel without scrolling the page.
      col.scrollTop = (el.offsetTop - col.offsetTop) - (col.clientHeight - el.offsetHeight) / 2
    }
  }, [value, options.length])
  return (
    <div className={`vd-wheel-col ${className}`} role="listbox" aria-label={label} ref={colRef}>
      {options.map(opt => (
        <button
          type="button"
          key={opt}
          role="option"
          aria-selected={opt === value}
          className={`vd-wheel-opt${opt === value ? ' is-active' : ''}`}
          onClick={() => onChange(opt)}
        >
          {render ? render(opt) : opt}
        </button>
      ))}
    </div>
  )
}

export default function AttendanceCalendar({ workerId, worker }) {
  const today = new Date()
  const [month, setMonth] = useState(today.getMonth())
  const [year, setYear] = useState(today.getFullYear())
  const [records, setRecords] = useState({}) // { 'YYYY-MM-DD': { status } }
  const [selectedDate, setSelectedDate] = useState(null)
  const [draft, setDraft] = useState(null)
  const [activeField, setActiveField] = useState('in') // 'in' | 'out' — wheel target
  const [saving, setSaving] = useState(false)
  const [panelErr, setPanelErr] = useState('')
  const [officeStart, setOfficeStart] = useState(null) // { hour, minute }

  const dateKey = (d) => `${year}-${pad2(month + 1)}-${pad2(d)}`
  const todayKey = `${today.getFullYear()}-${pad2(today.getMonth() + 1)}-${pad2(today.getDate())}`

  // Effective office start for this worker: personal shift overrides global setting.
  const getEffectiveOfficeStart = () => {
    if (worker?.shift_start_time) {
      const [h, m] = worker.shift_start_time.split(':').map(Number)
      return { hour: h || 10, minute: m || 0 }
    }
    if (officeStart) return officeStart
    return { hour: 10, minute: 0 }
  }

  // Late minutes from an IST "HH:mm" punch-in string, clamped at 0.
  const calcLateMin = (timeStr) => {
    if (!timeStr) return 0
    const [hh, mm] = timeStr.split(':').map(Number)
    if (isNaN(hh) || isNaN(mm)) return 0
    const start = getEffectiveOfficeStart()
    const punchMin = hh * 60 + mm
    const startMin = start.hour * 60 + start.minute
    return Math.max(0, punchMin - startMin)
  }

  useEffect(() => {
    api('/settings').then((settings) => {
      if (settings && settings.office_start_time) {
        const [h, m] = String(settings.office_start_time).split(':').map(Number)
        setOfficeStart({ hour: h || 10, minute: m || 0 })
      }
    }).catch(() => {})
  }, [])

  const load = () => {
    const mm = pad2(month + 1)
    const monthKey = `${year}-${mm}`
    Promise.all([
      api(`/attendance/worker/${workerId}?month=${monthKey}`).catch(() => []),
      // Only holidays are still consumed here (they paint a day cell); the
      // events/birthdays payloads are no longer surfaced in this view.
      api(`/calendar?year=${year}&month=${mm}`).catch(() => ({ holidays: [] })),
    ]).then(([attList, calData]) => {
      const map = {}
      ;(attList || []).forEach(r => { map[r.date] = r })
      ;(calData.holidays || []).forEach(h => {
        const existing = map[h.date]
        // A declared holiday wins over a stale absent/leave row. A real punch
        // on that date (present/late/half-day) still wins.
        if (!existing || existing.status === 'absent' || existing.status === 'leave') {
          map[h.date] = { ...(existing || {}), date: h.date, status: 'holiday' }
        }
      })
      setRecords(map)
    }).catch(() => { setRecords({}) })
  }
  useEffect(load, [workerId, month, year]) // eslint-disable-line react-hooks/exhaustive-deps

  const daysInMonth = new Date(year, month + 1, 0).getDate()
  const firstDay = new Date(year, month, 1).getDay() // 0 = Sunday

  const prevMonth = () => {
    if (month === 0) { setMonth(11); setYear(y => y - 1) } else setMonth(m => m - 1)
  }
  const nextMonth = () => {
    if (month === 11) { setMonth(0); setYear(y => y + 1) } else setMonth(m => m + 1)
  }

  const draftFromRecord = (rec) => ({
    status: rec && rec.status && rec.status !== 'holiday' ? rec.status : 'present',
    punchIn: toTimeInput(rec && rec.punch_in_time),
    punchOut: toTimeInput(rec && rec.punch_out_time),
    lateMinutes: rec && rec.late_minutes != null ? String(rec.late_minutes) : '0',
    id: rec && rec.id ? rec.id : null,
  })

  const openDay = (dateStr, active = 'in') => {
    const rec = records[dateStr]
    setSelectedDate(dateStr)
    setActiveField(active)
    setPanelErr('')
    setDraft(draftFromRecord(rec))
  }

  const closePanel = () => {
    setSelectedDate(null)
    setDraft(null)
    setPanelErr('')
  }

  // Edit Today: jump the view to the current month (fetching its records when
  // needed) and open today's cell straight away.
  const editToday = async () => {
    const now = new Date()
    const y = now.getFullYear()
    const m = now.getMonth()
    const key = `${y}-${pad2(m + 1)}-${pad2(now.getDate())}`
    setMonth(m)
    setYear(y)
    let rec = null
    try {
      const attList = await api(`/attendance/worker/${workerId}?month=${y}-${pad2(m + 1)}`)
      rec = (attList || []).find(r => r.date === key) || null
    } catch { /* keep empty record — the day can still be created */ }
    setSelectedDate(key)
    setActiveField('in')
    setPanelErr('')
    setDraft(draftFromRecord(rec))
  }

  // The editor opens as a modal, so Escape dismisses it like the app's other
  // dialogs. Blocked while a save is in flight so a stray keypress can't drop
  // the user's edits mid-request.
  useEffect(() => {
    if (!selectedDate) return undefined
    const onKey = (e) => { if (e.key === 'Escape' && !saving) closePanel() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- closePanel only uses stable setters
  }, [selectedDate, saving])

  const handleSave = async () => {
    if (!selectedDate || !draft) return
    setSaving(true)
    setPanelErr('')
    const body = {
      status: draft.status,
      punch_in_time: toIsoTimestamp(selectedDate, draft.punchIn),
      punch_out_time: toIsoTimestamp(selectedDate, draft.punchOut),
      late_minutes: parseInt(draft.lateMinutes || '0', 10) || 0,
    }
    try {
      if (draft.id) {
        await api(`/attendance/${draft.id}`, { method: 'PUT', body: JSON.stringify(body) })
      } else {
        await api('/attendance', { method: 'POST', body: JSON.stringify({ worker_id: workerId, date: selectedDate, ...body }) })
      }
      closePanel()
      load()
    } catch (e) {
      setPanelErr(e.message)
    } finally {
      setSaving(false)
    }
  }

  // ── Wheel picker handlers ────────────────────────────────────────────────
  const activeTime = draft ? (activeField === 'in' ? draft.punchIn : draft.punchOut) : ''
  const parsed = (() => {
    if (!activeTime) return { h24: 10, m: 0 }
    const [h, m] = activeTime.split(':').map(Number)
    if (!Number.isFinite(h) || !Number.isFinite(m)) return { h24: 10, m: 0 }
    return { h24: h, m }
  })()
  const wheelAmpm = parsed.h24 >= 12 ? 'PM' : 'AM'
  const wheelHour = pad2(parsed.h24 % 12 || 12)
  const wheelMin = pad2(parsed.m)

  const setActiveTime = (h24, minute) => {
    if (!draft) return
    const v = `${pad2(h24)}:${pad2(minute)}`
    if (activeField === 'in') {
      setDraft(d => ({ ...d, punchIn: v, lateMinutes: String(calcLateMin(v)) }))
    } else {
      setDraft(d => ({ ...d, punchOut: v }))
    }
  }
  const pickHour = (h12Str) => {
    const h12 = Number(h12Str) || 12
    const h24 = (h12 % 12) + (wheelAmpm === 'PM' ? 12 : 0)
    setActiveTime(h24, parsed.m)
  }
  const pickMinute = (minStr) => setActiveTime(parsed.h24, Number(minStr) || 0)
  const pickAmpm = (ap) => {
    let h24 = parsed.h24 % 12
    if (ap === 'PM') h24 += 12
    setActiveTime(h24, parsed.m)
  }

  const dateOptions = draft
    ? Array.from({ length: 7 }, (_, i) => shiftDate(selectedDate, i - 3))
    : []

  const cells = []
  for (let i = 0; i < firstDay; i++) cells.push(null)
  for (let d = 1; d <= daysInMonth; d++) cells.push(d)

  return (
    <article className="vd-card vd-cal-card">
      <div className="vd-cal-head">
        <div className="vd-cal-title">
          <span className="vd-icon-tile">
            <span className="material-symbols-outlined" aria-hidden="true">calendar_month</span>
          </span>
          <div className="vd-cal-title-copy">
            <h2>Attendance Calendar</h2>
            <span className="vd-cal-sub">Click any day to adjust punch times</span>
          </div>
        </div>
        <div className="vd-cal-tools">
          <button type="button" className="vd-edit-today-btn" onClick={editToday}>
            <span className="material-symbols-outlined" aria-hidden="true">schedule</span>
            <span>Edit Today</span>
          </button>
          <div className="vd-cal-nav">
            <button type="button" className="vd-cal-navbtn" onClick={prevMonth} aria-label="Previous month">
              <ChevronLeft size={16} />
            </button>
            <span className="vd-cal-month">{MONTHS[month]} {year}</span>
            <button type="button" className="vd-cal-navbtn" onClick={nextMonth} aria-label="Next month">
              <ChevronRight size={16} />
            </button>
          </div>
        </div>
      </div>

      <div>
        <div className="vd-cal-weekdays">
          {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d, i) => (
            <span key={i}>{d}</span>
          ))}
        </div>
        <div className="vd-cal-grid">
          {cells.map((d, i) => {
            if (d === null) return <div key={`e${i}`} className="vd-cal-empty" />
            const dateStr = dateKey(d)
            const rec = records[dateStr]
            const style = rec ? STATUS_STYLES[rec.status] : null
            const selected = selectedDate === dateStr
            const isToday = dateStr === todayKey
            const a11yLabel = `${d} ${MONTHS[month]} ${year}, ${style ? style.label : 'no record'}`
            const cls = `vd-cal-day${selected ? ' is-selected' : ''}${style ? ' is-marked' : ''}${isToday ? ' is-today' : ''}`
            const inTime = rec?.punch_in_time ? toTimeInput(rec.punch_in_time) : ''
            const outTime = rec?.punch_out_time ? toTimeInput(rec.punch_out_time) : ''
            const timeText = inTime && outTime ? `${inTime}–${outTime}` : (inTime || outTime)
            return (
              <button
                type="button"
                key={d}
                className={cls}
                title={a11yLabel}
                aria-label={a11yLabel}
                style={style ? { '--cal-bg': style.bg, '--cal-border': style.border, '--cal-text': style.text } : undefined}
                onClick={() => openDay(dateStr)}
              >
                <span className="vd-cal-day-num">{d}</span>
                {timeText && <span className="vd-cal-day-times">{timeText}</span>}
              </button>
            )
          })}
        </div>
      </div>

      <div className="vd-cal-legend">
        {LEGEND.map(item => (
          <span className="vd-cal-legend-item" key={item.key}>
            <span className="vd-cal-swatch" style={{ background: item.bg, borderColor: item.border }} />
            {item.label}
          </span>
        ))}
      </div>

      {selectedDate && draft && (
        <div className="vd-modal-overlay" onClick={() => { if (!saving) closePanel() }}>
          <div
            className="vd-modal"
            role="dialog"
            aria-modal="true"
            aria-label={`Edit attendance for ${longDateLabel(selectedDate)}`}
            onClick={e => e.stopPropagation()}
          >
            <div className="vd-modal-head">
              <div className="vd-modal-head-copy">
                <span className="vd-modal-eyebrow">Edit Attendance</span>
                <h2 className="vd-modal-title">{longDateLabel(selectedDate)}</h2>
              </div>
              <button type="button" className="vd-modal-close" onClick={closePanel} disabled={saving} aria-label="Close">
                <span className="material-symbols-outlined" aria-hidden="true">close</span>
              </button>
            </div>

            <div className="vd-modal-body">
              {panelErr && <div className="vd-modal-err">{panelErr}</div>}

              <div className="vd-edit-row">
                <label className="vd-field">
                  <span className="vd-field-label">Status</span>
                  <select value={draft.status} onChange={e => setDraft({ ...draft, status: e.target.value })}>
                    {STATUS_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                </label>
                <button
                  type="button"
                  className={`vd-time-target${activeField === 'in' ? ' is-active' : ''}`}
                  onClick={() => setActiveField('in')}
                  aria-pressed={activeField === 'in'}
                >
                  <span className="vd-time-target-lbl">Punch In</span>
                  <span className="vd-time-target-val">{toTime12(draft.punchIn)}</span>
                </button>
                <button
                  type="button"
                  className={`vd-time-target${activeField === 'out' ? ' is-active' : ''}`}
                  onClick={() => setActiveField('out')}
                  aria-pressed={activeField === 'out'}
                >
                  <span className="vd-time-target-lbl">Punch Out</span>
                  <span className="vd-time-target-val">{toTime12(draft.punchOut)}</span>
                </button>
              </div>

              <div className="vd-wheel-panel">
                <div className="vd-wheel-panel-head">
                  <span className="vd-wheel-panel-lbl">iPhone date &amp; time wheel</span>
                  <span className="vd-wheel-readout">{shortDateLabel(selectedDate)} · {toTime12(activeTime)}</span>
                </div>
                <div className="vd-wheel-wrap">
                  <div className="vd-wheel-band" aria-hidden="true" />
                  <div className="vd-wheel-grid">
                    <WheelColumn
                      className="is-date"
                      label="Date"
                      options={dateOptions}
                      value={selectedDate}
                      onChange={(d) => { if (d !== selectedDate) openDay(d, activeField) }}
                      render={shortDateLabel}
                    />
                    <WheelColumn className="is-hour" label="Hour" options={HOUR_OPTIONS} value={wheelHour} onChange={pickHour} />
                    <WheelColumn className="is-min" label="Minute" options={MIN_OPTIONS} value={wheelMin} onChange={pickMinute} />
                    <WheelColumn className="is-ampm" label="AM or PM" options={AMPM_OPTIONS} value={wheelAmpm} onChange={pickAmpm} />
                  </div>
                </div>
              </div>

              <div className="vd-quick-row">
                <div className="vd-quick-left">
                  <button type="button" className="vd-quick-btn" onClick={() => setDraft({ ...draft, status: 'half-day' })}>
                    Set Half-day
                  </button>
                  <button type="button" className="vd-quick-btn is-blue" onClick={() => setDraft({ ...draft, status: 'present' })}>
                    Remove Half-day
                  </button>
                </div>
                <button type="button" className="vd-quick-clear" onClick={() => setDraft({ ...draft, punchIn: '', punchOut: '', lateMinutes: '0' })}>
                  Clear
                </button>
              </div>

              <div className="vd-modal-foot">
                <button type="button" className="vd-btn" onClick={closePanel} disabled={saving}>Cancel</button>
                <button type="button" className="vd-btn is-primary" onClick={handleSave} disabled={saving}>
                  {saving ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </article>
  )
}
