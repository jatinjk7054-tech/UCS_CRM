import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../../../api/auth'
import './socialGoogleAds.css'

const apiGet = (p) => api(p, { _prefix: 'ucs' })
const apiPost = (p, b) => api(p, { method: 'POST', body: JSON.stringify(b), _prefix: 'ucs' })
const apiDelete = (p) => api(p, { method: 'DELETE', _prefix: 'ucs' })

const TABS = [
  { key: 'overview', label: 'Overview', icon: 'dashboard' },
  { key: 'campaigns', label: 'Campaigns', icon: 'campaign' },
  { key: 'leads', label: 'Leads', icon: 'person_add' },
  { key: 'ga4', label: 'GA4', icon: 'monitoring' },
  { key: 'connection', label: 'Connection', icon: 'link' },
]
const RANGE_OPTIONS = [
  { value: 7, label: 'Last 7 days' },
  { value: 14, label: 'Last 14 days' },
  { value: 30, label: 'Last 30 days' },
  { value: 60, label: 'Last 60 days' },
  { value: 90, label: 'Last 90 days' },
]
const METRICS = [
  { key: 'conversionValue', label: 'Conversion value' },
  { key: 'spend', label: 'Spend' },
  { key: 'clicks', label: 'Clicks' },
  { key: 'conversions', label: 'Conversions' },
  { key: 'impressions', label: 'Impressions' },
]
const CONFIG_FIELDS = [
  { key: 'GOOGLE_ADS_CLIENT_ID', label: 'OAuth client ID', placeholder: '1234567890-abc.apps.googleusercontent.com' },
  { key: 'GOOGLE_ADS_CLIENT_SECRET', label: 'OAuth client secret', secret: true },
  { key: 'GOOGLE_ADS_REFRESH_TOKEN', label: 'Refresh token', secret: true },
  { key: 'GOOGLE_ADS_CUSTOMER_ID', label: 'Customer ID', placeholder: '123-456-7890' },
  { key: 'GA4_PROPERTY_ID', label: 'GA4 property ID', placeholder: 'properties/123456789' },
  { key: 'GOOGLE_ADS_LOGIN_CUSTOMER_ID', label: 'Manager account ID', placeholder: '123-456-7890' },
  { key: 'GOOGLE_ADS_API_VERSION', label: 'API version', placeholder: 'v26' },
  { key: 'GOOGLE_ADS_CONVERSION_ACTION_ID', label: 'Conversion action ID', placeholder: 'Optional' },
]

