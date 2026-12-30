import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ResponsiveContainer, ComposedChart, Bar, Line, XAxis, YAxis, Tooltip, CartesianGrid,
} from 'recharts'
import {
  AlertTriangle, CheckCheck, Clock, Download, Eye, Mail, MessageCircle, RefreshCw, Send, ShieldAlert, Users,
} from 'lucide-react'
import { fetchSocialWhatsAppEmployeeReport, fetchSocialEmailEmployeeReport } from '../../../api/socialEmployeeReport'
import './socialLeads.css'
import './socialEmployeeReport.css'

const PRESETS = [
  { id: 'today', label: 'Today' },
  { id: 'yesterday', label: 'Yesterday' },
  { id: '7d', label: 'Last 7 days' },
  { id: '30d', label: 'Last 30 days' },
  { id: 'month', label: 'This month' },
]
const SOURCE_LABEL = { template: 'Bulk / Template', direct: 'Direct Chat' }
const SOURCE_OPTIONS = [
  { value: 'all', label: 'All sources' },
  { value: 'template', label: 'Bulk / Template' },
  { value: 'direct', label: 'Direct Chat' },
]
const PAGE_SIZE = 15
const MAX_RANGE_DAYS = 366

const num = (value) => Number(value || 0).toLocaleString('en-IN')
const safe = (value) => (Number.isFinite(Number(value)) ? Number(value) : 0)
const pct = (part, total) => (safe(total) > 0 ? `${Math.round((safe(part) / safe(total)) * 1000) / 10}%` : '0%')
const initialsOf = (name) => String(name || '')
  .trim()
  .split(/\s+/)
  .filter(Boolean)
  .slice(0, 2)
  .map((part) => part[0])
  .join('')
  .toUpperCase() || '?'

function todayIst() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date())
  const values = Object.fromEntries(parts.filter((part) => part.type !== 'literal').map((part) => [part.type, part.value]))
  return `${values.year}-${values.month}-${values.day}`
}

function addDaysYmd(ymd, amount) {
  const [year, month, day] = String(ymd).split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1, day + amount))
  return date.toISOString().slice(0, 10)
}

function daySpan(from, to) {
  if (!from || !to) return 0
  const diff = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000)
  return Number.isFinite(diff) ? diff + 1 : 0
}

function presetRange(key, today = todayIst()) {
  switch (key) {
    case 'today': return { from: today, to: today }
    case 'yesterday': {
      const yesterday = addDaysYmd(today, -1)
      return { from: yesterday, to: yesterday }
    }
    case '30d': return { from: addDaysYmd(today, -29), to: today }
    case 'month': return { from: `${today.slice(0, 7)}-01`, to: today }
    case '7d':
    default: return { from: addDaysYmd(today, -6), to: today }
  }
}

function validateRange(from, to) {
  if (!from || !to) return 'Select both From and To dates.'
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) return 'Enter valid dates.'
  if (from > to) return 'From date must be on or before To date.'
  if (daySpan(from, to) > MAX_RANGE_DAYS) return `Select a range of up to ${MAX_RANGE_DAYS} days.`
  return ''
}

function formatDateLong(ymd) {
  if (!ymd || !/^\d{4}-\d{2}-\d{2}$/.test(String(ymd))) return '—'
  const [year, month, day] = String(ymd).split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' })
}

function formatDateShort(ymd) {
  if (!ymd || !/^\d{4}-\d{2}-\d{2}$/.test(String(ymd))) return ''
  const [year, month, day] = String(ymd).split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', timeZone: 'UTC' })
}

function formatGenerated(iso) {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleString('en-IN', {
    day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
    hour12: true, timeZone: 'Asia/Kolkata',
  }).toLowerCase()
}

function csvCell(value) {
  return `"${String(value ?? '').replace(/"/g, '""')}"`
}

function ReportSkeleton() {
  return (
    <div className="ser-report-skeleton" aria-busy="true" aria-label="Loading WhatsApp employee report">
      <div className="ser-kpi-grid">
        {[0, 1, 2, 3, 4].map((index) => (
          <div className="sl-card sl-skel-card ser-skel-card" key={index}>
            <div className="sl-skel-row">
              <span className="sl-skel sl-skel-line" style={{ width: '46%' }} />
              <span className="sl-skel sl-skel-icon is-sm" />
            </div>
            <span className="sl-skel sl-skel-title" style={{ width: '42%', height: 28 }} />
            <span className="sl-skel sl-skel-line" style={{ width: '82%' }} />
          </div>
        ))}
      </div>
      {[0, 1, 2].map((section) => (
        <div className="sl-card sl-skel-card" key={section}>
          <div className="sl-skel-row">
            <div style={{ flex: 1 }}>
              <span className="sl-skel sl-skel-line" style={{ width: '32%' }} />
              <span className="sl-skel sl-skel-line" style={{ width: '46%', marginTop: 8 }} />
            </div>
            <span className="sl-skel sl-skel-pill is-sm" />
          </div>
          {[0, 1, 2, 3, 4].map((row) => (
            <span className="sl-skel sl-skel-row-line" key={row} />
          ))}
        </div>
      ))}
    </div>
  )
}

function KpiCard({ label, value, icon, tone, foot, alert = false }) {
  return (
    <article className={`sl-kpi-card ser-kpi-card${alert ? ' is-alert' : ''}`}>
      <div className="sl-kpi-card-head">
        <span>{label}</span>
        <i className={`ser-kpi-icon is-${tone}`}>{icon}</i>
      </div>
      <div className="ser-kpi-value">{num(value)}</div>
      <div className="sl-kpi-card-foot is-line">{foot}</div>
    </article>
  )
}

