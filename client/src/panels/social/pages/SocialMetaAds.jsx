import { useCallback, useEffect, useMemo, useState } from 'react'
import { ResponsiveContainer, ComposedChart, Bar, Line, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts'
import { api } from '../../../api/auth'
import { API_BASE } from '../../../lib/apiBase'
import { humanizeAnswer } from '../../../utils/leadNotes'
import './socialMetaAds.css'

const apiGet = (p) => api(p, { _prefix: 'ucs' })
const apiPost = (p, b = {}) => api(p, { method: 'POST', body: JSON.stringify(b), _prefix: 'ucs' })
const safeGet = (path, fallback) => apiGet(path).catch(() => fallback)

const NGOS = ['BSCT', 'AFLF', 'MANN']
const n = (v) => Number(v) || 0
const num = (v) => n(v).toLocaleString('en-IN')
const money = (v) => `₹${n(v).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
const pct = (v) => `${n(v).toFixed(2)}%`
const rate = (a, b) => (n(b) > 0 ? n(a) / n(b) : 0)

const CONFIG_FIELDS = [
  { key: 'META_ADS_ACCESS_TOKEN', label: 'Access token', secret: true, required: true, hint: 'System user token with leads_retrieval. Starts with EAA… — not the CAPI dataset token.' },
  { key: 'META_ADS_APP_SECRET', label: 'App secret', secret: true, required: true, hint: 'Meta App → App settings → Basic → App secret.' },
  { key: 'META_ADS_APP_ID', label: 'App ID', advanced: true, hint: 'Only used to tell which app is installed on the Page.' },
  { key: 'META_ADS_AD_ACCOUNT_ID', label: 'Ad account id', advanced: true, hint: 'Only for spend and campaign insights. Lead capture works without it.' },
  { key: 'META_ADS_PAGE_ID', label: 'Page id', advanced: true, hint: 'Needed by "Subscribe Page" when Page discovery is unavailable.' },
  { key: 'META_ADS_API_VERSION', label: 'API version', advanced: true, hint: 'Leave v23.0 unless Meta requires another version.' },
]
const SOURCE_LABEL = { database: 'saved', env: '.env', whatsapp_fallback: 'WhatsApp fallback', missing: 'not set' }
const INTEREST_LABEL = { make_a_donation: 'Donation', 'csr_/_corporate_partnership': 'CSR / Corporate', learn_more_about_our_ngo: 'NGO info' }
const prettyInterest = (value) => String(value || '')
  .split(',').map((part) => part.trim()).filter(Boolean)
  .map((part) => INTEREST_LABEL[part] || part.replace(/_/g, ' ').replace(/\s+/g, ' ').trim())
  .join(' · ')
const initialsOf = (name) => String(name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('')
const prettyDate = (value) => {
  const date = value ? new Date(value) : null
  if (!date || Number.isNaN(date.getTime())) return '—'
  return date.toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: true }).toLowerCase()
}

function Icon({ name, size = 16 }) {
  const c = { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.9, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true }
  switch (name) {
    case 'bolt': return <svg {...c}><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" /></svg>
    case 'sync': return <svg {...c}><polyline points="23 4 23 10 17 10" /><polyline points="1 20 1 14 7 14" /><path d="M3.5 9a9 9 0 0 1 14.9-3.4L23 10" /><path d="M20.5 15a9 9 0 0 1-14.9 3.4L1 14" /></svg>
    case 'hourglass': return <svg {...c}><path d="M6 2h12M6 22h12M7 2v4a5 5 0 0 0 10 0V2M7 22v-4a5 5 0 0 1 10 0v4" /></svg>
    case 'download': return <svg {...c}><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" /></svg>
    case 'search': return <svg {...c}><circle cx="11" cy="11" r="7.5" /><line x1="21" y1="21" x2="16.65" y2="16.65" /></svg>
    case 'bell': return <svg {...c}><path d="M18 8a6 6 0 0 0-12 0c0 7-3 8-3 8h18s-3-1-3-8" /><path d="M13.7 21a2 2 0 0 1-3.4 0" /></svg>
    case 'check': return <svg {...c}><circle cx="12" cy="12" r="9" /><polyline points="8.5 12.5 11 15 15.5 9.5" /></svg>
    case 'chevron': return <svg {...c}><polyline points="6 9 12 15 18 9" /></svg>
    default: return null
  }
}

export default function SocialMetaAds() {
  const [days, setDays] = useState(30)
  const [status, setStatus] = useState(null)
  const [campaigns, setCampaigns] = useState([])
  const [summary, setSummary] = useState(null)
  const [analytics, setAnalytics] = useState(null)
  const [funnel, setFunnel] = useState(null)
  const [forms, setForms] = useState([])
  const [drafts, setDrafts] = useState({})
  const [webhookPages, setWebhookPages] = useState([])
  const [webhookEvents, setWebhookEvents] = useState([])
  const [metaConfig, setMetaConfig] = useState(null)
  const [configDraft, setConfigDraft] = useState({})
  const [leadAlert, setLeadAlert] = useState({ enabled: false, phones_text: '', project: 'bsct2', log: [], pending: 0, window_closed: 0, sent_24h: 0, total_24h: 0 })
  const [leadAlertDraft, setLeadAlertDraft] = useState({ enabled: false, phones: '', project: 'bsct2' })
  const [leadAlertAccounts, setLeadAlertAccounts] = useState([])
  const [savingLeadAlert, setSavingLeadAlert] = useState(false)
  const [testingLeadAlert, setTestingLeadAlert] = useState(false)
  const [savingConfig, setSavingConfig] = useState(false)
  const [showAdvanced, setShowAdvanced] = useState(false)
  const [leadRows, setLeadRows] = useState([])
  const [leadTotal, setLeadTotal] = useState(0)
  const [leadFilters, setLeadFilters] = useState({ days: 30, from: '', to: '', platform: '', form_id: '', q: '' })
  const [leadQuery, setLeadQuery] = useState('')
  const [leadLoading, setLeadLoading] = useState(false)
  const [leadPage, setLeadPage] = useState(1)
  const [showWebhookLog, setShowWebhookLog] = useState(false)
  const [showDuplicates, setShowDuplicates] = useState(false)
  const [adAccounts, setAdAccounts] = useState([])
  const [findingAccounts, setFindingAccounts] = useState(false)
  const [showConnection, setShowConnection] = useState(false)
  const [newForm, setNewForm] = useState({ form_id: '', ngo: '' })
  const [loading, setLoading] = useState(true)
  const [skeletonPreview, setSkeletonPreview] = useState(false)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [st, cm, sm, fn, fm, wp, mc, an, la, laAccounts] = await Promise.all([
        safeGet('/meta-ads/status', null),
        safeGet(`/meta-ads/campaigns?days=${days}`, []),
        safeGet(`/meta-ads/insights/summary?days=${days}`, null),
        safeGet(`/meta-ads/funnel?days=${days}`, null),
        safeGet('/meta-ads/forms', []),
        safeGet('/meta-ads/webhook/pages', { pages: [] }),
        safeGet('/meta-ads/config', null),
        safeGet(`/meta-ads/analytics?days=${days}`, null),
        safeGet('/meta-ads/lead-alerts/config', null),
        safeGet('/meta-ads/lead-alerts/accounts', []),
      ])
      setStatus(st)
      setCampaigns(Array.isArray(cm) ? cm : [])
      setSummary(sm)
      setFunnel(fn)
      setAnalytics(an)
      setForms(Array.isArray(fm) ? fm : [])
      setWebhookPages(Array.isArray(wp?.pages) ? wp.pages : [])
      setMetaConfig(mc)
      setLeadAlertAccounts(Array.isArray(laAccounts) ? laAccounts : [])
      if (la) {
        setLeadAlert((prev) => ({ ...prev, ...la }))
        setLeadAlertDraft({ enabled: Boolean(la.enabled), phones: la.phones_text || '', project: la.project || 'bsct2' })
      }
      setDrafts((prev) => {
        const next = { ...prev }
        for (const f of Array.isArray(fm) ? fm : []) {
          next[f.form_id] = { ngo: f.ngo || '', active: f.active !== false, form_name: f.form_name || '', page_id: f.page_id || '' }
        }
        return next
      })
    } catch (e) {
      setError(e?.message || 'Could not load Meta Ads')
    } finally {
      setLoading(false)
    }
  }, [days])

  useEffect(() => { load() }, [load])

  const loadLeads = useCallback(async () => {
    setLeadLoading(true)
    try {
      const params = new URLSearchParams({ days: String(leadFilters.days), limit: '200' })
      if (leadFilters.from) params.set('from', leadFilters.from)
      if (leadFilters.to) params.set('to', leadFilters.to)
      if (leadFilters.platform) params.set('platform', leadFilters.platform)
      if (leadFilters.form_id) params.set('form_id', leadFilters.form_id)
      if (leadFilters.q) params.set('q', leadFilters.q)
      const res = await safeGet(`/meta-ads/leads?${params.toString()}`, { rows: [], total: 0 })
      setLeadRows(Array.isArray(res?.rows) ? res.rows : [])
      setLeadTotal(Number(res?.total) || 0)
    } finally {
      setLeadLoading(false)
    }
  }, [leadFilters])

  useEffect(() => { loadLeads() }, [loadLeads])

  useEffect(() => {
    const t = setTimeout(() => {
      setLeadPage(1)
      setLeadFilters((prev) => (prev.q === leadQuery.trim() ? prev : { ...prev, q: leadQuery.trim() }))
    }, 350)
    return () => clearTimeout(t)
  }, [leadQuery])

  const refreshLeadAlertLog = useCallback(async () => {
    const res = await safeGet('/meta-ads/lead-alerts/log?limit=12', null)
    if (!res) return
    setLeadAlert((prev) => ({
      ...prev,
      log: Array.isArray(res.rows) ? res.rows : [],
      pending: Number(res.pending) || 0,
      window_closed: Number(res.window_closed) || 0,
      sent_24h: Number(res.sent_24h) || 0,
      total_24h: Number(res.total_24h) || 0,
    }))
  }, [])

  const saveLeadAlertSettings = async () => {
    setSavingLeadAlert(true); setError(''); setNotice('')
    try {
      const res = await apiPost('/meta-ads/lead-alerts/config', leadAlertDraft)
      const cfg = res?.config || {}
      setLeadAlert((prev) => ({ ...prev, ...cfg }))
      setLeadAlertDraft({ enabled: Boolean(cfg.enabled), phones: cfg.phones_text || '', project: cfg.project || 'bsct2' })
      setNotice('Lead alerts saved.')
      refreshLeadAlertLog()
    } catch (e) { setError(e?.message || 'Could not save lead alert settings') } finally { setSavingLeadAlert(false) }
  }

  const sendLeadAlertTest = async () => {
    setTestingLeadAlert(true); setError(''); setNotice('')
    try {
      const res = await apiPost('/meta-ads/lead-alerts/test', { phones: leadAlertDraft.phones })
      const results = Array.isArray(res?.results) ? res.results : []
      const ok = results.filter((r) => r.ok).length
      const failed = results.filter((r) => !r.ok)
      if (ok) setNotice(`Test alert sent to ${ok} number(s).`)
      if (failed.length) setError(failed.map((r) => `${r.phone}: ${r.error || 'failed'}`).join(' · '))
      refreshLeadAlertLog()
    } catch (e) { setError(e?.message || 'Test alert failed') } finally { setTestingLeadAlert(false) }
  }

  const loadWebhookEvents = useCallback(async () => {
    const suffix = showDuplicates ? '&include_duplicates=1' : ''
    const rows = await safeGet(`/meta-ads/webhook/events?limit=10${suffix}`, [])
    setWebhookEvents(Array.isArray(rows) ? rows : [])
  }, [showDuplicates])

  useEffect(() => { loadWebhookEvents() }, [loadWebhookEvents])

  const totals = summary?.totals || {}
  const analyticsTotals = analytics?.totals || {}
  const analyticsSeries = useMemo(() => (Array.isArray(analytics?.series) ? analytics.series : []), [analytics])
  const topAnswers = useMemo(() => (Array.isArray(analytics?.by_answer) ? analytics.by_answer : []), [analytics])
  const analyticsByCampaign = useMemo(() => {
    const map = new Map()
    for (const row of analytics?.by_campaign || []) map.set(String(row.campaign_id), row)
    return map
  }, [analytics])
  const analyticsByNgo = useMemo(() => (Array.isArray(analytics?.by_ngo) ? analytics.by_ngo : []), [analytics])

  const series = useMemo(() => {
    const spendByDate = new Map((Array.isArray(summary?.series) ? summary.series : []).map((r) => [String(r.date || '').slice(0, 10), r]))
    const base = analyticsSeries.length
      ? analyticsSeries.map((r) => ({ date: String(r.date), leads: n(r.leads), hot: n(r.hot), placed: n(r.placed) }))
      : (Array.isArray(summary?.series) ? summary.series : []).map((r) => ({ date: String(r.date || '').slice(0, 10), leads: n(r.crm_leads), hot: 0, placed: 0 }))
    return base.map((r) => {
      const spent = spendByDate.get(String(r.date)) || {}
      return { date: String(r.date).slice(5), spend: n(spent.spend), leads: n(r.leads), hot: n(r.hot), placed: n(r.placed) }
    })
  }, [summary, analyticsSeries])

  const runAction = async (label, path, body = {}) => {
    if (busy) return
    setBusy(label); setError(''); setNotice('')
    try {
      const res = await apiPost(path, body)
      if (label === 'leads') setNotice(`Lead sync: ${res.ingested || 0} new, ${res.duplicates || 0} already present, ${res.failed || 0} failed.`)
      else if (label === 'insights') setNotice(`Insights synced for ${res.synced || 0} campaign-day rows.`)
      else setNotice('Done')
      await load()
      await loadLeads()
    } catch (e) { setError(e?.message || 'Action failed') } finally { setBusy('') }
  }

  const handleSyncLeads = async () => {
    setSkeletonPreview(true)
    try { await runAction('leads', '/meta-ads/leads/sync', { sinceDays: 7 }) }
    finally { setSkeletonPreview(false) }
  }

  const placeUnplaced = async () => {
    if (busy) return
    setBusy('place'); setError(''); setNotice('')
    try {
      const res = await apiPost('/meta-ads/leads/place-unplaced', { days, limit: 500 })
      const skipped = Number(res.skipped) || 0
      setNotice(`Placed ${res.placed || 0} unplaced lead(s)${skipped ? `, ${skipped} skipped (invalid phone)` : ''}.`)
      await load(); await loadLeads()
    } catch (e) { setError(e?.message || 'Could not place unplaced leads') } finally { setBusy('') }
  }

  const addForm = async () => {
    const formId = newForm.form_id.trim()
    if (!formId || busy) return
    setBusy('form:new'); setError(''); setNotice('')
    try {
      const res = await apiPost('/meta-ads/forms', { form_id: formId, ngo: newForm.ngo || '', active: true })
      setNotice(`Mapped ${formId}${res.remapped ? ` — updated ${res.remapped} lead(s)` : ''}.`)
      setNewForm({ form_id: '', ngo: '' })
      await load()
    } catch (e) { setError(e?.message || 'Could not map form') } finally { setBusy('') }
  }

  const updateFormMapping = async (form, patch) => {
    if (busy) return
    setBusy(`form:${form.form_id}`); setError(''); setNotice('')
    try {
      await apiPost('/meta-ads/forms', {
        form_id: form.form_id,
        form_name: form.form_name || '',
        page_id: form.page_id || '',
        ngo: patch.ngo !== undefined ? patch.ngo : (form.ngo || ''),
        active: patch.active !== undefined ? patch.active : form.active !== false,
      })
      const fresh = await safeGet('/meta-ads/forms', [])
      setForms(Array.isArray(fresh) ? fresh : [])
      setDrafts((prev) => ({ ...prev, [form.form_id]: { ...(prev[form.form_id] || {}), ...patch } }))
      setNotice(`Updated ${form.form_name || form.form_id}.`)
      const freshStatus = await safeGet('/meta-ads/status', null)
      if (freshStatus) setStatus(freshStatus)
      await loadLeads()
    } catch (e) { setError(e?.message || 'Could not update the form') } finally { setBusy('') }
  }

  const saveConfig = async () => {
    const payload = {}
    for (const [key, value] of Object.entries(configDraft)) {
      if (String(value || '').trim()) payload[key] = String(value).trim()
    }
    if (!Object.keys(payload).length) { setError('Enter at least one value — an empty form is not saved.'); return }
    setSavingConfig(true); setError(''); setNotice('')
    try {
      const res = await apiPost('/meta-ads/config', payload)
      setMetaConfig(res.config || null)
      setConfigDraft({})
      setNotice(res.verification?.ok
        ? `Saved. Token verified as ${res.verification.name || res.verification.id}.`
        : 'Saved. Polling and the webhook now use this credential.')
      await load()
    } catch (e) { setError(e?.message || 'Could not save Meta credentials') } finally { setSavingConfig(false) }
  }

  const subscribeWebhook = async () => {
    if (busy) return
    setBusy('webhook'); setError(''); setNotice('')
    try {
      const res = await apiPost('/meta-ads/webhook/subscribe', {})
      const failed = Array.isArray(res.results) ? res.results.filter((r) => !r.ok) : []
      if (res.subscribed) setNotice(`Page subscribed to leadgen (${res.subscribed}/${res.attempted}). Meta will now deliver leads directly.`)
      else setError('No Page could be subscribed. Enter the Page id manually (META_ADS_PAGE_ID) or check the token\'s pages_manage_metadata permission.')
      if (failed.length) setError(failed.map((f) => `Page ${f.page_id}: ${f.error}`).join(' · '))
      await load()
    } catch (e) { setError(e?.message || 'Could not subscribe the Page') } finally { setBusy('') }
  }

  const autoMapForms = async () => {
    if (busy) return
    setBusy('auto-map'); setError(''); setNotice('')
    try {
      const res = await apiPost('/meta-ads/forms/auto-map', {})
      setNotice(`Auto-mapped ${res.mapped || 0} form(s); ${res.leads_updated || 0} lead(s) tagged. Fallback: ${res.fallback}.`)
      await load(); await loadLeads()
    } catch (e) { setError(e?.message || 'Auto-map failed') } finally { setBusy('') }
  }

  const fetchForms = async () => {
    setBusy('form:refresh'); setError('')
    try {
      const fresh = await apiGet('/meta-ads/forms?refresh=1')
      setForms(Array.isArray(fresh) ? fresh : [])
      setNotice('Form list refreshed from Meta.')
    } catch (e) { setError(e?.message || 'Could not refresh forms') } finally { setBusy('') }
  }

  const findAdAccounts = async () => {
    setFindingAccounts(true); setError(''); setNotice('')
    try {
      const list = await apiGet('/meta-ads/ad-accounts')
      const rows = Array.isArray(list) ? list : []
      setAdAccounts(rows)
      if (!rows.length) setError('This token cannot see any ad account. Assign one to the system user in Business Settings, then retry.')
      else if (rows.length === 1) {
        const only = rows[0]
        setConfigDraft((prev) => ({ ...prev, META_ADS_AD_ACCOUNT_ID: only.account_id || only.id }))
        setNotice(`Found ${only.name || only.id}. Press Save connection to use it.`)
      } else setNotice(`Found ${rows.length} ad accounts. Choose one below, then save.`)
    } catch (e) { setError(e?.message || 'Could not list ad accounts') } finally { setFindingAccounts(false) }
  }

  const exportLeadsCsv = () => {
    if (!leadRows.length) return
    const escape = (v) => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`
    const header = ['created_time', 'name', 'phone', 'email', 'platform', 'state', 'interest', 'form', 'campaign', 'ngo', 'inbox_url', 'lead_id']
    const lines = [header.join(',')]
    for (const r of leadRows) {
      lines.push([r.created_at, r.name, r.phone, r.email, r.platform, r.state || '', r.interest || '', r.form_name || r.form_id, r.campaign_name || r.campaign_id, r.ngo || '', r.inbox_url || '', r.id].map(escape).join(','))
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `meta-leads-${days}d.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const configured = Boolean(status?.configured)
  const insightsReady = Boolean(status?.insights)
  const connectionOpen = showConnection || !configured
  const hasAccount = Boolean(status?.checks?.ad_account)
  const webhook = status?.webhook || {}
  const callbackUrl = `${API_BASE}/webhooks/meta`
  const webhookChecks = [
    ['Access token', webhook.access_token],
    ['App secret', webhook.app_secret],
    ['Verify token', webhook.verify_token],
    ['Signature enforced', webhook.signature_enforced],
  ]
  const PAGE_SIZE = 10
  const pageCount = Math.max(1, Math.ceil(leadTotal / PAGE_SIZE))
  const safePage = Math.min(Math.max(leadPage, 1), pageCount)
  const pagedLeads = leadRows.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE)

  const leadStats = useMemo(() => {
    const todayKey = new Date().toDateString()
    let today = 0, facebook = 0, instagram = 0
    for (const lead of leadRows) {
      const created = lead.created_at ? new Date(lead.created_at) : null
      if (created && created.toDateString() === todayKey) today += 1
      if (lead.platform === 'fb') facebook += 1
      else if (lead.platform === 'ig') instagram += 1
    }
    return { total: leadRows.length, today, facebook, instagram }
  }, [leadRows])

  const leadCountByForm = useMemo(() => {
    const map = new Map()
    for (const lead of leadRows) map.set(lead.form_id, (map.get(lead.form_id) || 0) + 1)
    return map
  }, [leadRows])

  const routeForms = useMemo(() => forms
    .map((form) => ({ ...form, leads: leadCountByForm.get(form.form_id) || 0 }))
    .sort((a, b) => b.leads - a.leads)
    .slice(0, 6), [forms, leadCountByForm])

  const campaignRows = useMemo(() => {
    let base = campaigns
    if (!base.length) {
      const map = new Map()
      for (const lead of leadRows) {
        const id = lead.campaign_id || 'unknown'
        const row = map.get(id) || { campaign_id: id, campaign_name: lead.campaign_name || '', meta_leads: 0, crm_leads: 0 }
        row.meta_leads += 1; row.crm_leads += 1
        map.set(id, row)
      }
      base = [...map.values()]
    }
    return base.map((row) => {
      const a = analyticsByCampaign.get(String(row.campaign_id || row.id)) || {}
      const leads = Number(a.leads) || Number(row.crm_leads) || 0
      const placed = Number(a.placed) || 0
      return { ...row, hot: Number(a.hot) || 0, placed, leads, place_rate: leads > 0 ? placed / leads : 0 }
    })
  }, [campaigns, leadRows, analyticsByCampaign])

  const fbPct = leadStats.total ? Math.round((leadStats.facebook / leadStats.total) * 1000) / 10 : 0
  const igPct = leadStats.total ? Math.round((leadStats.instagram / leadStats.total) * 1000) / 10 : 0
  const analyticsLeads = Number(analyticsTotals.leads) || leadStats.total
  const analyticsPlaced = Number(analyticsTotals.placed) || Number(funnel?.placed_leads) || 0
  const mappedForms = Number(status?.counts?.mapped_forms) || 0
  const totalForms = Number(status?.counts?.forms) || 0
  const routePct = totalForms ? Math.round((mappedForms / totalForms) * 100) : 0
  const unmappedLeads = leadRows.filter((lead) => !lead.ngo).length
  const funnelMax = insightsReady
    ? Math.max(funnel?.impressions || 0, funnel?.clicks || 0, funnel?.meta_leads || 0, funnel?.crm_leads || 0, funnel?.placed_leads || 0, 1)
    : Math.max(analyticsLeads, Number(analyticsTotals.interested) || 0, analyticsPlaced, 1)

  const funnelSteps = insightsReady
    ? [
      { label: 'Creative impressions', value: funnel?.impressions || 0, note: 'Meta reported' },
      { label: 'Ad clicks', value: funnel?.clicks || 0, note: funnel?.clicks ? `${pct(rate(funnel.clicks, funnel.impressions) * 100)} CTR` : '—' },
      { label: 'Meta lead submits', value: funnel?.meta_leads || leadStats.total, note: `${num(leadStats.total)} ingested` },
      { label: 'CRM webhook ingestion', value: leadStats.total, note: `${num(leadStats.today)} today` },
      { label: 'Placed in SS station', value: funnel?.placed_leads || analyticsPlaced, note: 'Operator reviewed' },
    ]
    : [
      { label: 'Leads captured', value: analyticsLeads, note: `${num(leadStats.today)} today` },
      { label: 'Interested (hot)', value: Number(analyticsTotals.interested) || 0, note: `${pct(rate(analyticsTotals.interested, analyticsLeads) * 100)} of leads` },
      { label: 'Placed in station', value: analyticsPlaced, note: `${pct(rate(analyticsPlaced, analyticsLeads) * 100)} placement` },
    ]

  const qualityTotal = (Number(analyticsTotals.interested) || 0) + (Number(analyticsTotals.review) || 0) + (Number(analyticsTotals.low) || 0)
  const qualityPct = (v) => (qualityTotal ? Math.round(((Number(v) || 0) / qualityTotal) * 100) : 0)
  const placePct = analyticsLeads ? Math.round((analyticsPlaced / analyticsLeads) * 1000) / 10 : 0
  const topAnswer = topAnswers[0] || null
  const ngoTotal = analyticsByNgo.reduce((sum, row) => sum + (Number(row.leads) || 0), 0) || 1
  const topNgo = analyticsByNgo[0] || null
  const topNgoShare = topNgo ? Math.round(((Number(topNgo.leads) || 1) / ngoTotal) * 100) : 0
  const answerTotal = topAnswers.reduce((sum, row) => sum + (Number(row.count) || 0), 0) || 1
  const firstNgo = topNgo ? topNgo.ngo : '—'

  const showSkeleton = loading || skeletonPreview

  return (
    <div className="social-meta-ads">
      {/* Top Operations Header Bar */}
      <header className="sma-card sma-head sma-stagger" style={{ '--stagger': 0 }}>
        <div className="sma-head-left">
          <div className="sma-brand">M</div>
          <div className="sma-head-text">
            <div className="sma-head-title-row">
              <h1>Campaign operations &amp; performance</h1>
              <span className={`sma-pill ${configured ? 'is-sage' : 'is-amber'}`}>{configured ? 'Live syncing' : 'Not connected'}</span>
            </div>
            <p>{status?.message || 'Checking Meta connection...'} · 5-minute polling fallback on top of the webhook</p>
          </div>
        </div>
        <div className="sma-head-actions">
          <label className="sma-select-wrap">
            <select aria-label="Time window" value={days} onChange={(e) => { const v = Number(e.target.value); setDays(v); setLeadFilters((prev) => ({ ...prev, days: v })); setLeadPage(1) }}>
              <option value={30}>Last 30 days</option>
              <option value={14}>Last 14 days</option>
              <option value={7}>Last 7 days</option>
              <option value={90}>Last 90 days</option>
            </select>
            <Icon name="chevron" size={15} />
          </label>
          <button type="button" className="sma-btn" onClick={handleSyncLeads} disabled={!!busy || !status?.lead_capture}>
            <Icon name="sync" size={15} /> {busy === 'leads' ? 'Syncing…' : 'Sync leads'}
          </button>
          <button type="button" className="sma-btn" onClick={placeUnplaced} disabled={!!busy}>
            {busy === 'place' ? 'Placing…' : 'Place unplaced'}
          </button>
          <button type="button" className="sma-btn" onClick={() => runAction('insights', '/meta-ads/insights/sync', { days })} disabled={!!busy || !hasAccount}>
            {busy === 'insights' ? 'Syncing…' : 'Sync insights'}
          </button>
          <button type="button" className={`sma-btn ${skeletonPreview ? 'is-sage' : ''}`} onClick={() => setSkeletonPreview((v) => !v)}>
            <Icon name="hourglass" size={15} /> Skeleton loader
          </button>
          <button type="button" className="sma-btn is-primary" onClick={exportLeadsCsv} disabled={!leadRows.length}>
            <Icon name="download" size={15} /> Export CSV
          </button>
        </div>
      </header>

      {showSkeleton ? (
        <section className="sma-skeleton" aria-label="Loading Meta Ads metrics">
          <div className="sma-card sma-skel sma-skel-top">
            <div className="sma-skel-col" style={{ flex: 1 }}>
              <span className="sma-sk w-40" style={{ height: 16 }} />
              <span className="sma-sk w-72" style={{ height: 12 }} />
            </div>
            <div className="sma-skel-row">
              <span className="sma-sk" style={{ width: 96, height: 32 }} />
              <span className="sma-sk" style={{ width: 96, height: 32 }} />
            </div>
          </div>
          <div className="sma-skel-kpis">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="sma-card sma-skel">
                <span className="sma-sk" style={{ width: 110, height: 12 }} />
                <span className="sma-sk" style={{ width: i === 1 ? 128 : 80, height: 28 }} />
                <span className="sma-sk" style={{ width: '100%', height: 10, borderRadius: 999 }} />
              </div>
            ))}
          </div>
          <div className="sma-skel-charts">
            <div className="sma-card sma-skel" style={{ flex: 7 }}>
              <div className="sma-skel-row">
                <span className="sma-sk" style={{ width: 140, height: 16 }} />
                <span className="sma-sk" style={{ width: 160, height: 12 }} />
              </div>
              <span className="sma-sk" style={{ width: '100%', height: 180 }} />
            </div>
            <div className="sma-card sma-skel" style={{ flex: 5 }}>
              <span className="sma-sk" style={{ width: 110, height: 16 }} />
              {[100, 84, 72, 80, 64].map((w, i) => (
                <span key={i} className="sma-sk" style={{ width: `${w}%`, height: 12, borderRadius: 999 }} />
              ))}
            </div>
          </div>
        </section>
      ) : (
        <div className="sma-live">
          {/* Webhook Endpoint Banner */}
          <section className="sma-webhook sma-stagger" style={{ '--stagger': 1 }} aria-label="Webhook endpoint status">
            <div className="sma-webhook-left">
              <span className="sma-webhook-icon"><Icon name="bolt" size={18} /></span>
              <div className="sma-webhook-text">
                <div className="sma-webhook-pills">
                  <strong>Webhook endpoint</strong>
                  {webhookChecks.map(([label, ok]) => (
                    <span key={label} className="sma-webhook-pill">{ok ? '' : '✗ '}{label}</span>
                  ))}
                </div>
                <div className="sma-webhook-meta">
                  <code>POST {callbackUrl}</code>
                  <span>{webhookPages[0]?.name || 'No Page'} · {webhookPages[0]?.leadgen ? 'leadgen subscribed' : 'not subscribed'}</span>
                </div>
              </div>
            </div>
            <div className="sma-webhook-right">
              <div className="sma-webhook-counts">
                <strong>{num(unmappedLeads)} unmapped · {num(status?.webhook?.counts?.error)} errors</strong>
                <span>{num(status?.webhook?.counts?.duplicate)} duplicates filtered</span>
              </div>
              {!webhookPages[0]?.leadgen && (
                <button type="button" className="sma-btn is-light" onClick={subscribeWebhook} disabled={!!busy || !status?.lead_capture}>
                  {busy === 'webhook' ? 'Subscribing…' : 'Subscribe Page'}
                </button>
              )}
              <button type="button" className="sma-btn is-soft" onClick={() => setShowWebhookLog((v) => !v)}>
                {showWebhookLog ? 'Hide log' : 'Delivery log'}
              </button>
            </div>
          </section>

          {showWebhookLog && (
            <section className="sma-card sma-log-card">
              <label className="sma-check-label">
                <input type="checkbox" checked={showDuplicates} onChange={(e) => setShowDuplicates(e.target.checked)} />
                include duplicates
              </label>
              <div className="sma-table-wrap">
                <table className="sma-table">
                  <thead>
                    <tr><th>Lead id</th><th>Status</th><th>Platform</th><th>Form</th><th>Received</th></tr>
                  </thead>
                  <tbody>
                    {webhookEvents.map((event) => (
                      <tr key={event.meta_lead_id} title={event.error || ''}>
                        <td className="sma-mono sma-muted">{event.meta_lead_id}</td>
                        <td className={`sma-strong ${event.status === 'error' ? 'is-error' : event.status === 'ingested' ? 'is-good' : 'is-warn'}`}>{event.status}{event.error ? ' ⓘ' : ''}</td>
                        <td>{event.platform || '—'}</td>
                        <td className="sma-mono sma-muted">{event.form_id || '—'}</td>
                        <td className="sma-muted">{event.received_at ? new Date(event.received_at).toLocaleString('en-IN') : '—'}</td>
                      </tr>
                    ))}
                    {!webhookEvents.length && <tr><td colSpan={5} className="sma-empty">No deliveries logged yet.</td></tr>}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* 8 KPI Cards */}
          <section className="sma-kpis" aria-label="Meta Ads key metrics">
            <article className="sma-card sma-kpi sma-stagger" style={{ '--stagger': 2 }}>
              <div className="sma-kpi-head">
                <span>Leads Captured</span>
                <span className="sma-pill">last {days}d</span>
              </div>
              <strong className="sma-kpi-value">{num(leadStats.total)}</strong>
              <div className="sma-kpi-foot">
                <span className="sma-live-dot"><i /> {num(leadStats.today)} received today</span>
                <span>{num(totalForms)} forms tracked</span>
              </div>
            </article>

            <article className="sma-card sma-kpi sma-stagger" style={{ '--stagger': 3 }}>
              <span className="sma-kpi-label">Platform Split</span>
              <div className="sma-split-values">
                <span className="is-fb">{num(leadStats.facebook)} <small>FB</small></span>
                <em>/</em>
                <span className="is-ig">{num(leadStats.instagram)} <small>IG</small></span>
              </div>
              <div className="sma-kpi-bars">
                <div className="sma-bar"><i style={{ width: `${fbPct}%`, background: 'var(--sma-primary)' }} /><i style={{ width: `${igPct}%`, background: 'var(--sma-secondary)' }} /></div>
                <div className="sma-bar-legend">
                  <span style={{ color: 'var(--sma-primary)' }}>Facebook {fbPct}%</span>
                  <span style={{ color: 'var(--sma-secondary)' }}>Instagram {igPct}%</span>
                </div>
              </div>
            </article>

            <article className="sma-card sma-kpi sma-stagger" style={{ '--stagger': 4 }}>
              <span className="sma-kpi-label">Cost Per Lead</span>
              <div className="sma-kpi-value-row">
                <strong className="sma-kpi-value">{insightsReady ? money(totals.cpl) : '—'}</strong>
                <span>/ lead</span>
              </div>
              <div className="sma-kpi-sub">
                {insightsReady ? `${money(totals.spend)} spend across ${num(analyticsLeads)} leads` : 'Assign an ad account to load spend and CPL'}
              </div>
            </article>

            <article className="sma-card sma-kpi sma-stagger" style={{ '--stagger': 5 }}>
              <div className="sma-kpi-head">
                <span>NGO Route Efficiency</span>
                <span className="sma-pill">{num(mappedForms)} / {num(totalForms)} mapped</span>
              </div>
              <strong className="sma-kpi-value">{routePct}%</strong>
              <div className="sma-kpi-sub is-good">
                {unmappedLeads ? `${num(unmappedLeads)} lead(s) still unmapped` : '0 orphan leads — every lead has an NGO tag'}
              </div>
            </article>

            <article className="sma-card sma-kpi sma-stagger" style={{ '--stagger': 6 }}>
              <div className="sma-kpi-head">
                <span>Lead Quality</span>
                <span className="sma-pill is-amber">Hot</span>
              </div>
              <strong className="sma-kpi-value">{num(analyticsTotals.interested)}</strong>
              <div className="sma-kpi-bars">
                <div className="sma-bar">
                  <i style={{ width: `${qualityPct(analyticsTotals.interested)}%`, background: 'var(--sma-primary)' }} />
                  <i style={{ width: `${qualityPct(analyticsTotals.review)}%`, background: 'var(--sma-secondary)' }} />
                  <i style={{ width: `${qualityPct(analyticsTotals.low)}%`, background: 'var(--sma-line)' }} />
                </div>
                <div className="sma-bar-legend is-3">
                  <span>Hot {num(analyticsTotals.interested)}</span>
                  <span>Review {num(analyticsTotals.review)}</span>
                  <span>Low {num(analyticsTotals.low)} · Avg {n(analyticsTotals.avg_score)}%</span>
                </div>
              </div>
            </article>

            <article className="sma-card sma-kpi sma-stagger" style={{ '--stagger': 7 }}>
              <div className="sma-kpi-head">
                <span>Station Placement</span>
                <span className="sma-pill is-blue">{placePct}% placed</span>
              </div>
              <strong className="sma-kpi-value">{num(analyticsPlaced)}</strong>
              <div className="sma-kpi-bars">
                <div className="sma-bar"><i style={{ width: `${Math.min(100, placePct)}%`, background: 'var(--sma-primary)' }} /></div>
                <div className="sma-kpi-sub">{num(analyticsLeads)} leads · {num(analyticsTotals.mapped)} mapped to an NGO</div>
              </div>
            </article>

            <article className="sma-card sma-kpi sma-stagger" style={{ '--stagger': 8 }}>
              <span className="sma-kpi-label">Top Form Answer</span>
              {topAnswer ? (
                <>
                  <strong className="sma-kpi-text" title={humanizeAnswer(topAnswer.answer)}>{humanizeAnswer(topAnswer.answer)}</strong>
                  <div className="sma-kpi-sub">{topAnswer.question} · {num(topAnswer.count)} leads ({Math.round(((Number(topAnswer.count) || 0) / answerTotal) * 100)}%)</div>
                </>
              ) : (
                <div className="sma-kpi-sub">No custom answers captured yet.</div>
              )}
            </article>

            <article className="sma-card sma-kpi sma-stagger" style={{ '--stagger': 9 }}>
              <span className="sma-kpi-label">NGO Split</span>
              <div className="sma-kpi-value-row is-between">
                <strong className="sma-kpi-value">{num(analyticsLeads)}</strong>
                <span className="sma-pill">{firstNgo} {topNgoShare}%</span>
              </div>
              <div className="sma-kpi-sub">
                {topNgo ? (topNgoShare >= 100 ? `All active form routes mapped to ${firstNgo}` : `${firstNgo} leads ${topNgoShare}% · ${analyticsByNgo.length} NGO groups`) : 'No leads in this window.'}
              </div>
            </article>
          </section>

          {/* Daily leads vs spend + Lead funnel */}
          <section className="sma-two-col is-chart" aria-label="Performance chart and conversion funnel">
            <article className="sma-card sma-chart-card sma-stagger" style={{ '--stagger': 10 }}>
              <div className="sma-card-head">
                <div>
                  <h2>Daily leads vs spend</h2>
                  <p>{insightsReady ? `Meta spend ${money(totals.spend)} against captured leads` : 'Lead-only view — spend appears once an ad account is connected'}</p>
                </div>
                <div className="sma-chart-legend">
                  <span><i className="is-sq" style={{ background: 'var(--sma-primary)' }} />Spend</span>
                  <span><i className="is-dot" style={{ background: 'var(--sma-primary-container)' }} />Leads</span>
                  <span><i className="is-dot" style={{ background: 'var(--sma-secondary)' }} />Hot</span>
                  <span><i className="is-dot" style={{ background: 'var(--sma-tertiary)' }} />Placed</span>
                </div>
              </div>
              {series.length ? (
                <div className="sma-chart">
                  <ResponsiveContainer>
                    <ComposedChart data={series} margin={{ top: 8, right: 4, left: -14, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                      <XAxis dataKey="date" tick={{ fontSize: 9.5, fill: '#475569', fontFamily: 'DM Mono, monospace' }} axisLine={{ stroke: '#64748b' }} tickLine={false} interval="preserveStartEnd" />
                      <YAxis yAxisId="left" tick={{ fontSize: 9.5, fill: '#475569', fontFamily: 'DM Mono, monospace' }} axisLine={false} tickLine={false} />
                      <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 9.5, fill: '#475569', fontFamily: 'DM Mono, monospace' }} axisLine={false} tickLine={false} allowDecimals={false} />
                      <Tooltip contentStyle={{ fontSize: 12, borderRadius: 10, border: '1px solid #e2e8f0' }} />
                      <Bar yAxisId="left" dataKey="spend" name="Spend" fill="#1d4ed8" opacity={0.9} radius={[3, 3, 0, 0]} />
                      <Line yAxisId="right" type="monotone" dataKey="leads" name="Leads" stroke="#2563eb" strokeWidth={2.2} dot={false} />
                      <Line yAxisId="right" type="monotone" dataKey="hot" name="Hot" stroke="#b45309" strokeWidth={2} dot={false} />
                      <Line yAxisId="right" type="monotone" dataKey="placed" name="Placed" stroke="#0284c7" strokeWidth={2} dot={false} />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <div className="sma-empty">No leads in this window yet.</div>
              )}
              <div className="sma-card-foot-line">
                <span>Attribution: 7-day click / 1-day view</span>
                <span>Meta insights refresh every 45 min</span>
              </div>
            </article>

            <article className="sma-card sma-funnel-card sma-stagger" style={{ '--stagger': 11 }}>
              <div className="sma-card-head">
                <div>
                  <h2>Lead funnel</h2>
                  <p>{insightsReady ? 'Impressions down to SS station placement' : 'Captured leads down to SS station placement'}</p>
                </div>
              </div>
              <div className="sma-funnel-list">
                {funnelSteps.map((step, index) => {
                  const width = Math.max(step.value > 0 ? 6 : 0, Math.round((step.value / funnelMax) * 100))
                  const opacity = [0.32, 0.5, 0.72, 1, 1][index] || 0.75
                  const bg = index >= 3 ? 'var(--sma-primary)' : `rgba(29, 78, 216, ${opacity})`
                  return (
                    <div className="sma-funnel-step" key={step.label}>
                      <div className="sma-funnel-head">
                        <span>{index + 1}. {step.label}</span>
                        <em>{num(step.value)}</em>
                      </div>
                      <div className="sma-bar is-tall"><i style={{ width: `${width}%`, background: bg }} /></div>
                      <div className="sma-funnel-note">{step.note}</div>
                    </div>
                  )
                })}
              </div>
              <div className="sma-card-foot-line">
                <span>Meta → CRM: <strong style={{ color: 'var(--sma-primary)' }}>{analyticsLeads ? '100%' : '—'}</strong></span>
                <span>Placed: <strong>{num(analyticsPlaced)}</strong> · {placePct}%</span>
              </div>
            </article>
          </section>

          {/* Chosen Form Answers */}
          <section className="sma-card sma-stagger" style={{ '--stagger': 12 }} aria-label="Chosen form answers">
            <div className="sma-card-head">
              <div>
                <h2>Chosen form answers</h2>
                <p>What people actually selected on the lead forms (last {days} days)</p>
              </div>
              <span className="sma-pill">{num(answerTotal)} answers</span>
            </div>
            <div className="sma-table-wrap">
              <table className="sma-table">
                <thead>
                  <tr><th>Answer</th><th>Question</th><th className="num">Leads</th><th className="num">Share</th></tr>
                </thead>
                <tbody>
                  {topAnswers.map((row) => {
                    const share = Math.round(((Number(row.count) || 0) / answerTotal) * 100)
                    return (
                      <tr key={`${row.question}|${row.answer}`}>
                        <td className="sma-strong">{humanizeAnswer(row.answer)}</td>
                        <td className="sma-muted sma-clip" title={row.question}>{row.question}</td>
                        <td className="num sma-strong">{num(row.count)}</td>
                        <td className="num sma-muted">{share}%</td>
                      </tr>
                    )
                  })}
                  {!topAnswers.length && <tr><td colSpan={4} className="sma-empty">No custom answers captured yet.</td></tr>}
                </tbody>
              </table>
            </div>
          </section>

          {/* Form → NGO Routing */}
          <section className="sma-card sma-stagger" style={{ '--stagger': 13 }} aria-label="Form to NGO routing">
            <div className="sma-card-head is-wrap">
              <div>
                <div className="sma-title-pills">
                  <h2>Form → NGO routing</h2>
                  <span className="sma-pill is-sage">{num(mappedForms)} live bindings</span>
                </div>
                <p>A lead from a mapped form inherits the [Account:] tag and an SS station suggestion.</p>
              </div>
              <div className="sma-head-actions-sm">
                <button type="button" className="sma-btn is-sm" onClick={fetchForms} disabled={!!busy || !status?.lead_capture}>
                  {busy === 'form:refresh' ? 'Refreshing…' : 'Fetch forms'}
                </button>
                <button type="button" className="sma-btn is-sm is-soft" onClick={autoMapForms} disabled={!!busy || !status?.lead_capture}>
                  {busy === 'auto-map' ? 'Mapping…' : 'Auto-map'}
                </button>
              </div>
            </div>

            <div className="sma-bind-row">
              <input
                className="sma-input"
                placeholder="Meta form id"
                aria-label="Meta form id"
                value={newForm.form_id}
                onChange={(e) => setNewForm((prev) => ({ ...prev, form_id: e.target.value }))}
              />
              <label className="sma-select-wrap sma-select-plain">
                <select aria-label="Choose NGO for form binding" value={newForm.ngo} onChange={(e) => setNewForm((prev) => ({ ...prev, ngo: e.target.value }))}>
                  <option value="">Choose NGO</option>
                  {NGOS.map((ngo) => <option key={ngo} value={ngo}>{ngo}</option>)}
                </select>
                <Icon name="chevron" size={15} />
              </label>
              <button type="button" className="sma-btn is-primary" onClick={addForm} disabled={!!busy || !newForm.form_id.trim()}>
                {busy === 'form:new' ? 'Mapping…' : 'Bind route'}
              </button>
            </div>

            <div className="sma-route-grid">
              {routeForms.map((form) => {
                const draft = drafts[form.form_id] || {}
                const active = draft.active !== false
                const ngo = form.ngo || ''
                return (
                  <article className="sma-route-card" key={form.form_id}>
                    <div className="sma-route-top">
                      <div className="sma-route-info">
                        <div className="sma-route-name-row">
                          <span className="sma-route-name" title={form.form_name || form.form_id}>{form.form_name || '(unnamed form)'}</span>
                          <label className={`sma-ngo-pill ${ngo ? '' : 'is-warn'}`} title="Change NGO route">
                            <select value={ngo} onChange={(e) => updateFormMapping(form, { ngo: e.target.value })} disabled={!!busy}>
                              <option value="">Unmapped</option>
                              {NGOS.map((option) => <option key={option} value={option}>{option}</option>)}
                            </select>
                          </label>
                        </div>
                        <div className="sma-route-id">{form.form_id}</div>
                      </div>
                      <input type="checkbox" checked={active} onChange={(e) => updateFormMapping(form, { active: e.target.checked })} disabled={!!busy} aria-label={`Toggle ${form.form_name || form.form_id} route`} />
                    </div>
                    <div className="sma-route-foot">
                      <span>Leads: <strong>{num(form.leads)}</strong></span>
                      <span className={active ? 'is-active' : 'is-paused'}>● {active ? 'Active' : 'Paused'}</span>
                    </div>
                  </article>
                )
              })}
              {!routeForms.length && <div className="sma-empty sma-route-empty">No forms loaded yet. Press <b>Fetch forms</b>.</div>}
            </div>
          </section>

          {/* Lead Alerts · WhatsApp */}
          <section className="sma-card sma-stagger" style={{ '--stagger': 14 }} aria-label="Lead alerts via WhatsApp">
            <div className="sma-card-head is-wrap">
              <div className="sma-alert-title">
                <span className="sma-alert-icon"><Icon name="bell" size={18} /></span>
                <div>
                  <h2>Lead alerts · WhatsApp</h2>
                  <p>Meta (seconds) + Google (≤ 2 min) — instant alert per new lead</p>
                </div>
              </div>
              <button
                type="button"
                className={`sma-pill is-btn ${leadAlertDraft.enabled ? 'is-sage' : 'is-muted'}`}
                onClick={() => setLeadAlertDraft((prev) => ({ ...prev, enabled: !prev.enabled }))}
              >
                <Icon name="check" size={14} /> {leadAlertDraft.enabled ? 'Enabled' : 'Disabled'}
              </button>
            </div>

            <div className="sma-alert-grid">
              <label className="sma-field sma-col-8">
                <span>WhatsApp Numbers</span>
                <input
                  className="sma-input sma-mono"
                  placeholder="919812345678, 919812345679"
                  value={leadAlertDraft.phones}
                  onChange={(e) => setLeadAlertDraft((prev) => ({ ...prev, phones: e.target.value }))}
                />
              </label>
              <label className="sma-field sma-col-4">
                <span>Sending Account</span>
                <span className="sma-select-wrap sma-select-plain">
                  <select value={leadAlertDraft.project} onChange={(e) => setLeadAlertDraft((prev) => ({ ...prev, project: e.target.value }))}>
                    {!leadAlertAccounts.length && <option value={leadAlertDraft.project}>{leadAlertDraft.project}</option>}
                    {leadAlertAccounts.map((account) => (
                      <option key={account.id} value={account.project}>{account.name || account.project}</option>
                    ))}
                    {leadAlertAccounts.length > 0 && !leadAlertAccounts.some((account) => account.project === leadAlertDraft.project) && (
                      <option value={leadAlertDraft.project}>{leadAlertDraft.project} (current)</option>
                    )}
                  </select>
                  <Icon name="chevron" size={15} />
                </span>
              </label>
            </div>

            <div className="sma-alert-actions">
              <div className="sma-head-actions-sm">
                <button type="button" className="sma-btn is-primary" onClick={saveLeadAlertSettings} disabled={savingLeadAlert}>
                  {savingLeadAlert ? 'Saving…' : 'Save settings'}
                </button>
                <button type="button" className="sma-btn" onClick={sendLeadAlertTest} disabled={testingLeadAlert}>
                  {testingLeadAlert ? 'Sending…' : 'Send test alert'}
                </button>
              </div>
              <div className="sma-alert-chips">
                <span className="sma-pill">SENT · 24H {num(leadAlert.sent_24h || 0)}</span>
                <span className="sma-pill is-amber">PENDING {num(leadAlert.pending || 0)}</span>
                <span className="sma-pill is-error">WINDOW CLOSED {num(leadAlert.window_closed || 0)}</span>
              </div>
            </div>

            {(leadAlert.pending > 0 || leadAlert.window_closed > 0) && (
              <div className="sma-note is-warn">
                {num(leadAlert.pending)} alert(s) pending{leadAlert.window_closed ? ` · ${num(leadAlert.window_closed)} ka 24h window band hai` : ''}. Us number se business ko ek “Hi” bhejne par retry automatically deliver ho jayega.
              </div>
            )}

            <div className="sma-alert-log">
              {leadAlert.log?.length > 0 ? (
                leadAlert.log.slice(0, 8).map((row) => {
                  const isGoogle = /google/i.test(String(row.source || ''))
                  const status = String(row.status || '')
                  return (
                    <div className="sma-alert-row" key={row.id}>
                      <span className="sma-alert-time">{prettyDate(row.created_at)}</span>
                      <span className="sma-alert-lead">
                        <strong>{row.lead_name || '—'}</strong>
                        {row.lead_phone ? <em> · {row.lead_phone}</em> : null}
                      </span>
                      <span className={`sma-pill ${isGoogle ? 'is-amber' : 'is-blue'}`}>{isGoogle ? 'Google' : 'Meta'}</span>
                      <span className="sma-alert-number">{row.phone}</span>
                      <span
                        className={`sma-pill ${status === 'sent' ? '' : status === 'window_closed' ? 'is-amber' : 'is-error'}`}
                        title={row.error || ''}
                      >
                        {status === 'sent' ? 'Sent' : status === 'window_closed' ? 'Window closed' : status === 'pending' ? 'Pending' : status}
                      </span>
                    </div>
                  )
                })
              ) : (
                <div className="sma-empty">Abhi koi delivery nahi. “Send test alert” dabao ya naya lead aane do.</div>
              )}
            </div>
          </section>

          {/* Campaign Performance */}
          <section className="sma-card sma-stagger" style={{ '--stagger': 15 }} aria-label="Campaign performance">
            <div className="sma-card-head is-wrap">
              <div className="sma-title-pills">
                <h2>Campaign performance</h2>
                <span className="sma-pill">{campaignRows.length} campaign(s)</span>
              </div>
              <p>{insightsReady ? 'Live attribution and cost ratios' : 'Lead counts only — spend needs an ad account'}</p>
            </div>
            <div className="sma-table-wrap">
              <table className="sma-table sma-table-wide">
                <thead>
                  <tr>
                    <th>Campaign</th><th>Status</th><th className="num">Spend</th><th className="num">Impressions</th>
                    <th className="num">Clicks</th><th className="num">Meta Leads</th><th className="num">CRM Leads</th>
                    <th className="num">Hot</th><th className="num">Placed</th><th className="num">Place %</th>
                    <th className="num">CPL</th><th className="num">CTR</th>
                  </tr>
                </thead>
                <tbody>
                  {campaignRows.map((row) => {
                    const status = String(row.status || 'active').toLowerCase()
                    const active = status === 'active'
                    return (
                      <tr key={row.campaign_id || row.id}>
                        <td>
                          <div className="sma-strong sma-clip" title={row.campaign_name || row.name || row.campaign_id}>
                            {row.campaign_name || row.name || `Campaign ${row.campaign_id || row.id}`}
                          </div>
                          <div className="sma-mono sma-muted sma-small">{row.campaign_id || row.id}</div>
                        </td>
                        <td><span className={`sma-pill ${active ? '' : 'is-muted'}`}>{status}</span></td>
                        <td className="num sma-mono">{row.spend != null ? money(row.spend) : '—'}</td>
                        <td className="num sma-mono">{row.impressions != null ? num(row.impressions) : '—'}</td>
                        <td className="num sma-mono">{row.clicks != null ? num(row.clicks) : '—'}</td>
                        <td className="num sma-strong">{num(row.meta_leads)}</td>
                        <td className="num sma-strong is-green">{num(row.crm_leads)}</td>
                        <td className="num sma-strong is-amber">{num(row.hot)}</td>
                        <td className="num sma-strong is-blue">{num(row.placed)}</td>
                        <td className="num sma-mono">{row.place_rate ? pct(row.place_rate * 100) : (row.leads ? '0.00%' : '—')}</td>
                        <td className="num sma-mono">{row.cpl ? money(row.cpl) : '—'}</td>
                        <td className="num sma-mono">{row.ctr ? pct(row.ctr) : '—'}</td>
                      </tr>
                    )
                  })}
                  {!campaignRows.length && <tr><td colSpan={12} className="sma-empty">No campaigns yet.</td></tr>}
                </tbody>
              </table>
            </div>
          </section>

          {/* Lead Ingestion Stream */}
          <section className="sma-card sma-stagger" style={{ '--stagger': 16 }} aria-label="Lead ingestion stream">
            <div className="sma-card-head is-wrap">
              <div className="sma-title-pills">
                <h2>Lead ingestion stream</h2>
                <span className="sma-pill">{num(leadTotal)} records</span>
              </div>
              <span className="sma-stream-count">Showing {pagedLeads.length} of {num(leadTotal)}</span>
            </div>
            <div className="sma-stream-filters">
              <label className="sma-select-wrap">
                <select
                  aria-label="Filter stream by platform"
                  value={leadFilters.platform}
                  onChange={(e) => { setLeadPage(1); setLeadFilters((prev) => ({ ...prev, platform: e.target.value })) }}
                >
                  <option value="">All platforms</option>
                  <option value="fb">Facebook</option>
                  <option value="ig">Instagram</option>
                </select>
                <Icon name="chevron" size={15} />
              </label>
              <div className="sma-search-box">
                <Icon name="search" size={15} />
                <input
                  type="search"
                  placeholder="Search name, phone or email..."
                  aria-label="Search leads"
                  value={leadQuery}
                  onChange={(e) => setLeadQuery(e.target.value)}
                />
              </div>
            </div>
            <div className="sma-table-wrap">
              <table className="sma-table sma-stream-table">
                <thead>
                  <tr>
                    <th>Received</th><th>Lead</th><th>Platform</th><th>Contact</th><th>State</th>
                    <th>Interest</th><th>Campaign</th><th>NGO</th><th className="num">Inbox</th>
                  </tr>
                </thead>
                <tbody>
                  {pagedLeads.map((lead) => {
                    const isIg = lead.platform === 'ig'
                    return (
                      <tr key={lead.id}>
                        <td className="sma-mono sma-muted sma-nowrap">{prettyDate(lead.created_at)}</td>
                        <td>
                          <div className="sma-lead-cell">
                            <span className={`sma-avatar ${isIg ? 'is-ig' : ''}`}>{initialsOf(lead.name)}</span>
                            <span className="sma-strong sma-clip" title={lead.name}>{lead.name || '(no name)'}</span>
                          </div>
                        </td>
                        <td><span className={`sma-pill ${isIg ? 'is-amber' : 'is-blue'}`}>{isIg ? 'Instagram' : 'Facebook'}</span></td>
                        <td className="sma-mono">
                          {lead.phone ? <a className="sma-phone" href={`tel:${lead.phone}`}>{lead.phone}</a> : <span className="sma-muted">—</span>}
                          {lead.email && <span className="sma-email" title={lead.email}>{lead.email}</span>}
                        </td>
                        <td className="sma-muted sma-upper">{lead.state || '—'}</td>
                        <td>{prettyInterest(lead.interest) ? <span className="sma-chip-soft">{prettyInterest(lead.interest)}</span> : <span className="sma-muted">—</span>}</td>
                        <td>
                          <div className="sma-strong sma-clip" title={lead.form_name || lead.form_id}>{lead.form_name || lead.campaign_name || lead.form_id || '—'}</div>
                          <div className="sma-mono sma-muted sma-small">{lead.campaign_id || lead.form_id || ''}</div>
                        </td>
                        <td>{lead.ngo ? <span className="sma-pill">{lead.ngo}</span> : <span className="sma-small is-warn">unmapped</span>}</td>
                        <td className="num">
                          {lead.inbox_url
                            ? <a className="sma-link" href={lead.inbox_url} target="_blank" rel="noreferrer">Open</a>
                            : <span className="sma-muted">—</span>}
                        </td>
                      </tr>
                    )
                  })}
                  {!pagedLeads.length && (
                    <tr><td colSpan={9} className="sma-empty">{leadLoading ? 'Loading leads…' : 'No leads for these filters.'}</td></tr>
                  )}
                </tbody>
              </table>
            </div>
            <div className="sma-stream-foot">
              <span className="sma-mono">{leadTotal ? `${(safePage - 1) * PAGE_SIZE + 1}–${Math.min(safePage * PAGE_SIZE, leadTotal)} of ${num(leadTotal)}` : '0 leads'}</span>
              <div className="sma-pager">
                <button type="button" className="sma-btn is-sm" onClick={() => setLeadPage((p) => Math.max(1, p - 1))} disabled={safePage <= 1}>Previous</button>
                <span className="sma-pager-label">{safePage} / {pageCount}</span>
                <button type="button" className="sma-btn is-sm" onClick={() => setLeadPage((p) => Math.min(pageCount, p + 1))} disabled={safePage >= pageCount}>Next</button>
              </div>
            </div>
          </section>

          {/* Meta Connection Footer Card */}
          <form className="sma-card sma-stagger" style={{ '--stagger': 17 }} onSubmit={(e) => { e.preventDefault(); if (!savingConfig && !busy) saveConfig() }}>
            <div className="sma-card-head is-wrap">
              <div>
                <h2>Meta connection</h2>
                <p>Access token and app secret live in the database (like WhatsApp accounts). The verify token stays in .env.</p>
              </div>
              <div className="sma-head-actions-sm">
                <button type="button" className="sma-btn" onClick={() => setShowConnection((v) => !v)}>
                  {showConnection ? 'Hide' : 'Edit'}
                </button>
                <button type="submit" className="sma-btn is-primary" disabled={savingConfig || !!busy}>
                  {savingConfig ? 'Saving…' : 'Save connection'}
                </button>
              </div>
            </div>
            {connectionOpen && (
              <div className="sma-connection-body">
                <div className="sma-config-grid">
                  {CONFIG_FIELDS.filter((f) => !f.advanced).map((field) => (
                    <ConfigField key={field.key} field={field} info={metaConfig?.fields?.[field.key.toLowerCase()]} value={configDraft[field.key]} onChange={(v) => setConfigDraft((prev) => ({ ...prev, [field.key]: v }))} />
                  ))}
                </div>
                <div className="sma-advanced-row">
                  <button type="button" className="sma-link-btn" onClick={() => setShowAdvanced((v) => !v)}>
                    {showAdvanced ? '− Hide optional settings' : '+ Optional settings (ad account, page id, API version)'}
                  </button>
                  {showAdvanced && (
                    <div className="sma-advanced-body">
                      <div className="sma-config-grid">
                        {CONFIG_FIELDS.filter((f) => f.advanced).map((field) => (
                          <ConfigField key={field.key} field={field} info={metaConfig?.fields?.[field.key.toLowerCase()]} value={configDraft[field.key]} onChange={(v) => setConfigDraft((prev) => ({ ...prev, [field.key]: v }))} />
                        ))}
                      </div>
                      <div className="sma-adaccounts-row">
                        <button type="button" className="sma-btn is-sm" onClick={findAdAccounts} disabled={findingAccounts || !status?.lead_capture}>
                          {findingAccounts ? 'Searching…' : 'Find ad accounts'}
                        </button>
                        {adAccounts.length > 1 && (
                          <select className="sma-input" value={configDraft.META_ADS_AD_ACCOUNT_ID || ''} onChange={(e) => setConfigDraft((prev) => ({ ...prev, META_ADS_AD_ACCOUNT_ID: e.target.value }))}>
                            <option value="">Choose ad account…</option>
                            {adAccounts.map((account) => (
                              <option key={account.id} value={account.account_id || account.id}>{account.name || account.id} ({account.account_id || account.id})</option>
                            ))}
                          </select>
                        )}
                        <span className="sma-small sma-muted">Needs the ad account assigned to the system user in Business Settings.</span>
                      </div>
                    </div>
                  )}
                </div>
                <div className={`sma-note ${metaConfig?.verify_token_in_env ? '' : 'is-warn'}`}>
                  Verify token is read from <code>.env</code> only ({metaConfig?.verify_token_in_env ? 'currently set ✓' : 'missing ✗'}) — it is the value you paste into Meta's webhook form.
                </div>
              </div>
            )}
          </form>

          {error && <div className="sma-note is-error">{error}</div>}
          {notice && <div className="sma-note is-good">{notice}</div>}
        </div>
      )}
    </div>
  )
}

function sourceTone(info) {
  if (!info) return 'is-muted'
  if (info.source === 'database' || info.source === 'env') return 'is-good'
  if (info.source === 'whatsapp_fallback') {
    return info.key === 'META_ADS_APP_ID' || info.key === 'META_ADS_API_VERSION' ? 'is-muted' : 'is-warn'
  }
  return 'is-error'
}

function ConfigField({ field, info, value, onChange }) {
  return (
    <label className="sma-field">
      <span className="sma-field-label">
        {field.label}
        {field.required && <b>*</b>}
        <em className={`sma-source ${sourceTone(info)}`}>{SOURCE_LABEL[info?.source] || 'unknown'}</em>
      </span>
      <input
        className="sma-input"
        type={field.secret ? 'password' : 'text'}
        autoComplete="off"
        placeholder={info?.masked || info?.value || ''}
        value={value || ''}
        onChange={(e) => onChange(e.target.value)}
      />
      <span className="sma-field-hint">{field.hint}</span>
    </label>
  )
}