const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0)
const fmtNum = (v) => n(v).toLocaleString('en-IN', { maximumFractionDigits: 0 })
const fmtPct = (v, d = 2) => `${n(v).toFixed(d)}%`
const fmtX = (v) => `${n(v).toFixed(2)}x`
const compact = (v) => {
  const x = n(v)
  if (Math.abs(x) >= 1e7) return `${(x / 1e7).toFixed(1)}Cr`
  if (Math.abs(x) >= 1e5) return `${(x / 1e5).toFixed(1)}L`
  if (Math.abs(x) >= 1e3) return `${(x / 1e3).toFixed(1)}k`
  return String(Math.round(x))
}
const fmtDay = (v) => {
  if (!v) return '—'
  const d = new Date(`${String(v).slice(0, 10)}T00:00:00`)
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })
}
const fmtDateTime = (v) => {
  if (!v) return '—'
  const d = new Date(v)
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }).toLowerCase()
}
const timeAgo = (v) => {
  if (!v) return 'never'
  const d = new Date(v)
  if (Number.isNaN(d.getTime())) return 'never'
  const mins = Math.round((Date.now() - d.getTime()) / 60000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins}m ago`
  const h = Math.round(mins / 60)
  if (h < 24) return `${h}h ago`
  return `${Math.round(h / 24)}d ago`
}
const deltaOf = (cur, prev) => {
  const c = n(cur)
  const p = n(prev)
  if (!p) return { text: c ? 'new' : '—', dir: c ? 'up' : 'flat', pct: c ? null : 0 }
  const change = ((c - p) / p) * 100
  if (Math.abs(change) < 0.05) return { text: '0.0%', dir: 'flat', pct: 0 }
  return { text: `${change > 0 ? '↑' : '↓'} ${Math.abs(change).toFixed(1)}%`, dir: change > 0 ? 'up' : 'down', pct: change }
}
// For metrics where lower is better (CPC, CPA) a rise is bad, a fall is good.
const toneOf = (cur, prev, lowerIsBetter = false) => {
  const c = n(cur)
  const p = n(prev)
  if (!p || c === p) return 'flat'
  const up = c > p
  const good = lowerIsBetter ? !up : up
  return good ? 'good' : 'bad'
}

function Icon({ name, size = 16 }) {
  const c = { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.9, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true }
  switch (name) {
    case 'dashboard': return <svg {...c}><rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/></svg>
    case 'campaign': return <svg {...c}><path d="m3 11 18-5v12L3 14v-3z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/></svg>
    case 'person_add': return <svg {...c}><circle cx="9" cy="8" r="4"/><path d="M2 21a7 7 0 0 1 14 0"/><line x1="19" y1="8" x2="19" y2="14"/><line x1="16" y1="11" x2="22" y2="11"/></svg>
    case 'monitoring': return <svg {...c}><path d="M3 3v18h18"/><path d="m7 14 4-4 3 3 5-6"/></svg>
    case 'link': return <svg {...c}><path d="M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1"/><path d="M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1"/></svg>
    case 'wallet': return <svg {...c}><rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20"/><circle cx="17" cy="14" r="1"/></svg>
    case 'target': return <svg {...c}><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r="1"/></svg>
    case 'click': return <svg {...c}><path d="m9 9 5 12 2-5 5-2z"/><path d="M5 4v3M3.5 5.5h3M20 3v2M19 4h2"/></svg>
    case 'trending': return <svg {...c}><path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/></svg>
    case 'warning': return <svg {...c}><path d="M12 3 2 21h20z"/><line x1="12" y1="9" x2="12" y2="14"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
    case 'smartphone': return <svg {...c}><rect x="6" y="2" width="12" height="20" rx="2"/><line x1="11" y1="18" x2="13" y2="18"/></svg>
    case 'desktop': return <svg {...c}><rect x="2" y="4" width="20" height="13" rx="2"/><path d="M8 21h8M12 17v4"/></svg>
    case 'tablet': return <svg {...c}><rect x="4" y="2" width="16" height="20" rx="2"/><line x1="11" y1="18" x2="13" y2="18"/></svg>
    case 'tv': return <svg {...c}><rect x="2" y="5" width="20" height="13" rx="2"/><path d="M8 21h8M12 18v3"/></svg>
    case 'download': return <svg {...c}><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
    case 'sync': return <svg {...c}><polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.5 9a9 9 0 0 1 14.9-3.4L23 10"/><path d="M20.5 15a9 9 0 0 1-14.9 3.4L1 14"/></svg>
    case 'refresh': return <svg {...c}><polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.5 9a9 9 0 0 1 14.9-3.4L23 10"/><path d="M20.5 15a9 9 0 0 1-14.9 3.4L1 14"/></svg>
    case 'search': return <svg {...c} width="15" height="15"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
    case 'settings': return <svg {...c}><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1 1.55V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1.1-1.55 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.7 1.7 0 0 0 .34-1.87 1.7 1.7 0 0 0-1.55-1H3a2 2 0 1 1 0-4h.09a1.7 1.7 0 0 0 1.55-1.1 1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34h.01a1.7 1.7 0 0 0 1-1.55V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1 1.55 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87v.01a1.7 1.7 0 0 0 1.55 1H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51 1z"/></svg>
    case 'eye': return <svg {...c}><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/></svg>
    case 'percent': return <svg {...c}><line x1="19" y1="5" x2="5" y2="19"/><circle cx="6.5" cy="6.5" r="2.5"/><circle cx="17.5" cy="17.5" r="2.5"/></svg>
    case 'card': return <svg {...c}><rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20"/><line x1="6" y1="15" x2="10" y2="15"/></svg>
    case 'bolt': return <svg {...c}><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>
    case 'rupee': return <svg {...c}><path d="M6 3h12M6 8h12M6 13h5a4 4 0 0 0 0-8"/><path d="m6 13 8 8"/></svg>
    case 'savings': return <svg {...c}><path d="M19 5c-1.5 0-2.8 1.4-3 2-3.5-1.5-11-.3-11 5 0 1.8 0 3 2 4.5V20h4v-2h3v2h4v-4c1-.5 1.7-1 2-2h2v-4h-2c0-1-.5-1.5-1-2V5z"/><path d="M2 9v1c0 1.1.9 2 2 2h1"/><circle cx="16" cy="11" r="1"/></svg>
    case 'users': return <svg {...c}><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
    default: return null
  }
}

let toastTimer = null
export default function SocialGoogleAds() {
  const [tab, setTab] = useState('overview')
  const [days, setDays] = useState(30)
  const [sample, setSample] = useState(false)
  const [metric, setMetric] = useState('conversionValue')
  const [status, setStatus] = useState(null)
  const [overview, setOverview] = useState(null)
  const [config, setConfig] = useState(null)
  const [draft, setDraft] = useState({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [toast, setToast] = useState(null)
  const [syncing, setSyncing] = useState(false)
  const [syncingLeads, setSyncingLeads] = useState(false)
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState(null)
  const [disconnecting, setDisconnecting] = useState(false)
  const [showExport, setShowExport] = useState(false)
  const [campaignSearch, setCampaignSearch] = useState('')
  const [campaignStatus, setCampaignStatus] = useState('ALL')
  const exportRef = useRef(null)

  const notify = (msg, tone = 'success') => {
    setToast({ msg, tone })
    if (toastTimer) window.clearTimeout(toastTimer)
    toastTimer = window.setTimeout(() => setToast(null), 4000)
  }

  const currency = overview?.customer?.currency || status?.customer?.currency || 'INR'
  const moneyFmt = useMemo(() => {
    try { return new Intl.NumberFormat('en-IN', { style: 'currency', currency, maximumFractionDigits: 0 }) }
    catch { return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }) }
  }, [currency])
  const money = useCallback((v) => moneyFmt.format(n(v)), [moneyFmt])

  const load = useCallback(async ({ quiet = false } = {}) => {
    if (!quiet) setLoading(true)
    setError('')
    const [sr, or, cr] = await Promise.allSettled([
      apiGet('/google-ads/status'),
      apiGet(`/google-ads/overview?days=${days}${sample ? '&sample=1' : ''}`),
      apiGet('/google-ads/config'),
    ])
    if (sr.status === 'fulfilled') setStatus(sr.value)
    if (or.status === 'fulfilled') setOverview(or.value)
    else setError(or.reason?.message || 'Could not load Google Ads data.')
    if (cr.status === 'fulfilled') setConfig(cr.value)
    setLoading(false)
  }, [days, sample])

  useEffect(() => { load() }, [load])

  useEffect(() => {
    const onDown = (e) => { if (exportRef.current && !exportRef.current.contains(e.target)) setShowExport(false) }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [])

  const handleSync = async () => {
    if (!status?.configured) { notify('Add the Google Ads credentials first', 'error'); setTab('connection'); return }
    setSyncing(true)
    try {
      const res = await apiPost('/google-ads/sync', { days })
      const errs = Array.isArray(res.errors) ? res.errors.length : 0
      notify(`Synced ${fmtNum(res.rowCount)} rows${errs ? ` · ${errs} scope${errs === 1 ? '' : 's'} reported an error` : ''}`, errs ? 'error' : 'success')
      await load({ quiet: true })
    } catch (e) {
      notify(e?.message || 'Sync failed', 'error')
    } finally {
      setSyncing(false)
    }
  }

  const handleFetchLeads = async () => {
    setSyncingLeads(true)
    try {
      const res = await apiPost('/google-ads/leads/sync', { days })
      if (res.ok === false) notify(res.error || 'Could not fetch leads from Google Ads', 'error')
      else notify(`Fetched ${res.ingested || 0} new lead(s)${res.duplicates ? ` · ${res.duplicates} already present` : ''}`, 'success')
      const fresh = await apiGet(`/google-ads/leads?days=${days}&limit=100`).catch(() => null)
      if (fresh) setOverview((prev) => (prev ? { ...prev, leads: fresh } : prev))
    } catch (e) {
      notify(e?.message || 'Could not fetch leads', 'error')
    } finally {
      setSyncingLeads(false)
    }
  }

  const handleSave = async () => {
    if (!Object.keys(draft).length) { notify('Nothing changed', 'error'); return }
    setSaving(true)
    try {
      const res = await apiPost('/google-ads/config', draft)
      setConfig(res.config)
      setStatus((prev) => ({ ...prev, ...(res.status || {}) }))
      setDraft({})
      setTestResult(null)
      notify(res.verification?.ok ? 'Connection saved and OAuth verified' : 'Connection saved')
      await load({ quiet: true })
    } catch (e) {
      notify(e?.message || 'Could not save the connection', 'error')
    } finally {
      setSaving(false)
    }
  }

  const handleTest = async () => {
    setTesting(true)
    setTestResult(null)
    try {
      const res = await apiPost('/google-ads/test', {})
      setTestResult(res)
      notify(res.ok ? 'Google Ads is reachable' : 'Some checks failed', res.ok ? 'success' : 'error')
    } catch (e) {
      notify(e?.message || 'Connection test failed', 'error')
    } finally {
      setTesting(false)
    }
  }

  const handleDisconnect = async () => {
    if (!window.confirm('Remove the saved Google Ads credentials?')) return
    setDisconnecting(true)
    try {
      const res = await apiDelete('/google-ads/config')
      setConfig(res.config)
      setStatus((prev) => ({ ...prev, ...(res.status || {}) }))
      setDraft({})
      setTestResult(null)
      notify('Google Ads credentials removed')
      await load({ quiet: true })
    } catch (e) {
      notify(e?.message || 'Could not disconnect', 'error')
    } finally {
      setDisconnecting(false)
    }
  }

  const exportCsv = (kind) => {
    setShowExport(false)
    const rows = kind === 'keywords' ? (overview?.keywords || []) : (overview?.campaigns || [])
    if (!rows.length) { notify('Nothing to export for this window', 'error'); return }
    const header = kind === 'keywords'
      ? ['Keyword', 'Match type', 'Spend', 'Clicks', 'Conversions', 'Conversion value', 'CPC', 'ROAS']
      : ['Campaign', 'Status', 'Daily budget', 'Spend', 'Impressions', 'Clicks', 'CTR %', 'CPC', 'Conversions', 'CPA', 'Conversion value', 'ROAS']
    const lines = rows.map((r) => (kind === 'keywords'
      ? [r.dimension_label, r.status || '', n(r.spend).toFixed(2), Math.round(n(r.clicks)), n(r.conversions).toFixed(2), n(r.conversionValue).toFixed(2), n(r.cpc).toFixed(2), n(r.roas).toFixed(2)]
      : [r.dimension_label, r.status || '', n(r.budget).toFixed(2), n(r.spend).toFixed(2), Math.round(n(r.impressions)), Math.round(n(r.clicks)), n(r.ctr).toFixed(2), n(r.cpc).toFixed(2), n(r.conversions).toFixed(2), n(r.cpa).toFixed(2), n(r.conversionValue).toFixed(2), n(r.roas).toFixed(2)]))
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`
    const csv = [header, ...lines].map((line) => line.map(esc).join(',')).join('\r\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `google-ads-${kind}-${days}d-${new Date().toISOString().slice(0, 10)}.csv`
    document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url)
  }

  const cur = overview?.kpis?.current || {}
  const prev = overview?.kpis?.previous || {}
  const trendCur = overview?.trend?.current || []
  const trendPrev = overview?.trend?.previous || []
  const campaigns = overview?.campaigns || []
  const devices = overview?.devices || []
  const geo = overview?.geo || []
  const keywords = overview?.keywords || []
  const ga4 = overview?.ga4
  const leads = overview?.leads || { rows: [], total: 0 }
  const connected = Boolean(status?.configured)
  const lastSyncAt = status?.last_sync?.at || overview?.lastSync?.at || overview?.lastSync?.last_run_at
  const customer = overview?.customer || status?.customer || null
  const fields = config?.fields || status?.fields || {}
  const req = status?.requirements || {}
  const missingScopes = ['client_id', 'client_secret', 'refresh_token', 'customer_id', 'ga4_property_id'].filter((k) => !req[k]).length
  const syncErrors = Array.isArray(status?.last_sync?.errors) ? status.last_sync.errors : []

  const cpa = n(cur.conversions) > 0 ? n(cur.spend) / n(cur.conversions) : 0
  const prevCpa = n(prev.conversions) > 0 ? n(prev.spend) / n(prev.conversions) : 0
  const cpc = n(cur.clicks) > 0 ? n(cur.spend) / n(cur.clicks) : 0
  const prevCpc = n(prev.clicks) > 0 ? n(prev.spend) / n(prev.clicks) : 0
  const roas = n(cur.spend) > 0 ? n(cur.conversionValue) / n(cur.spend) : 0
  const prevRoas = n(prev.spend) > 0 ? n(prev.conversionValue) / n(prev.spend) : 0
  const ctr = n(cur.impressions) > 0 ? (n(cur.clicks) / n(cur.impressions)) * 100 : n(cur.ctr)
  const prevCtr = n(prev.impressions) > 0 ? (n(prev.clicks) / n(prev.impressions)) * 100 : n(prev.ctr)
  const cvr = n(cur.clicks) > 0 ? (n(cur.conversions) / n(cur.clicks)) * 100 : 0
  const prevCvr = n(prev.clicks) > 0 ? (n(prev.conversions) / n(prev.clicks)) * 100 : 0
  const dailyBudget = campaigns.reduce((s, c) => s + n(c.budget), 0)
  const activeCampaigns = campaigns.filter((c) => String(c.status).toUpperCase() === 'ENABLED').length

  const metricDef = METRICS.find((m) => m.key === metric) || METRICS[0]
  const fmtMetric = (v) => (metric === 'conversionValue' || metric === 'spend' ? money(v) : fmtNum(v))
  const curTotal = trendCur.reduce((s, r) => s + n(r[metric]), 0)
  const prevTotal = trendPrev.reduce((s, r) => s + n(r[metric]), 0)
  const trendDelta = deltaOf(curTotal, prevTotal)

  const chart = useMemo(() => {
    const W = 900
    const H = 220
    const x0 = 42
    const x1 = 880
    const yTop = 20
    const yBot = 195
    const values = trendCur.map((r) => n(r[metric]))
    const prevValues = trendPrev.map((r) => n(r[metric]))
    const maxVal = Math.max(1, ...values, ...prevValues)
    const count = Math.max(1, values.length)
    const xOf = (i) => (count <= 1 ? x0 : x0 + (i * (x1 - x0)) / (count - 1))
    const yOf = (v) => yBot - (v / maxVal) * (yBot - yTop)
    const linePath = (arr) => arr.map((v, i) => `${i === 0 ? 'M' : 'L'} ${xOf(i).toFixed(1)} ${yOf(v).toFixed(1)}`).join(' ')
    const line = values.length ? linePath(values) : ''
    const area = values.length ? `${line} L ${xOf(values.length - 1).toFixed(1)} ${yBot} L ${x0} ${yBot} Z` : ''
    const previous = prevValues.length ? linePath(prevValues) : ''
    const ticks = [1, 0.75, 0.5, 0.25, 0].map((f) => ({ v: maxVal * f, y: yOf(maxVal * f) }))
    const labelIdx = values.length ? [...new Set([0, 0.17, 0.33, 0.5, 0.67, 0.83, 1].map((p) => Math.round(p * (values.length - 1))))] : []
    const xLabels = labelIdx.map((i) => ({ x: xOf(i), label: fmtDay(trendCur[i]?.date) }))
    return { W, H, line, area, previous, ticks, xLabels, yBot }
  }, [trendCur, trendPrev, metric])

  const bestReturnCampaign = campaigns
    .map((c) => ({ ...c, roasValue: n(c.roas) || (n(c.spend) > 0 ? n(c.conversionValue) / n(c.spend) : 0) }))
    .filter((c) => n(c.spend) > 0)
    .sort((a, b) => b.roasValue - a.roasValue)[0]
  const highCpaCampaign = campaigns
    .map((c) => ({ ...c, cpaValue: n(c.cpa) || (n(c.conversions) > 0 ? n(c.spend) / n(c.conversions) : 0) }))
    .filter((c) => n(c.conversions) > 0 && c.cpaValue > 0)
    .sort((a, b) => b.cpaValue - a.cpaValue)[0]
  const deviceSpendTotal = devices.reduce((s, d) => s + n(d.spend), 0) || 1
  const topDevice = [...devices].sort((a, b) => n(b.spend) - n(a.spend))[0]
  const topDeviceLabel = String(topDevice?.dimension_label || topDevice?.dimension_id || 'Device')
  const topDeviceRoas = n(topDevice?.roas) || (n(topDevice?.spend) > 0 ? n(topDevice?.conversionValue) / n(topDevice?.spend) : 0)

  const filteredCampaigns = campaigns.filter((c) => {
    if (campaignStatus !== 'ALL' && String(c.status || '').toUpperCase() !== campaignStatus) return false
    const q = campaignSearch.trim().toLowerCase()
    if (!q) return true
    return String(c.dimension_label || '').toLowerCase().includes(q) || String(c.dimension_id || '').includes(q)
  })

  const kpis = [
    { label: 'Ad spend', icon: 'wallet', value: money(cur.spend), delta: deltaOf(cur.spend, prev.spend), tone: toneOf(cur.spend, prev.spend), foot: `Prior ${money(prev.spend)}` },
    { label: 'Impressions', icon: 'eye', value: fmtNum(cur.impressions), delta: deltaOf(cur.impressions, prev.impressions), tone: toneOf(cur.impressions, prev.impressions), foot: 'Search, PMax and display' },
    { label: 'Clicks', icon: 'click', value: fmtNum(cur.clicks), delta: deltaOf(cur.clicks, prev.clicks), tone: toneOf(cur.clicks, prev.clicks), foot: `Prior ${fmtNum(prev.clicks)}` },
    { label: 'Click-through rate', icon: 'percent', value: fmtPct(ctr), delta: deltaOf(ctr, prevCtr), tone: toneOf(ctr, prevCtr), foot: `Prior ${fmtPct(prevCtr)}` },
    { label: 'Average CPC', icon: 'card', value: cpc ? money(cpc) : '—', delta: deltaOf(cpc, prevCpc), tone: toneOf(cpc, prevCpc, true), foot: `Prior ${prevCpc ? money(prevCpc) : '—'}` },
    { label: 'Conversions', icon: 'person_add', value: fmtNum(cur.conversions), delta: deltaOf(cur.conversions, prev.conversions), tone: toneOf(cur.conversions, prev.conversions), foot: `Prior ${fmtNum(prev.conversions)}` },
    { label: 'Cost per conversion', icon: 'target', value: cpa ? money(cpa) : '—', delta: deltaOf(cpa, prevCpa), tone: toneOf(cpa, prevCpa, true), foot: 'Lower is better' },
    { label: 'Conversion rate', icon: 'bolt', value: fmtPct(cvr), delta: deltaOf(cvr, prevCvr), tone: toneOf(cvr, prevCvr), foot: 'Conversions ÷ clicks' },
    { label: 'Conversion value', icon: 'rupee', value: money(cur.conversionValue), delta: deltaOf(cur.conversionValue, prev.conversionValue), tone: toneOf(cur.conversionValue, prev.conversionValue), foot: `Prior ${money(prev.conversionValue)}` },
    { label: 'Return on ad spend', icon: 'trending', value: fmtX(roas), delta: deltaOf(roas, prevRoas), tone: toneOf(roas, prevRoas), foot: `Prior ${fmtX(prevRoas)}` },
    { label: 'Daily budget', icon: 'savings', value: money(dailyBudget), delta: null, tone: 'flat', foot: `${activeCampaigns} enabled campaign${activeCampaigns === 1 ? '' : 's'}` },
    { label: 'GA4 sessions', icon: 'users', value: ga4?.ok ? fmtNum(ga4?.totals?.sessions) : '—', delta: null, tone: 'flat', foot: ga4?.ok ? 'Live from GA4 property' : 'GA4 not connected' },
  ]

  const renderTrendChart = () => (
    <svg viewBox={`0 0 ${chart.W} ${chart.H}`} className="ga-svg-chart" role="img" aria-label="Performance trend chart" preserveAspectRatio="none">
      <g stroke="#e2e8f0" strokeWidth="1">
        {chart.ticks.map((t, i) => <line key={i} x1="42" y1={t.y} x2="880" y2={t.y} />)}
      </g>
      <g fill="#64748b" fontSize="11" fontFamily="DM Mono, monospace">
        {chart.ticks.map((t, i) => (
          <text key={i} x="4" y={t.y + 4}>{compact(t.v)}</text>
        ))}
      </g>
      {chart.previous && <path d={chart.previous} fill="none" stroke="#64748b" strokeWidth="2" strokeDasharray="5 5" strokeLinecap="round" />}
      {chart.area && <path d={chart.area} fill="#1d4ed8" opacity="0.1" />}
      {chart.line && <path d={chart.line} fill="none" stroke="#1d4ed8" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />}
      <g fill="#64748b" fontSize="11" fontFamily="DM Mono, monospace">
        {chart.xLabels.map((l, i) => <text key={i} x={l.x} y="214" textAnchor={i === 0 ? 'start' : i === chart.xLabels.length - 1 ? 'end' : 'middle'}>{l.label}</text>)}
      </g>
    </svg>
  )

  const funnelSteps = [
    {
      label: 'Impressions', value: n(cur.impressions), width: 100,
      sub: '100% of impressions', top: '100.00% of top', tone: 'is-primary',
    },
    {
      label: 'Ad clicks', value: n(cur.clicks),
      width: n(cur.impressions) > 0 ? Math.max(1, (n(cur.clicks) / n(cur.impressions)) * 100) : 0,
      sub: `${fmtPct(ctr)} from impressions`, top: `${fmtPct(ctr)} of top`, tone: 'is-blue',
    },
    {
      label: 'Conversions', value: n(cur.conversions),
      width: n(cur.impressions) > 0 ? Math.max(1, (n(cur.conversions) / n(cur.impressions)) * 100) : 0,
      sub: `${fmtPct(cvr)} from ad clicks`, top: `${fmtPct(n(cur.impressions) > 0 ? (n(cur.conversions) / n(cur.impressions)) * 100 : 0)} of top`, tone: 'is-primary',
    },
  ]

  return (
    <div className="social-ga">
      {toast && <div className={`ga-toast${toast.tone === 'error' ? ' is-error' : ''}`} role="status">{toast.msg}</div>}

      <header className="ga-head">
        <div className="ga-head-top">
          <div className="ga-head-copy">
            <div className="ga-title-row">
              <h1>Google Ads &amp; Analytics</h1>
              <span className={`ga-status-badge${connected ? ' is-ok' : ''}`}>
                <span className="ga-dot" /> {connected ? 'Google configured' : 'Not connected'}
              </span>
              <span className="ga-sync-meta">Last synced {timeAgo(lastSyncAt)}{lastSyncAt ? ` (${fmtDateTime(lastSyncAt)})` : ''}</span>
            </div>
            <p>Advertising performance, website traffic and attributed leads in one place. Spend, clicks and conversions come from a cached Google Ads pull; the GA4 tab reads the property directly.</p>
          </div>
          <div className="ga-head-actions">
            <button type="button" className="ga-btn ga-btn-primary" onClick={handleSync} disabled={syncing}>
              <Icon name="sync" size={15} />
              <span>{syncing ? 'Syncing…' : 'Sync now'}</span>
            </button>
            <div className="ga-export-wrap" ref={exportRef}>
              <button type="button" className="ga-btn ga-btn-outline" onClick={() => setShowExport((v) => !v)}>
                <Icon name="download" size={15} />
                <span>Export</span>
              </button>
              {showExport && (
                <div className="ga-export-menu" role="menu">
                  <button type="button" role="menuitem" onClick={() => exportCsv('campaigns')}>Campaign CSV</button>
                  <button type="button" role="menuitem" onClick={() => exportCsv('keywords')}>Keyword CSV</button>
                </div>
              )}
            </div>
            <button type="button" className="ga-btn ga-btn-outline" onClick={() => setTab('connection')}>
              <Icon name="settings" size={15} />
              <span>Connection</span>
            </button>
          </div>
        </div>

        {(syncErrors.length > 0 || (!connected && Object.keys(req).length > 0)) && (
          <div className="ga-scope-banner" role="status">
            <div className="ga-scope-copy">
              <Icon name="warning" size={15} />
              {syncErrors.length > 0 ? (
                <span>Last sync reported {syncErrors.length} scope problem{syncErrors.length === 1 ? '' : 's'}: {syncErrors.slice(0, 3).map((e) => `${e.scope || 'sync'}: ${e.message || 'failed'}`).join(' · ')}</span>
              ) : (
                <span>Google Ads is not connected yet — save the OAuth credentials to start syncing.</span>
              )}
            </div>
            <button type="button" className="ga-scope-link" onClick={() => setTab('connection')}>
              {syncErrors.length > 0 ? 'Review OAuth →' : 'Open connection →'}
            </button>
          </div>
        )}

        <div className="ga-tabs-row">
          <div className="ga-tabs" role="tablist" aria-label="Google Analytics Sections">
            {TABS.map((t) => (
              <button key={t.key} type="button" role="tab" aria-selected={tab === t.key}
                className={`ga-tab${tab === t.key ? ' is-active' : ''}`} onClick={() => setTab(t.key)}>
                <Icon name={t.icon} size={17} />
                <span>{t.label}</span>
                {t.key === 'leads' && <span className="ga-tab-count">{n(leads.total)}</span>}
              </button>
            ))}
          </div>
        </div>
      </header>

      {/* Date window filter bar */}
      <section className="ga-datebar" aria-label="Date Window">
        <div className="ga-datebar-left">
          <select className="ga-select" value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Date range">
            {RANGE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
          <span className="ga-vs-pill">vs previous {days} days</span>
          <span className="ga-range-text">
            {overview?.range ? `${fmtDay(overview.range.from)} – ${fmtDay(overview.range.to)}` : `${fmtDay(overview?.trend?.current?.[0]?.date)} – ${fmtDay(overview?.trend?.current?.[overview.trend.current.length - 1]?.date)}`}
          </span>
        </div>
        <div className="ga-datebar-right">
          <label className="ga-sample-toggle">
            <input type="checkbox" checked={sample} onChange={(e) => setSample(e.target.checked)} />
            <span>Sample data</span>
          </label>
          <button type="button" className="ga-btn ga-btn-soft" onClick={() => load()} disabled={loading}>
            <Icon name="refresh" size={15} />
            <span>{loading ? 'Refreshing…' : 'Refresh'}</span>
          </button>
        </div>
      </section>

      {loading && <div className="ga-note">Loading Google Ads data…</div>}
      {error && <div className="ga-note is-error">{error}</div>}

      {tab === 'overview' && (
        <div className="ga-panel">
          {/* 3 Highlight Insight Cards */}
          <section className="ga-insight-grid" aria-label="Key Highlights">
            <article className="ga-card ga-insight">
              <div className="ga-insight-top">
                <span className="ga-insight-icon"><Icon name="trending" size={17} /></span>
                <div className="ga-insight-copy">
                  <div className="ga-insight-label">Best return</div>
                  <p>
                    {bestReturnCampaign
                      ? <><strong>{bestReturnCampaign.dimension_label || `Campaign ${bestReturnCampaign.dimension_id}`}</strong> is returning {fmtX(bestReturnCampaign.roasValue)} on {money(bestReturnCampaign.spend)} of spend.</>
                      : 'No campaign spend recorded in this window yet.'}
                  </p>
                </div>
              </div>
              <button type="button" className="ga-link-btn" onClick={() => setTab('campaigns')}>Open campaigns →</button>
            </article>

            <article className="ga-card ga-insight">
              <div className="ga-insight-top">
                <span className="ga-insight-icon is-amber"><Icon name="warning" size={17} /></span>
                <div className="ga-insight-copy">
                  <div className="ga-insight-label is-amber">Highest cost per conversion</div>
                  <p>
                    {highCpaCampaign
                      ? <><strong>{highCpaCampaign.dimension_label || `Campaign ${highCpaCampaign.dimension_id}`}</strong> costs {money(highCpaCampaign.cpaValue)} per conversion in this window.</>
                      : 'No conversions recorded in this window yet.'}
                  </p>
                </div>
              </div>
              <button type="button" className="ga-link-btn" onClick={() => setTab('campaigns')}>Review campaign →</button>
            </article>

            <article className="ga-card ga-insight">
              <div className="ga-insight-top">
                <span className="ga-insight-icon is-blue"><Icon name="smartphone" size={17} /></span>
                <div className="ga-insight-copy">
                  <div className="ga-insight-label is-blue">{topDeviceLabel} share</div>
                  <p>
                    {topDevice
                      ? <>{topDeviceLabel} carries {Math.round((n(topDevice.spend) / deviceSpendTotal) * 100)}% of spend with a {fmtX(topDeviceRoas)} return.</>
                      : 'No device breakdown recorded yet.'}
                  </p>
                </div>
              </div>
              <a href="#ga-devices" className="ga-link-btn">Device detail →</a>
            </article>
          </section>

          {/* Marketing KPIs */}
          <section className="ga-kpi-section" aria-label="Marketing KPIs">
            <div className="ga-kpi-head">
              <h2>Marketing KPIs</h2>
              <span className="ga-kpi-range">
                {overview?.range ? `${fmtDay(overview.range.from)} – ${fmtDay(overview.range.to)}` : `Last ${days} days`}
              </span>
            </div>
            <div className="ga-hero-grid">
              {kpis.map((kpi) => (
                <article key={kpi.label} className="ga-card ga-hero-card">
                  <div className="ga-hero-top">
                    <span className="ga-muted">{kpi.label}</span>
                    <span className="ga-hero-icon"><Icon name={kpi.icon} size={16} /></span>
                  </div>
                  <div className="ga-hero-value-row">
                    <span className="ga-hero-value">{kpi.value}</span>
                    {kpi.delta && kpi.delta.text !== '—' && (
                      <span className={`ga-delta is-${kpi.tone}`}>{kpi.delta.text}</span>
                    )}
                  </div>
                  <div className="ga-hero-foot">{kpi.foot}</div>
                </article>
              ))}
            </div>
          </section>

          {/* Performance trend */}
          <section className="ga-card ga-section-card" aria-label="Performance Trend">
            <div className="ga-section-head">
              <div>
                <h2>Performance trend</h2>
                <p>{overview?.range ? `${fmtDay(overview.range.from)} – ${fmtDay(overview.range.to)} vs ${fmtDay(overview.range.prevFrom)} – ${fmtDay(overview.range.prevTo)}` : `Last ${days} days vs previous period`}</p>
              </div>
              <div className="ga-pill-tabs" role="tablist" aria-label="Trend metric">
                {METRICS.map((m) => (
                  <button key={m.key} type="button" role="tab" aria-selected={metric === m.key}
                    className={`ga-pill-tab${metric === m.key ? ' is-active' : ''}`} onClick={() => setMetric(m.key)}>
                    {m.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="ga-chart-legend">
              <div className="ga-legend-left">
                <span><i className="ga-swatch" /> Current period · {metricDef.label}</span>
                <span><i className="ga-dashes" /> Previous period</span>
              </div>
              <div className="ga-legend-right">
                <span>Current total <strong>{fmtMetric(curTotal)}</strong></span>
                <span className={`ga-delta ${trendDelta.dir}`}>{trendDelta.text}</span>
              </div>
            </div>
            <div className="ga-chart-box">
              {trendCur.length ? renderTrendChart() : <div className="ga-empty-note">No daily series yet. Once a sync caches a few days, this chart compares the current window with the previous one.</div>}
            </div>
          </section>

          {/* Funnel + Device breakdown */}
          <div className="ga-two-col">
            <section className="ga-card ga-section-card" aria-label="Click to conversion funnel">
              <div className="ga-section-head">
                <div>
                  <h2>Click → conversion funnel</h2>
                  <p>Google Ads clicks and GA4 sessions against attributed conversions</p>
                </div>
                <span className="ga-badge is-blue">Last-touch</span>
              </div>
              <div className="ga-funnel">
                {funnelSteps.map((st) => (
                  <div key={st.label} className="ga-funnel-step">
                    <div className="ga-funnel-labels">
                      <strong>{st.label}</strong>
                      <strong className="ga-funnel-value">{fmtNum(st.value)}</strong>
                    </div>
                    <div className="ga-bar-track">
                      <div className={`ga-bar-fill ${st.tone}`} style={{ width: `${Math.max(1, Math.min(100, st.width))}%` }} />
                    </div>
                    <div className="ga-funnel-sublabels">
                      <span>{st.sub}</span>
                      <span>{st.top}</span>
                    </div>
                  </div>
                ))}
              </div>
            </section>

            <section id="ga-devices" className="ga-card ga-section-card" aria-label="Device Breakdown">
              <div className="ga-section-head">
                <div>
                  <h2>Device breakdown</h2>
                  <p>Spend and conversion efficiency by screen</p>
                </div>
                <span className="ga-badge">{devices.length} devices</span>
              </div>
              {devices.length === 0 ? <div className="ga-empty-note">No device rows. Device segmentation arrives with the campaign sync.</div> : (
                <div className="ga-device-list">
                  {devices.map((d, idx) => {
                    const spend = n(d.spend)
                    const pct = Math.round((spend / deviceSpendTotal) * 100)
                    const label = String(d.dimension_label || d.dimension_id || 'Device')
                    const deviceCpa = n(d.conversions) > 0 ? (n(d.cpa) || spend / n(d.conversions)) : 0
                    return (
                      <div key={d.dimension_id || label} className="ga-device-item">
                        <div className="ga-device-top">
                          <strong>{label}</strong>
                          <span className="ga-muted">{pct}% · {money(spend)}</span>
                        </div>
                        <div className="ga-bar-track">
                          <div className={`ga-bar-fill${idx === 0 ? '' : idx === 1 ? ' is-blue' : ' is-grey'}`} style={{ width: `${Math.max(1, Math.min(100, pct))}%` }} />
                        </div>
                        <div className="ga-device-bottom">
                          <span>{fmtNum(d.conversions)} conversions · CPA {money(deviceCpa)}</span>
                          <span className="ga-device-roas">{fmtX(d.roas)}</span>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </section>
          </div>

          {/* Locations + keywords */}
          <div className="ga-two-col">
            <section className="ga-card ga-section-card" aria-label="Top Locations">
              <div className="ga-section-head">
                <div>
                  <h2>Top locations</h2>
                  <p>Where the ad spend is producing conversions</p>
                </div>
                <span className="ga-badge is-blue">{geo.length} markets</span>
              </div>
              {geo.length === 0 ? <div className="ga-empty-note">No location rows. Location names are resolved during a sync.</div> : (
                <div className="ga-rank-list">
                  {geo.slice(0, 5).map((g, i) => (
                    <div key={g.dimension_id || g.dimension_label || i} className="ga-rank-row">
                      <div className="ga-rank-left">
                        <span className={`ga-rank-num${i === 0 ? ' is-top' : ''}`}>{i + 1}</span>
                        <div>
                          <strong>{g.dimension_label || g.dimension_id || 'Location'}</strong>
                          <span>{money(g.spend)} spend · {fmtNum(g.clicks)} clicks</span>
                        </div>
                      </div>
                      <div className="ga-rank-right"><strong className={i === 0 ? 'is-green' : ''}>{fmtNum(g.conversions)} conv.</strong><span>{fmtX(g.roas)} ROAS</span></div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="ga-card ga-section-card" aria-label="Keyword Intelligence">
              <div className="ga-section-head">
                <div>
                  <h2>Keyword intelligence</h2>
                  <p>Highest spending search terms in this window</p>
                </div>
                <span className="ga-badge">{keywords.length} terms</span>
              </div>
              {keywords.length === 0 ? <div className="ga-empty-note">No keyword rows. A sync will fill it in when the account has search campaigns.</div> : (
                <div className="ga-rank-list">
                  {keywords.slice(0, 5).map((k, i) => (
                    <div key={k.dimension_id || k.dimension_label || i} className="ga-rank-row">
                      <div className="ga-rank-left">
                        <div>
                          <strong>{k.dimension_label || '—'}</strong>
                          <span>{String(k.match_type || k.status || 'SEARCH').toUpperCase()} · {money(k.spend)}</span>
                        </div>
                      </div>
                      <div className="ga-rank-right"><strong>{fmtNum(k.conversions)} conv.</strong><span>{money(k.conversionValue)}</span></div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      {tab === 'campaigns' && (
        <section className="ga-card ga-section-card" aria-label="Campaign Performance">
          <div className="ga-section-head">
            <div>
              <h2>Campaign performance</h2>
              <p>{filteredCampaigns.length} of {campaigns.length} campaigns · {fmtNum(filteredCampaigns.reduce((s, c) => s + n(c.conversions), 0))} conversions · {money(filteredCampaigns.reduce((s, c) => s + n(c.conversionValue), 0))} value</p>
            </div>
            <div className="ga-filter-row">
              <div className="ga-search-wrap">
                <Icon name="search" size={15} />
                <input type="search" placeholder="Search campaigns" aria-label="Search campaigns" value={campaignSearch} onChange={(e) => setCampaignSearch(e.target.value)} />
              </div>
              <select className="ga-select" value={campaignStatus} onChange={(e) => setCampaignStatus(e.target.value)} aria-label="Filter status">
                <option value="ALL">All statuses</option>
                <option value="ENABLED">Enabled</option>
                <option value="PAUSED">Paused</option>
              </select>
            </div>
          </div>
          {campaigns.length === 0 ? <div className="ga-empty-note">No campaigns cached. Run Sync now from the header.</div> : (
            <div className="ga-table-wrap">
              <table className="ga-table">
                <thead>
                  <tr><th>Campaign</th><th>Status</th><th className="num">Budget / Day</th><th className="num">Spend</th><th className="num">Impressions</th><th className="num">Clicks</th><th className="num">CTR</th><th className="num">Conv.</th><th className="num">CPA</th></tr>
                </thead>
                <tbody>
                  {filteredCampaigns.map((c) => (
                    <tr key={c.dimension_id}>
                      <td>
                        <div className="ga-strong">{c.dimension_label || `Campaign ${c.dimension_id}`}</div>
                        <div className="ga-mono-sub">ID {c.dimension_id}</div>
                      </td>
                      <td><span className={`ga-badge ${String(c.status).toUpperCase() === 'ENABLED' ? 'is-green' : 'is-grey'}`}>{String(c.status || 'UNKNOWN').toLowerCase()}</span></td>
                      <td className="num">{c.budget ? money(c.budget) : '—'}</td>
                      <td className="num ga-strong">{money(c.spend)}</td>
                      <td className="num">{fmtNum(c.impressions)}</td>
                      <td className="num">{fmtNum(c.clicks)}</td>
                      <td className="num">{fmtPct(c.ctr)}</td>
                      <td className="num ga-conv">{fmtNum(c.conversions)}</td>
                      <td className="num">{n(c.conversions) ? money(n(c.cpa) || n(c.spend) / n(c.conversions)) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {tab === 'leads' && (
        <section className="ga-card ga-section-card" aria-label="Google-attributed leads">
          <div className="ga-section-head">
            <div>
              <h2>Google-attributed leads</h2>
              <p>Live lead-form submissions from the Google Ads API, plus gclid attribution</p>
            </div>
            <div className="ga-filter-row">
              <span className="ga-badge is-blue">{fmtNum(leads.total)} in window</span>
              <button type="button" className="ga-btn ga-btn-primary" onClick={handleFetchLeads} disabled={syncingLeads}>
                <Icon name="sync" size={14} />
                <span>{syncingLeads ? 'Fetching…' : 'Fetch leads'}</span>
              </button>
            </div>
          </div>
          {leads.error && <div className="ga-note is-error">{leads.error}</div>}
          {(!leads.rows || leads.rows.length === 0) ? <div className="ga-empty-note">No attributed leads yet. Press Fetch leads to pull lead-form submissions from the Google Ads API.</div> : (
            <div className="ga-lead-list">
              {leads.rows.map((lead) => (
                <div key={lead.id} className="ga-lead-row">
                  <div className="ga-lead-contact">
                    <strong>{lead.name || '—'}</strong>
                    <span>{[lead.phone, lead.email].filter(Boolean).join(' · ') || '—'}</span>
                  </div>
                  <div className="ga-lead-meta">
                    <span className="ga-badge is-blue">{lead.source || 'Google Ads Lead Form'}</span>
                    <span className="ga-lead-answer">{lead.answer || '—'}</span>
                    <span className="ga-lead-date">{fmtDateTime(lead.createdAt)}</span>
                    <span className="ga-badge is-green">{lead.status || 'new'}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {tab === 'ga4' && (
        <section className="ga-card ga-section-card" aria-label="Google Analytics 4">
          <div className="ga-section-head">
            <div>
              <h2>Google Analytics 4</h2>
              <p>Web behavioural intelligence for the same window</p>
            </div>
            <span className={`ga-badge ${ga4?.ok ? 'is-green' : 'is-amber'}`}>{ga4?.ok ? 'Stream readable' : 'Not connected'}</span>
          </div>
          {ga4?.ok && ga4?.totals ? (
            <>
              <div className="ga-ga4-metrics">
                {[
                  ['Total users', fmtNum(ga4.totals.users)],
                  ['Sessions', fmtNum(ga4.totals.sessions)],
                  ['New users', fmtNum(ga4.totals.newUsers)],
                  ['Engaged sessions', fmtNum(ga4.totals.engagedSessions)],
                  ['Engagement rate', fmtPct(n(ga4.totals.engagementRate) * 100, 1)],
                  ['Key events', fmtNum(ga4.totals.keyEvents)],
                ].map(([label, value]) => (
                  <div key={label} className="ga-ga4-metric"><span className="ga-label">{label}</span><strong>{value}</strong></div>
                ))}
              </div>
              <div className="ga-two-col">
                <div>
                  <div className="ga-label" style={{ marginBottom: 8 }}>Traffic acquisition</div>
                  {(ga4.channels || []).map((ch) => (
                    <div key={ch.channel} className="ga-simple-row"><span>{ch.channel}</span><strong>{fmtNum(ch.sessions)} sessions</strong></div>
                  ))}
                </div>
                <div>
                  <div className="ga-label" style={{ marginBottom: 8 }}>Top landing pages</div>
                  {(ga4.landingPages || []).slice(0, 6).map((p) => (
                    <div key={p.page} className="ga-simple-row"><span className="ga-mono-sub">{p.page}</span><strong>{fmtNum(p.sessions)} sessions</strong></div>
                  ))}
                </div>
              </div>
            </>
          ) : (
            <div className="ga-ga4-empty">
              <div className="ga-ga4-empty-icon"><Icon name="link" size={24} /></div>
              <h3>GA4 needs one more step</h3>
              <p>{ga4?.message || 'Add the GA4 property ID under Connection. The refresh token must include the analytics.readonly scope.'}</p>
              <button type="button" className="ga-btn ga-btn-primary" onClick={() => setTab('connection')}>Configure GA4 in Connection</button>
            </div>
          )}
        </section>
      )}

      {tab === 'connection' && (
        <section className="ga-card ga-section-card" aria-label="Google Connection">
          <div className="ga-section-head ga-conn-head">
            <div>
              <h2>Google connection</h2>
              <p>Credentials are stored in the settings table and masked on read.</p>
            </div>
            <div className="ga-filter-row">
              <button type="button" className="ga-btn ga-btn-soft" onClick={handleTest} disabled={testing || !req.client_id}>
                {testing ? 'Testing…' : 'Test connection'}
              </button>
              <button type="button" className="ga-btn ga-btn-danger-ghost" onClick={handleDisconnect} disabled={disconnecting}>
                {disconnecting ? 'Removing…' : 'Disconnect'}
              </button>
              <button type="button" className="ga-btn ga-btn-primary" onClick={handleSave} disabled={saving}>
                {saving ? 'Saving…' : 'Save connection'}
              </button>
            </div>
          </div>
          <div className={`ga-conn-banner ${connected ? 'is-ok' : 'is-warn'}`}>
            {connected ? `Google Ads is connected${customer?.name ? ` — ${customer.name}` : ''}.` : 'Google Ads is not connected yet. Save the OAuth credentials below to start syncing.'}
            {lastSyncAt && <span>Last sync {timeAgo(lastSyncAt)}</span>}
          </div>
          <div className="ga-conn-checks">
            {[['OAuth client id', req.client_id], ['OAuth client secret', req.client_secret], ['Refresh token', req.refresh_token], ['Customer id', req.customer_id], ['GA4 property (optional)', req.ga4_property_id]].map(([label, ok]) => (
              <span key={label} className={`ga-check ${ok ? 'is-ok' : ''}`}>{ok ? '✓' : '–'} {label}</span>
            ))}
          </div>
          {testResult && (
            <div className={`ga-note ${testResult.ok ? 'is-ok' : 'is-warn'}`}>
              <span>Connection test {testResult.ok ? 'passed' : 'needs attention'} — OAuth: {testResult.checks?.oauth?.ok ? 'ok' : 'failed'} · Ads API: {testResult.checks?.ads?.ok ? 'ok' : 'failed'} · GA4: {testResult.checks?.ga4?.ok ? 'ok' : 'failed'}</span>
            </div>
          )}
          <div className="ga-form-grid">
            {CONFIG_FIELDS.map((field) => {
              const info = fields[field.key.toLowerCase()] || {}
              const value = draft[field.key] !== undefined ? draft[field.key] : (field.secret ? '' : (info.value || ''))
              const placeholder = field.secret
                ? (info.set ? `${info.masked || '••••••••'} (leave blank to keep)` : 'Enter secret')
                : (field.placeholder || '')
              return (
                <label key={field.key} className="ga-field">
                  <span className="ga-label">{field.label}</span>
                  <input
                    className="ga-input"
                    type={field.secret ? 'password' : 'text'}
                    autoComplete="off"
                    spellCheck={false}
                    value={value}
                    placeholder={placeholder}
                    onChange={(e) => setDraft((prev) => ({ ...prev, [field.key]: e.target.value }))}
                  />
                </label>
              )
            })}
          </div>
          <div className="ga-note">Leave a secret blank to keep the saved value. Saving new OAuth credentials verifies them against Google before storing.</div>
        </section>
      )}
    </div>
  )
}