export default function SocialEmployeeReport() {
  const [today] = useState(() => todayIst())
  const [initialRange] = useState(() => presetRange('7d', today))
  const [channel, setChannel] = useState('whatsapp')
  const [preset, setPreset] = useState('7d')
  const [from, setFrom] = useState(initialRange.from)
  const [to, setTo] = useState(initialRange.to)
  const [applied, setApplied] = useState(initialRange)
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [emailData, setEmailData] = useState(null)
  const [emailLoading, setEmailLoading] = useState(false)
  const [emailError, setEmailError] = useState('')
  const [rangeError, setRangeError] = useState('')
  const [employeeFilter, setEmployeeFilter] = useState('all')
  const [sourceFilter, setSourceFilter] = useState('all')
  const [emailEmployeeFilter, setEmailEmployeeFilter] = useState('all')
  const [emailSubjectFilter, setEmailSubjectFilter] = useState('all')
  const [page, setPage] = useState(1)
  const requestRef = useRef(0)
  const emailRequestRef = useRef(0)

  const loadReport = useCallback((range) => {
    const requestId = requestRef.current + 1
    requestRef.current = requestId
    setLoading(true)
    setError('')
    setData(null)
    setEmployeeFilter('all')
    setSourceFilter('all')
    setPage(1)
    fetchSocialWhatsAppEmployeeReport(range)
      .then((response) => {
        if (requestRef.current !== requestId) return
        setData(response)
      })
      .catch((err) => {
        if (requestRef.current !== requestId) return
        setError(err?.message || 'Could not load the WhatsApp employee report.')
      })
      .finally(() => {
        if (requestRef.current === requestId) setLoading(false)
      })
  }, [])

  useEffect(() => {
    loadReport(initialRange)
    return () => { requestRef.current += 1 }
  }, [loadReport, initialRange])

  const loadEmailReport = useCallback((range) => {
    const requestId = emailRequestRef.current + 1
    emailRequestRef.current = requestId
    setEmailLoading(true)
    setEmailError('')
    setEmailData(null)
    setEmailEmployeeFilter('all')
    setEmailSubjectFilter('all')
    setPage(1)
    fetchSocialEmailEmployeeReport(range)
      .then((response) => {
        if (emailRequestRef.current !== requestId) return
        setEmailData(response)
      })
      .catch((err) => {
        if (emailRequestRef.current !== requestId) return
        setEmailError(err?.message || 'Could not load the email employee report.')
      })
      .finally(() => {
        if (emailRequestRef.current === requestId) setEmailLoading(false)
      })
  }, [])

  useEffect(() => {
    const matches = (range) => range?.from === applied.from && range?.to === applied.to
    if (channel === 'email') {
      if (!emailLoading && !matches(emailData?.range)) loadEmailReport(applied)
    } else if (!loading && !matches(data?.range)) {
      loadReport(applied)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channel])

  const loadActive = (range) => {
    if (channel === 'email') loadEmailReport(range)
    else loadReport(range)
  }

  const activeLoading = channel === 'email' ? emailLoading : loading
  const activeError = channel === 'email' ? emailError : error
  const activeData = channel === 'email' ? emailData : data

  const applyPreset = (key) => {
    const range = presetRange(key, today)
    setPreset(key)
    setFrom(range.from)
    setTo(range.to)
    setRangeError('')
    setApplied(range)
    loadActive(range)
  }

  const onDateChange = (side, value) => {
    if (side === 'from') setFrom(value)
    else setTo(value)
    setPreset('custom')
    setRangeError('')
  }

  const applyCustom = (event) => {
    event.preventDefault()
    const message = validateRange(from, to)
    if (message) {
      setRangeError(message)
      return
    }
    setRangeError('')
    setPreset('custom')
    const range = { from, to }
    setApplied(range)
    loadActive(range)
  }

  const isEmail = channel === 'email'
  const range = (isEmail ? emailData?.range : data?.range) || applied
  const reportDays = daySpan(range.from, range.to)
  const summary = data?.summary || {}
  const bySource = summary.by_source || {}
  const templateSent = safe(bySource.template?.sent)
  const directSent = safe(bySource.direct?.sent)
  const employees = data?.employees || []
  const daily = data?.daily || []
  const generatedLabel = formatGenerated((isEmail ? emailData?.generated_at : data?.generated_at))

  /* Email bulk derived data */
  const emailSummary = emailData?.summary || {}
  const emailEmployees = emailData?.employees || []
  const emailDailyRows = emailData?.daily || []
  const emailSubjects = useMemo(() => {
    const set = new Set(emailDailyRows.map((row) => String(row.subject || '').trim()).filter(Boolean))
    return [...set].sort((a, b) => a.localeCompare(b))
  }, [emailDailyRows])
  const filteredEmailDaily = useMemo(() => emailDailyRows.filter((row) => {
    if (emailEmployeeFilter !== 'all' && String(row.employee_id) !== String(emailEmployeeFilter)) return false
    if (emailSubjectFilter !== 'all' && String(row.subject || '') !== emailSubjectFilter) return false
    return true
  }), [emailDailyRows, emailEmployeeFilter, emailSubjectFilter])
  const emailChartData = useMemo(() => {
    if (!emailData?.range) return []
    const byDate = new Map((emailData.daily_summary || []).map((row) => [row.date, row]))
    const totalDays = Math.min(MAX_RANGE_DAYS, Math.max(1, daySpan(emailData.range.from, emailData.range.to)))
    return Array.from({ length: totalDays }, (_, index) => {
      const date = addDaysYmd(emailData.range.from, index)
      const row = byDate.get(date) || {}
      return {
        date,
        sent: safe(row.sent),
        opened: safe(row.opened),
        replied: safe(row.replied),
        failed: safe(row.failed),
      }
    })
  }, [emailData])

  const employeeMap = useMemo(() => new Map(employees.map((employee) => [String(employee.id), employee])), [employees])

  const filteredDaily = useMemo(() => {
    return daily.filter((row) => {
      if (employeeFilter !== 'all' && String(row.employee_id) !== String(employeeFilter)) return false
      if (sourceFilter !== 'all' && row.source !== sourceFilter) return false
      return true
    })
  }, [daily, employeeFilter, sourceFilter])

  useEffect(() => { setPage(1) }, [employeeFilter, sourceFilter, data])
  useEffect(() => { setPage(1) }, [emailEmployeeFilter, emailSubjectFilter, emailData])

  const activeDailyCount = isEmail ? filteredEmailDaily.length : filteredDaily.length
  const pageCount = Math.max(1, Math.ceil(activeDailyCount / PAGE_SIZE))
  const safePage = Math.min(page, pageCount)
  const pagedEmailDaily = filteredEmailDaily.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE)
  const pagedDaily = filteredDaily.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE)

  const chartData = useMemo(() => {
    if (!data?.range) return []
    const byDate = new Map((data.daily_summary || []).map((row) => [row.date, row]))
    const totalDays = Math.min(MAX_RANGE_DAYS, Math.max(1, daySpan(data.range.from, data.range.to)))
    return Array.from({ length: totalDays }, (_, index) => {
      const date = addDaysYmd(data.range.from, index)
      const row = byDate.get(date) || {}
      return {
        date,
        sent: safe(row.sent),
        delivered: safe(row.delivered),
        read: safe(row.read),
        failed: safe(row.failed),
      }
    })
  }, [data])

  const hasCreditedActivity = safe(summary.total) > 0
  const unattributed = data?.unattributed || {}
  const unattributedBySource = unattributed.by_source || {}
  const unattributedTotal = safe(unattributed.total)
  const unattributedTemplate = safe(unattributedBySource.template?.total)
  const unattributedDirect = safe(unattributedBySource.direct?.total)
  const excludedTotal = safe(data?.excluded?.total)

  const exportCsv = () => {
    if (!activeData) return
    if (isEmail) {
      const header = ['Date', 'Employee', 'Campaign Subject', 'Sent', 'Opened', 'Replied', 'Failed', 'Pending']
      const rows = [...emailDailyRows]
        .sort((a, b) => a.date.localeCompare(b.date)
          || String(a.employee_name || '').localeCompare(String(b.employee_name || ''))
          || String(a.subject || '').localeCompare(String(b.subject || '')))
        .map((row) => [
          row.date, row.employee_name, row.subject || '', row.sent, row.opened, row.replied, row.failed, row.pending,
        ])
      const csv = [header, ...rows].map((cells) => cells.map(csvCell).join(',')).join('\n')
      const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' })
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = `email-employee-report_${range.from}_to_${range.to}.csv`
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      URL.revokeObjectURL(url)
      return
    }
    const header = ['Date', 'Employee', 'Source', 'Template', 'Sent', 'Delivered (incl. Read)', 'Read', 'Failed', 'Pending']
    const rows = [...(data.daily || [])]
      .sort((a, b) => a.date.localeCompare(b.date)
        || String(a.employee_name || '').localeCompare(String(b.employee_name || ''))
        || String(a.source || '').localeCompare(String(b.source || '')))
      .map((row) => [
        row.date,
        row.employee_name,
        SOURCE_LABEL[row.source] || row.source,
        row.template_name || '',
        row.sent,
        row.delivered,
        row.read,
        row.failed,
        row.pending,
      ])
    const csv = [header, ...rows].map((cells) => cells.map(csvCell).join(',')).join('\n')
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `whatsapp-employee-report_${range.from}_to_${range.to}.csv`
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="social-leads social-employee-report" aria-busy={activeLoading}>
      <header className="sl-page-head">
        <div>
          <h1>{isEmail ? 'Email Bulk Employee Report' : 'WhatsApp Employee Report'}</h1>
          <p>
            {isEmail
              ? 'Employee-wise bulk email campaigns, emails sent, opened, replied and failed.'
              : 'Employee-wise sent, delivered, read and failed counts across Bulk/Template sends and direct chat replies.'}
          </p>
          <div className="ser-channel-tabs" role="tablist" aria-label="Report channel">
            <button
              type="button"
              role="tab"
              aria-selected={!isEmail}
              className={`ser-channel-tab${!isEmail ? ' is-active' : ''}`}
              onClick={() => setChannel('whatsapp')}
            >
              <MessageCircle size={13} />
              WhatsApp Bulk
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={isEmail}
              className={`ser-channel-tab${isEmail ? ' is-active' : ''}`}
              onClick={() => setChannel('email')}
            >
              <Mail size={13} />
              Email Bulk
            </button>
          </div>
        </div>
        <span className="sl-range-pill">{formatDateLong(range.from)} — {formatDateLong(range.to)}</span>
      </header>

      <section className="sl-card sl-filters" aria-label="Employee report date filters">
        <div className="sl-filter-row">
          <div className="ser-presets" role="group" aria-label="Quick date ranges">
            {PRESETS.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`ser-preset${preset === item.id ? ' is-active' : ''}`}
                aria-pressed={preset === item.id}
                disabled={activeLoading}
                onClick={() => applyPreset(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>
          <form className="ser-date-form" onSubmit={applyCustom}>
            <label className="sl-date-range">
              <span className="sl-filter-label">FROM</span>
              <input
                className="sl-date-input ser-date-input"
                type="date"
                value={from}
                max={today}
                aria-label="Report start date"
                onChange={(event) => onDateChange('from', event.target.value)}
              />
            </label>
            <span className="sl-range-arrow" aria-hidden="true">→</span>
            <label className="sl-date-range">
              <span className="sl-filter-label">TO</span>
              <input
                className="sl-date-input ser-date-input"
                type="date"
                value={to}
                max={today}
                aria-label="Report end date"
                onChange={(event) => onDateChange('to', event.target.value)}
              />
            </label>
            <button type="submit" className="sl-btn sl-btn-primary" disabled={activeLoading}>Apply</button>
          </form>
        </div>
        {rangeError && <div className="sl-error ser-inline-error" role="alert">{rangeError}</div>}
        <div className="sl-filter-foot">
          <div className="sl-status-line">
            <i />
            <span className="sl-filter-summary">
              Showing {formatDateLong(range.from)} to {formatDateLong(range.to)} · {reportDays} day{reportDays === 1 ? '' : 's'} · Dates in IST
            </span>
          </div>
          <div className="sl-filter-actions">
            <button type="button" className="sl-btn" onClick={() => loadActive(applied)} disabled={activeLoading}>
              <RefreshCw size={13} className={activeLoading ? 'ser-spin' : undefined} />
              Refresh
            </button>
            <button type="button" className="sl-btn" onClick={exportCsv} disabled={!activeData || activeLoading}>
              <Download size={13} />
              Export CSV
            </button>
          </div>
        </div>
      </section>

      {activeError && (
        <div className="sl-error ser-error-banner" role="alert">
          <span>{activeError}</span>
          <button type="button" className="sl-btn" onClick={() => loadActive(applied)}>Retry</button>
        </div>
      )}

      {activeLoading && !activeData ? <ReportSkeleton /> : activeData ? (
        <div className="ser-report-body">
          {isEmail ? (
            <>
              <section className="ser-kpi-grid" aria-label="Email report summary">
                <KpiCard
                  label="Sent"
                  value={emailSummary.sent}
                  icon={<Send size={14} />}
                  tone="sage"
                  foot={<span>{num(emailSummary.campaigns)} campaign{num(emailSummary.campaigns) === '1' ? '' : 's'}</span>}
                />
                <KpiCard
                  label="Opened"
                  value={emailSummary.opened}
                  icon={<Eye size={14} />}
                  tone="blue"
                  foot={<span>{pct(emailSummary.opened, emailSummary.sent)} of sent</span>}
                />
                <KpiCard
                  label="Replied"
                  value={emailSummary.replied}
                  icon={<Mail size={14} />}
                  tone="amber"
                  foot={<span>{pct(emailSummary.replied, emailSummary.sent)} of sent</span>}
                />
                <KpiCard
                  label="Failed"
                  value={emailSummary.failed}
                  icon={<AlertTriangle size={14} />}
                  tone="red"
                  alert={safe(emailSummary.failed) > 0}
                  foot={<span>{pct(emailSummary.failed, emailSummary.total)} of recipients</span>}
                />
                <KpiCard
                  label="Pending"
                  value={emailSummary.pending}
                  icon={<Clock size={14} />}
                  tone="muted"
                  foot={<span>Queued / not yet sent</span>}
                />
              </section>

              <section className="sl-card sl-table-card ser-section" aria-label="Email employee summary">
                <div className="sl-card-head">
                  <div>
                    <h2>Employee summary</h2>
                    <p>Bulk email campaigns by the Social, Media and Digital team. Active employees stay visible at zero.</p>
                  </div>
                  <span className="sl-pill">{num(emailEmployees.length)} employee{emailEmployees.length === 1 ? '' : 's'}</span>
                </div>
                <div className="sl-table-wrap">
                  <table className="sl-table ser-table">
                    <thead>
                      <tr>
                        <th>Employee</th>
                        <th>Campaigns sent</th>
                        <th className="num">Sent</th>
                        <th className="num">Opened</th>
                        <th className="num">Replied</th>
                        <th className="num">Failed</th>
                        <th className="num">Pending</th>
                      </tr>
                    </thead>
                    <tbody>
                      {emailEmployees.length === 0 ? (
                        <tr>
                          <td colSpan={7}>
                            <div className="sl-empty">No Social, Media or Digital team members were found in the roster.</div>
                          </td>
                        </tr>
                      ) : emailEmployees.map((employee) => {
                        const templates = Array.isArray(employee.templates) ? employee.templates : []
                        const meta = [employee.department, employee.email || employee.login_id].filter(Boolean).join(' · ')
                        return (
                          <tr key={employee.id}>
                            <td>
                              <div className="ser-person">
                                <span className="ser-avatar">{initialsOf(employee.name)}</span>
                                <div className="ser-person-copy">
                                  <div className="ser-person-name">
                                    <span>{employee.name}</span>
                                    {employee.is_head && <span className="ser-status is-head">Social Media Head</span>}
                                    <span className={`ser-status${employee.active ? '' : ' is-former'}`}>
                                      {employee.active ? 'Active' : 'Former'}
                                    </span>
                                  </div>
                                  <div className="ser-person-meta">{meta || 'Social team'}</div>
                                </div>
                              </div>
                            </td>
                            <td>
                              {templates.length === 0 ? (
                                <span className="ser-template-empty">—</span>
                              ) : (
                                <div
                                  className="ser-template-chips"
                                  title={templates.map((item) => `${item.name}: ${num(item.sent)} sent, ${num(item.failed)} failed`).join('\n')}
                                >
                                  {templates.slice(0, 3).map((item) => (
                                    <span className="ser-template-chip" key={item.name}>
                                      <span className="ser-template-name">{item.name}</span>
                                      <b>{num(item.sent)}</b>
                                    </span>
                                  ))}
                                  {templates.length > 3 && <span className="ser-template-more">+{templates.length - 3} more</span>}
                                </div>
                              )}
                            </td>
                            <td className="num">
                              <div className="ser-main-num">{num(employee.sent)}</div>
                              <div className="ser-subnum">
                                {num(employee.campaigns)} campaign{employee.campaigns === 1 ? '' : 's'}
                              </div>
                            </td>
                            <td className="num ser-cell-num">{num(employee.opened)}</td>
                            <td className="num ser-cell-num">{num(employee.replied)}</td>
                            <td className={`num ser-cell-num${safe(employee.failed) > 0 ? ' has-failed' : ''}`}>
                              {num(employee.failed)}
                            </td>
                            <td className={`num ser-cell-num${safe(employee.pending) === 0 ? ' is-zero' : ''}`}>
                              {num(employee.pending)}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </section>

              <section className="sl-card sl-chart-card ser-chart-card" aria-label="Daily email trend">
                <div className="sl-card-head">
                  <div>
                    <h2>Daily trend</h2>
                    <p>Bulk emails sent, opened, replied and failed per IST day.</p>
                  </div>
                  <span className="sl-pill">{reportDays} day{reportDays === 1 ? '' : 's'}</span>
                </div>
                {safe(emailSummary.total) > 0 ? (
                  <>
                    <div className="sl-chart">
                      <ResponsiveContainer width="100%" height="100%">
                        <ComposedChart data={emailChartData} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                          <XAxis dataKey="date" tickFormatter={formatDateShort} tick={{ fontSize: 10, fill: '#64748b' }} tickLine={false} axisLine={{ stroke: '#e2e8f0' }} minTickGap={24} />
                          <YAxis allowDecimals={false} tickFormatter={(value) => num(value)} tick={{ fontSize: 10, fill: '#64748b' }} tickLine={false} axisLine={false} width={48} />
                          <Tooltip
                            labelFormatter={(label) => formatDateLong(label)}
                            formatter={(value, name) => [num(value), name]}
                            contentStyle={{ borderRadius: 12, border: '1px solid #e2e8f0', boxShadow: '0 8px 24px rgba(15, 23, 42,.1)', fontSize: 12, fontFamily: 'inherit' }}
                          />
                          <Bar dataKey="sent" name="Sent" fill="#2563eb" radius={[3, 3, 0, 0]} maxBarSize={22} />
                          <Line type="monotone" dataKey="opened" name="Opened" stroke="#0284c7" strokeWidth={2} dot={false} />
                          <Line type="monotone" dataKey="replied" name="Replied" stroke="#b45309" strokeWidth={2} dot={false} />
                          <Line type="monotone" dataKey="failed" name="Failed" stroke="#dc2626" strokeWidth={1.8} dot={false} />
                        </ComposedChart>
                      </ResponsiveContainer>
                    </div>
                    <div className="sl-chart-legend">
                      <span><i className="is-sq" style={{ background: '#2563eb' }} />Sent</span>
                      <span><i className="is-line" style={{ background: '#0284c7' }} />Opened</span>
                      <span><i className="is-line" style={{ background: '#b45309' }} />Replied</span>
                      <span><i className="is-line" style={{ background: '#dc2626' }} />Failed</span>
                    </div>
                  </>
                ) : (
                  <div className="sl-empty">No bulk email campaigns in this date range.</div>
                )}
              </section>

              <section className="sl-card sl-table-card ser-section" aria-label="Daily email employee breakdown">
                <div className="sl-card-head">
                  <div>
                    <h2>Daily breakdown</h2>
                    <p>Date-wise bulk email counts by employee and campaign subject, newest first.</p>
                  </div>
                  <div className="ser-inline-controls">
                    <select className="ser-select" aria-label="Filter email breakdown by employee" value={emailEmployeeFilter} onChange={(event) => setEmailEmployeeFilter(event.target.value)}>
                      <option value="all">All employees</option>
                      {emailEmployees.map((employee) => (
                        <option key={employee.id} value={employee.id}>
                          {employee.name}{employee.active ? '' : ' (Former)'}
                        </option>
                      ))}
                    </select>
                    <select className="ser-select" aria-label="Filter email breakdown by campaign" value={emailSubjectFilter} onChange={(event) => setEmailSubjectFilter(event.target.value)}>
                      <option value="all">All campaigns</option>
                      {emailSubjects.map((subject) => <option key={subject} value={subject}>{subject}</option>)}
                    </select>
                    <span className="sl-pill">{num(filteredEmailDaily.length)} row{filteredEmailDaily.length === 1 ? '' : 's'}</span>
                  </div>
                </div>
                <div className="sl-table-wrap">
                  <table className="sl-table ser-daily-table">
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Employee</th>
                        <th>Campaign</th>
                        <th className="num">Sent</th>
                        <th className="num">Opened</th>
                        <th className="num">Replied</th>
                        <th className="num">Failed</th>
                        <th className="num">Pending</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pagedEmailDaily.length === 0 ? (
                        <tr>
                          <td colSpan={8}>
                            <div className="sl-empty">
                              {emailDailyRows.length === 0
                                ? 'No bulk email campaigns in this date range.'
                                : 'No daily rows match these filters.'}
                            </div>
                          </td>
                        </tr>
                      ) : pagedEmailDaily.map((row) => {
                        const employee = emailEmployees.find((e) => String(e.id) === String(row.employee_id))
                        return (
                          <tr key={`${row.date}-${row.employee_id}-${row.subject}`}>
                            <td className="ser-date-cell">{formatDateLong(row.date)}</td>
                            <td>
                              <span className="ser-daily-name">{row.employee_name}</span>
                              {employee && !employee.active && <span className="ser-status is-former ser-daily-former">Former</span>}
                            </td>
                            <td>
                              <span className="ser-daily-template" title={row.subject}>{row.subject}</span>
                            </td>
                            <td className="num ser-cell-num">{num(row.sent)}</td>
                            <td className="num ser-cell-num">{num(row.opened)}</td>
                            <td className="num ser-cell-num">{num(row.replied)}</td>
                            <td className={`num ser-cell-num${safe(row.failed) > 0 ? ' has-failed' : ''}`}>{num(row.failed)}</td>
                            <td className={`num ser-cell-num${safe(row.pending) === 0 ? ' is-zero' : ''}`}>{num(row.pending)}</td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
                {filteredEmailDaily.length > 0 && pageCount > 1 && (
                  <div className="sl-live-foot">
                    <button type="button" className="sl-page-btn" disabled={safePage <= 1} onClick={() => setPage((c) => Math.max(1, c - 1))}>Previous</button>
                    <span className="sl-page-indicator">Page {safePage} of {pageCount}</span>
                    <button type="button" className="sl-page-btn is-next" disabled={safePage >= pageCount} onClick={() => setPage((c) => Math.min(pageCount, c + 1))}>Next</button>
                  </div>
                )}
              </section>

              <section className="sl-card ser-notes-card" aria-label="Email report definitions">
                <div className="ser-notes-grid">
                  <div>
                    <h3>How email counts work</h3>
                    <p>
                      <strong>Sent</strong> = emails accepted by SMTP. <strong>Opened</strong> = unique recipients who opened the tracking pixel.
                      {' '}<strong>Replied</strong> = inbound replies matched to that campaign. <strong>Failed</strong> = recipients the server rejected.
                      {' '}<strong>Pending</strong> = recipients still queued / not yet attempted. Campaigns are credited to the employee who created them.
                    </p>
                  </div>
                  <div>
                    <h3>Reconciliation</h3>
                    <ul>
                      {safe(emailData?.unattributed?.campaigns) > 0 && (
                        <li className="is-warning">
                          <strong>{num(emailData?.unattributed?.campaigns)} campaign{emailData.unattributed.campaigns === 1 ? '' : 's'}</strong> are not credited to any employee because the creator could not be matched.
                        </li>
                      )}
                      {safe(emailData?.excluded?.campaigns) > 0 && (
                        <li>
                          <strong>{num(emailData?.excluded?.campaigns)} campaign{emailData.excluded.campaigns === 1 ? '' : 's'}</strong> by non-social, test or Developer accounts are excluded.
                        </li>
                      )}
                      <li>Dates use IST; opens and replies are counted at generation time, so refresh for newer activity.</li>
                    </ul>
                  </div>
                </div>
                <div className="ser-generated-line">
                  <span><Users size={12} /> {num(emailEmployees.length)} social team member{emailEmployees.length === 1 ? '' : 's'} in roster</span>
                  <span><ShieldAlert size={12} /> Digital Head only</span>
                  <span>Generated {generatedLabel} IST</span>
                </div>
              </section>
            </>
          ) : (
          <>
          <section className="ser-kpi-grid" aria-label="WhatsApp report summary">
            <KpiCard
              label="Sent"
              value={summary.sent}
              icon={<Send size={14} />}
              tone="sage"
              foot={<span>Bulk/Template {num(templateSent)} · Direct {num(directSent)}</span>}
            />
            <KpiCard
              label="Delivered"
              value={summary.delivered}
              icon={<CheckCheck size={14} />}
              tone="blue"
              foot={<span>Includes Read · {pct(summary.delivered, summary.sent)} of sent</span>}
            />
            <KpiCard
              label="Read"
              value={summary.read}
              icon={<Eye size={14} />}
              tone="amber"
              foot={<span>{pct(summary.read, summary.delivered)} of delivered</span>}
            />
            <KpiCard
              label="Failed"
              value={summary.failed}
              icon={<AlertTriangle size={14} />}
              tone="red"
              alert={safe(summary.failed) > 0}
              foot={<span>{pct(summary.failed, summary.total)} of recorded sends</span>}
            />
            <KpiCard
              label="Pending"
              value={summary.pending}
              icon={<Clock size={14} />}
              tone="muted"
              foot={<span>Accepted/sent, awaiting delivery</span>}
            />
          </section>

          <section className="sl-card sl-table-card ser-section" aria-label="Employee summary">
            <div className="sl-card-head">
              <div>
                <h2>Employee summary</h2>
                <p>Only Social, Media and Digital team members, including the Social Media Head. Active employees stay visible at zero.</p>
              </div>
              <span className="sl-pill">{num(employees.length)} employee{employees.length === 1 ? '' : 's'}</span>
            </div>
            <div className="sl-table-wrap">
              <table className="sl-table ser-table">
                <thead>
                  <tr>
                    <th>Employee</th>
                    <th>Templates sent</th>
                    <th className="num">Sent</th>
                    <th className="num">Delivered (incl. Read)</th>
                    <th className="num">Read</th>
                    <th className="num">Failed</th>
                    <th className="num">Pending</th>
                  </tr>
                </thead>
                <tbody>
                  {employees.length === 0 ? (
                    <tr>
                      <td colSpan={7}>
                        <div className="sl-empty">No Social, Media or Digital team members were found in the roster.</div>
                      </td>
                    </tr>
                  ) : employees.map((employee) => {
                    const template = employee.by_source?.template || {}
                    const direct = employee.by_source?.direct || {}
                    const templates = Array.isArray(employee.templates) ? employee.templates : []
                    const meta = [employee.department, employee.email || employee.login_id].filter(Boolean).join(' · ')
                    return (
                      <tr key={employee.id}>
                        <td>
                          <div className="ser-person">
                            <span className="ser-avatar">{initialsOf(employee.name)}</span>
                            <div className="ser-person-copy">
                              <div className="ser-person-name">
                                <span>{employee.name}</span>
                                {employee.is_head && <span className="ser-status is-head">Social Media Head</span>}
                                <span className={`ser-status${employee.active ? '' : ' is-former'}`}>
                                  {employee.active ? 'Active' : 'Former'}
                                </span>
                              </div>
                              <div className="ser-person-meta">{meta || 'Social team'}</div>
                            </div>
                          </div>
                        </td>
                        <td>
                          {templates.length === 0 ? (
                            <span className="ser-template-empty">—</span>
                          ) : (
                            <div
                              className="ser-template-chips"
                              title={templates.map((item) => `${item.name}: ${num(item.sent)} sent, ${num(item.failed)} failed`).join('\n')}
                            >
                              {templates.slice(0, 3).map((item) => (
                                <span className="ser-template-chip" key={item.name}>
                                  <span className="ser-template-name">{item.name}</span>
                                  <b>{num(item.sent)}</b>
                                </span>
                              ))}
                              {templates.length > 3 && (
                                <span className="ser-template-more">+{templates.length - 3} more</span>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="num">
                          <div className="ser-main-num">{num(employee.sent)}</div>
                          <div className="ser-subnum">
                            Bulk/Template {num(template.sent)} · Direct {num(direct.sent)}
                          </div>
                        </td>
                        <td className="num ser-cell-num">{num(employee.delivered)}</td>
                        <td className="num ser-cell-num">{num(employee.read)}</td>
                        <td className={`num ser-cell-num${safe(employee.failed) > 0 ? ' has-failed' : ''}`}>
                          {num(employee.failed)}
                        </td>
                        <td className={`num ser-cell-num${safe(employee.pending) === 0 ? ' is-zero' : ''}`}>
                          {num(employee.pending)}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </section>

          <section className="sl-card sl-chart-card ser-chart-card" aria-label="Daily WhatsApp trend">
            <div className="sl-card-head">
              <div>
                <h2>Daily trend</h2>
                <p>Credited sends and delivery outcomes per IST send date.</p>
              </div>
              <span className="sl-pill">{reportDays} day{reportDays === 1 ? '' : 's'}</span>
            </div>
            {hasCreditedActivity ? (
              <>
                <div className="sl-chart">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={chartData} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                      <XAxis
                        dataKey="date"
                        tickFormatter={formatDateShort}
                        tick={{ fontSize: 10, fill: '#64748b' }}
                        tickLine={false}
                        axisLine={{ stroke: '#e2e8f0' }}
                        minTickGap={24}
                      />
                      <YAxis
                        allowDecimals={false}
                        tickFormatter={(value) => num(value)}
                        tick={{ fontSize: 10, fill: '#64748b' }}
                        tickLine={false}
                        axisLine={false}
                        width={48}
                      />
                      <Tooltip
                        labelFormatter={(label) => formatDateLong(label)}
                        formatter={(value, name) => [num(value), name]}
                        contentStyle={{
                          borderRadius: 12, border: '1px solid #e2e8f0', boxShadow: '0 8px 24px rgba(15, 23, 42,.1)',
                          fontSize: 12, fontFamily: 'inherit',
                        }}
                      />
                      <Bar dataKey="sent" name="Sent" fill="#2563eb" radius={[3, 3, 0, 0]} maxBarSize={22} />
                      <Line type="monotone" dataKey="delivered" name="Delivered" stroke="#0284c7" strokeWidth={2} dot={false} />
                      <Line type="monotone" dataKey="read" name="Read" stroke="#b45309" strokeWidth={2} dot={false} />
                      <Line type="monotone" dataKey="failed" name="Failed" stroke="#dc2626" strokeWidth={1.8} dot={false} />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
                <div className="sl-chart-legend">
                  <span><i className="is-sq" style={{ background: '#2563eb' }} />Sent</span>
                  <span><i className="is-line" style={{ background: '#0284c7' }} />Delivered</span>
                  <span><i className="is-line" style={{ background: '#b45309' }} />Read</span>
                  <span><i className="is-line" style={{ background: '#dc2626' }} />Failed</span>
                </div>
              </>
            ) : (
              <div className="sl-empty">No credited WhatsApp sends in this date range.</div>
            )}
          </section>

          <section className="sl-card sl-table-card ser-section" aria-label="Daily employee breakdown">
            <div className="sl-card-head">
              <div>
                <h2>Daily breakdown</h2>
                <p>Date-wise counts by employee and source, newest send date first.</p>
              </div>
              <div className="ser-inline-controls">
                <select
                  className="ser-select"
                  aria-label="Filter daily breakdown by employee"
                  value={employeeFilter}
                  onChange={(event) => setEmployeeFilter(event.target.value)}
                >
                  <option value="all">All employees</option>
                  {employees.map((employee) => (
                    <option key={employee.id} value={employee.id}>
                      {employee.name}{employee.active ? '' : ' (Former)'}
                    </option>
                  ))}
                </select>
                <select
                  className="ser-select"
                  aria-label="Filter daily breakdown by source"
                  value={sourceFilter}
                  onChange={(event) => setSourceFilter(event.target.value)}
                >
                  {SOURCE_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                  ))}
                </select>
                <span className="sl-pill">{num(filteredDaily.length)} row{filteredDaily.length === 1 ? '' : 's'}</span>
              </div>
            </div>
            <div className="sl-table-wrap">
              <table className="sl-table ser-daily-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Employee</th>
                    <th>Source</th>
                    <th>Template</th>
                    <th className="num">Sent</th>
                    <th className="num">Delivered</th>
                    <th className="num">Read</th>
                    <th className="num">Failed</th>
                    <th className="num">Pending</th>
                  </tr>
                </thead>
                <tbody>
                  {pagedDaily.length === 0 ? (
                    <tr>
                      <td colSpan={9}>
                        <div className="sl-empty">
                          {daily.length === 0
                            ? 'No credited sends in this date range.'
                            : 'No daily rows match these filters.'}
                        </div>
                      </td>
                    </tr>
                  ) : pagedDaily.map((row) => {
                    const employee = employeeMap.get(String(row.employee_id))
                    return (
                      <tr key={`${row.date}-${row.employee_id}-${row.source}-${row.template_name || 'direct'}`}>
                        <td className="ser-date-cell">{formatDateLong(row.date)}</td>
                        <td>
                          <span className="ser-daily-name">{row.employee_name}</span>
                          {employee && !employee.active && <span className="ser-status is-former ser-daily-former">Former</span>}
                        </td>
                        <td>
                          <span className={`ser-source-badge is-${row.source}`}>
                            {SOURCE_LABEL[row.source] || row.source}
                          </span>
                        </td>
                        <td>
                          {row.template_name
                            ? <span className="ser-daily-template" title={row.template_name}>{row.template_name}</span>
                            : <span className="ser-template-empty">—</span>}
                        </td>
                        <td className="num ser-cell-num">{num(row.sent)}</td>
                        <td className="num ser-cell-num">{num(row.delivered)}</td>
                        <td className="num ser-cell-num">{num(row.read)}</td>
                        <td className={`num ser-cell-num${safe(row.failed) > 0 ? ' has-failed' : ''}`}>{num(row.failed)}</td>
                        <td className={`num ser-cell-num${safe(row.pending) === 0 ? ' is-zero' : ''}`}>{num(row.pending)}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            {filteredDaily.length > 0 && pageCount > 1 && (
              <div className="sl-live-foot">
                <button
                  type="button"
                  className="sl-page-btn"
                  disabled={safePage <= 1}
                  onClick={() => setPage((current) => Math.max(1, current - 1))}
                >
                  Previous
                </button>
                <span className="sl-page-indicator">Page {safePage} of {pageCount}</span>
                <button
                  type="button"
                  className="sl-page-btn is-next"
                  disabled={safePage >= pageCount}
                  onClick={() => setPage((current) => Math.min(pageCount, current + 1))}
                >
                  Next
                </button>
              </div>
            )}
          </section>

          <section className="sl-card ser-notes-card" aria-label="Report definitions and reconciliation">
            <div className="ser-notes-grid">
              <div>
                <h3>How counts work</h3>
                <p>
                  <strong>Sent</strong> = accepted by Meta and not failed. <strong>Delivered</strong> includes <strong>Read</strong>.
                  {' '}<strong>Pending</strong> = accepted/sent, awaiting delivery. <strong>Failed</strong> = marked failed by Meta/webhook.
                  {' '}Bulk/Template covers campaign sends and single template sends, with the template name shown per employee/day;
                  {' '}Direct Chat covers text and media replies from chat.
                </p>
              </div>
              <div>
                <h3>Reconciliation</h3>
                <ul>
                  {unattributedTotal > 0 && (
                    <li className="is-warning">
                      <strong>{num(unattributedTotal)} unattributed sends</strong> are not credited to any employee
                      ({num(unattributedTemplate)} Bulk/Template, {num(unattributedDirect)} Direct Chat). These were
                      recorded before sender tracking or match duplicate employee names, so they are never guessed.
                    </li>
                  )}
                  {excludedTotal > 0 && (
                    <li>
                      <strong>{num(excludedTotal)} sends</strong> by non-social, test or Developer accounts are excluded.
                    </li>
                  )}
                  <li>
                    The flagged Social Media Head is included in the employee list even if their worker row is marked as a test account.
                    Dates and status updates use IST; status is shown as current at generation time, so refresh for newer receipts.
                  </li>
                </ul>
              </div>
            </div>
            <div className="ser-generated-line">
              <span><Users size={12} /> {num(employees.length)} social team member{employees.length === 1 ? '' : 's'} in roster</span>
              <span><ShieldAlert size={12} /> Digital Head only</span>
              <span>Generated {generatedLabel} IST</span>
            </div>
          </section>
          </>
          )}
        </div>
      ) : null}
    </div>
  )
}
