import { useCallback, useEffect, useMemo, useState } from 'react'
import { fetchSocialLeadsOverview } from '../../../api/socialLeads'
import './socialLeads.css'

// Social Media panel → Leads Report (design-matched to the Leads Report mockup).
// All figures come from the backend aggregation; the report only slices them.

const num = (n) => Number(n || 0).toLocaleString('en-IN')
const pct = (n) => `${Math.round((Number(n) || 0) * 1000) / 10}%`
const money = (n) => {
  if (n == null || Number.isNaN(Number(n))) return '—'
  return Number(n).toLocaleString('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 })
}
const safe = (n, d = 0) => (Number.isFinite(Number(n)) ? Number(n) : d)
const fmtDateTime = (d) => {
  if (!d) return '—'
  const dt = new Date(d)
  if (Number.isNaN(dt.getTime())) return '—'
  return dt.toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: true }).toLowerCase()
}

const SOURCE_COLOR = {
  meta: '#0284c7',
  google: '#b45309',
  whatsapp: '#1d4ed8',
  email: '#64748b',
  linkedin: '#7C3AED',
}
const SOURCE_LABEL = {
  meta: 'Meta',
  google: 'Google',
  whatsapp: 'WhatsApp',
  email: 'Email replies',
  linkedin: 'LinkedIn',
}
const SOURCE_BADGE = {
  meta: 'is-meta',
  google: 'is-google',
  whatsapp: 'is-whatsapp',
  email: 'is-email',
  linkedin: 'is-linkedin',
}
function Icon({ name, size = 16 }) {
  const c = {
    width: size, height: size, viewBox: '0 0 24 24', fill: 'none',
    stroke: 'currentColor', strokeWidth: 1.9, strokeLinecap: 'round',
    strokeLinejoin: 'round', 'aria-hidden': true,
  }
  switch (name) {
    case 'groups': return <svg {...c}><circle cx="9" cy="8" r="3.2" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0" /><path d="M16 5.2a3 3 0 0 1 0 5.6" /><path d="M17.5 14.2A5.5 5.5 0 0 1 21.5 19.5" /></svg>
    case 'share': return <svg {...c}><circle cx="18" cy="5" r="2.5" /><circle cx="6" cy="12" r="2.5" /><circle cx="18" cy="19" r="2.5" /><line x1="8.2" y1="10.8" x2="15.8" y2="6.3" /><line x1="8.2" y1="13.2" x2="15.8" y2="17.7" /></svg>
    case 'payments': return <svg {...c}><rect x="2.5" y="5" width="19" height="14" rx="2" /><path d="M2.5 10h19" /><path d="M6 15h4" /></svg>
    case 'insights': return <svg {...c}><path d="M3 3v18h18" /><path d="m7 14 3-3 3 3 4-6" /></svg>
    case 'check': return <svg {...c}><circle cx="12" cy="12" r="9" /><polyline points="8.5 12.5 11 15 15.5 9.5" /></svg>
    case 'refresh': return <svg {...c}><polyline points="23 4 23 10 17 10" /><polyline points="1 20 1 14 7 14" /><path d="M3.5 9a9 9 0 0 1 14.9-3.4L23 10" /><path d="M20.5 15a9 9 0 0 1-14.9 3.4L1 14" /></svg>
    case 'download': return <svg {...c}><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" /></svg>
    case 'mail': return <svg {...c}><rect x="2.5" y="4.5" width="19" height="15" rx="2" /><path d="m3 7 9 6 9-6" /></svg>
    case 'chat': return <svg {...c}><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" /></svg>
    default: return null
  }
}

function SourceBadge({ sourceKey, text }) {
  const key = sourceKey || 'other'
  return <span className={`sl-source-badge ${SOURCE_BADGE[key] || 'is-email'}`}>{SOURCE_LABEL[key] || text || '—'}</span>
}

function LeadsReportSkeleton() {
  return (
    <div className="social-leads" aria-busy="true" aria-label="Loading leads overview">
      <header className="sl-page-head">
        <div>
          <h1>Leads Report</h1>
          <p>Cross-channel lead ingestion, conversion funnel, campaign attribution, and live inbound feed.</p>
        </div>
        <span className="sl-skel sl-skel-pill" />
      </header>

      <section className="sl-card sl-filters sl-skel-card">
        <div className="sl-filter-row">
          <span className="sl-skel sl-skel-control is-date" />
          <span className="sl-skel sl-skel-control" />
          <span className="sl-skel sl-skel-control" />
          <span className="sl-skel sl-skel-control" />
        </div>
        <div className="sl-filter-foot">
          <span className="sl-skel sl-skel-line" style={{ width: 230 }} />
          <div className="sl-filter-actions">
            <span className="sl-skel sl-skel-btn" />
            <span className="sl-skel sl-skel-btn is-short" />
            <span className="sl-skel sl-skel-btn is-primary" />
          </div>
        </div>
      </section>

      <section className="sl-kpi-section">
        <div className="sl-card sl-skel-hero sl-skel-card">
          <div className="sl-skel-row">
            <div style={{ flex: 1 }}>
              <span className="sl-skel sl-skel-line" style={{ width: '42%' }} />
              <span className="sl-skel sl-skel-title" style={{ width: '58%' }} />
            </div>
            <span className="sl-skel sl-skel-icon" />
          </div>
          <div className="sl-skel-tiles">
            <span className="sl-skel sl-skel-tile" />
            <span className="sl-skel sl-skel-tile" />
          </div>
        </div>
        <div className="sl-kpi-grid">
          {[0, 1, 2, 3].map((i) => (
            <div className="sl-card sl-skel-card" key={i}>
              <div className="sl-skel-row">
                <span className="sl-skel sl-skel-line" style={{ width: '38%' }} />
                <span className="sl-skel sl-skel-icon is-sm" />
              </div>
              <span className="sl-skel sl-skel-title" style={{ width: '52%' }} />
              <span className="sl-skel sl-skel-line" style={{ width: '100%' }} />
              <span className="sl-skel sl-skel-line" style={{ width: '76%' }} />
            </div>
          ))}
        </div>
      </section>

      <section className="sl-outreach-grid">
        {[0, 1].map((i) => (
          <div className="sl-card sl-skel-card" key={i}>
            <div className="sl-skel-row">
              <span className="sl-skel sl-skel-line" style={{ width: '42%' }} />
              <span className="sl-skel sl-skel-pill is-sm" />
            </div>
            <span className="sl-skel sl-skel-title" style={{ width: '48%' }} />
            <span className="sl-skel sl-skel-line" style={{ width: '100%' }} />
            <span className="sl-skel sl-skel-line" style={{ width: '70%' }} />
          </div>
        ))}
      </section>

      <section className="sl-two-col">
        <div className="sl-card sl-skel-card">
          <div className="sl-skel-row">
            <div style={{ flex: 1 }}>
              <span className="sl-skel sl-skel-line" style={{ width: '45%' }} />
              <span className="sl-skel sl-skel-line" style={{ width: '65%' }} />
            </div>
            <span className="sl-skel sl-skel-pill is-sm" />
          </div>
          <span className="sl-skel sl-skel-chart" />
        </div>
        <div className="sl-card sl-skel-card">
          {[0, 1, 2].map((i) => (
            <span className="sl-skel sl-skel-channel" key={i} />
          ))}
        </div>
      </section>

      <section className="sl-two-col is-funnel">
        <div className="sl-card sl-skel-card">
          {[0, 1, 2, 3].map((i) => (
            <div className="sl-skel-card" key={i}>
              <span className="sl-skel sl-skel-line" style={{ width: '62%' }} />
              <span className="sl-skel sl-skel-line" style={{ width: '100%', height: 10 }} />
            </div>
          ))}
        </div>
        <div className="sl-card sl-skel-card">
          <div className="sl-ngo-grid">
            {[0, 1, 2, 3].map((i) => (
              <span className="sl-skel sl-skel-ngo" key={i} />
            ))}
          </div>
        </div>
      </section>

      <section className="sl-two-col is-tables">
        {[0, 1].map((i) => (
          <div className="sl-card sl-skel-card" key={i}>
            <div className="sl-skel-row">
              <div style={{ flex: 1 }}>
                <span className="sl-skel sl-skel-line" style={{ width: '46%' }} />
                <span className="sl-skel sl-skel-line" style={{ width: '32%' }} />
              </div>
              <span className="sl-skel sl-skel-pill is-sm" />
            </div>
            {[0, 1, 2, 3, 4].map((r) => (
              <span className="sl-skel sl-skel-row-line" key={r} />
            ))}
          </div>
        ))}
      </section>

      <section className="sl-card sl-skel-card">
        <div className="sl-skel-row">
          <div style={{ flex: 1 }}>
            <span className="sl-skel sl-skel-line" style={{ width: '28%' }} />
            <span className="sl-skel sl-skel-line" style={{ width: '40%' }} />
          </div>
          <span className="sl-skel sl-skel-pill is-sm" />
        </div>
        {[0, 1, 2, 3, 4, 5].map((r) => (
          <span className="sl-skel sl-skel-row-line" key={r} />
        ))}
      </section>
    </div>
  )
}

export default function SocialLeadsReport() {
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [source, setSource] = useState('')
  const [ngo, setNgo] = useState('')
  const [platform, setPlatform] = useState('')
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [page, setPage] = useState(1)
  const PAGE_SIZE = 10

  const load = useCallback(() => {
    let alive = true
    setLoading(true)
    setError('')
    const params = { source, platform }
    if (ngo) params.ngo = ngo
    if (from && to) {
      params.from = from
      params.to = to
    }
    fetchSocialLeadsOverview(params)
      .then((res) => { if (alive) setData(res) })
      .catch((e) => { if (alive) setError(e?.message || 'Could not load the leads overview.') })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [from, to, source, ngo, platform])

  useEffect(() => load(), [load])
  useEffect(() => { setPage(1) }, [from, to, source, ngo, platform])

  const resetFilters = () => {
    setFrom('')
    setTo('')
    setSource('')
    setNgo('')
    setPlatform('')
  }

  const totals = data?.totals || {}
  const emailReplySummary = data?.email_reply_summary || []
  const emailReplyTotal = emailReplySummary.reduce((sum, item) => sum + (Number(item.reply_count) || 0), 0)
  const bySource = data?.by_source || []
  const byCampaign = data?.by_campaign || []
  const byForm = data?.by_form || []
  const byNgo = data?.by_ngo || []
  const recent = data?.recent || []
  const adsMeta = data?.ads?.meta || {}
  const funnel = adsMeta?.funnel || null
  const insights = adsMeta?.totals || null
  const campaigns = data?.campaigns || {
    email: { count: 0, recipients: 0, sent: 0, reach_pct: 0, replies: 0, reply_rate: 0 },
    whatsapp: { count: 0, recipients: 0, sent: 0, reach_pct: 0, leads: 0, response_rate: 0 },
  }
  const emailCamp = campaigns.email || {}
  const waCamp = campaigns.whatsapp || {}
  const emailReach = Math.max(0, Math.min(100, safe(emailCamp.reach_pct)))
  const waReach = Math.max(0, Math.min(100, safe(waCamp.reach_pct)))

  const qualityTotal = Math.max(1, safe(totals.hot) + safe(totals.review) + safe(totals.low) + safe(totals.unscored))
  const placedRate = totals.leads ? safe(totals.placed) / totals.leads : 0
  const mappedRate = totals.leads ? safe(totals.mapped) / totals.leads : 0
  const socialTotal = Math.max(1, safe(totals.facebook) + safe(totals.instagram))
  const fbShare = (safe(totals.facebook) / socialTotal) * 100

  const pageCount = Math.max(1, Math.ceil(recent.length / PAGE_SIZE))
  const safePage = Math.min(page, pageCount)
  const paged = useMemo(
    () => recent.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [recent, safePage],
  )

  const funnelSteps = funnel
    ? [
      { label: 'Impressions served', value: safe(funnel.impressions), color: '#1d4ed8' },
      { label: 'Link clicks', value: safe(funnel.clicks), color: '#2563eb' },
      { label: 'Leads captured', value: safe(totals.leads || funnel.crm_leads), color: '#0284c7' },
      { label: 'Station placed', value: safe(totals.placed || funnel.placed_leads), color: '#b45309' },
    ]
    : [
      { label: 'Leads captured', value: safe(totals.leads), color: '#1d4ed8' },
      { label: 'Hot / interested', value: safe(totals.hot), color: '#2563eb' },
      { label: 'Station placed', value: safe(totals.placed), color: '#b45309' },
    ]
  const funnelBase = Math.max(1, funnelSteps[0]?.value || 0, ...funnelSteps.map((s) => s.value))

  const exportCsv = () => {
    const header = ['Date', 'Name', 'Phone', 'Email', 'Source', 'Platform', 'Campaign', 'Form', 'NGO', 'Status', 'Tier', 'Placed']
    const rows = recent.map((r) => [
      r.created_at ? new Date(r.created_at).toISOString().slice(0, 10) : '',
      r.name, r.phone, r.email, r.source, r.platform, r.campaign_name, r.form_name, r.ngo, r.status, r.label, r.placed ? 'yes' : 'no',
    ])
    const csv = [header, ...rows]
      .map((row) => row.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','))
      .join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `social-leads-${data?.from || ''}_${data?.to || ''}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  if (loading && !data) {
    return <LeadsReportSkeleton />
  }

  const partners = data?.ngo_options?.length || byNgo.length
  const delta = totals.change_pct

  return (
    <div className="social-leads">
      {/* Page header */}
      <header className="sl-page-head sl-stagger" style={{ '--stagger': 0 }}>
        <div>
          <h1>Leads Report</h1>
          <p>Cross-channel lead ingestion, conversion funnel, campaign attribution, and live inbound feed.</p>
        </div>
        <span className="sl-range-pill">{data?.from || '—'} → {data?.to || '—'}</span>
      </header>

      {/* Compact 5-filter analytics toolbar */}
      <section className="sl-card sl-filters sl-stagger" style={{ '--stagger': 1 }} aria-label="Lead report filters">
        <div className="sl-filter-row">
          <div className="sl-date-range">
            <span className="sl-filter-label">From</span>
            <input
              className="sl-date-input"
              type="date"
              aria-label="From date"
              value={from}
              max={to || undefined}
              onChange={(e) => setFrom(e.target.value)}
            />
            <span className="sl-range-arrow" aria-hidden="true">→</span>
            <span className="sl-filter-label">To</span>
            <input
              className="sl-date-input"
              type="date"
              aria-label="To date"
              value={to}
              min={from || undefined}
              onChange={(e) => setTo(e.target.value)}
            />
          </div>

          <label className="sl-inline-select">
            <span className="sl-filter-label">Source</span>
            <select aria-label="Filter by source" value={source} onChange={(e) => setSource(e.target.value)}>
              <option value="">All sources</option>
              {(data?.sources || []).map((s) => (
                <option key={s.source} value={s.source}>{SOURCE_LABEL[s.key] || s.source}</option>
              ))}
            </select>
          </label>

          <label className="sl-inline-select">
            <span className="sl-filter-label">NGO</span>
            <select aria-label="Filter by NGO" value={ngo} onChange={(e) => setNgo(e.target.value)}>
              <option value="">All NGOs</option>
              {(data?.ngo_options || []).map((o) => (
                <option key={o.ngo} value={o.ngo}>{o.ngo}</option>
              ))}
            </select>
          </label>

          <label className="sl-inline-select">
            <span className="sl-filter-label">Platform</span>
            <select aria-label="Filter by platform" value={platform} onChange={(e) => setPlatform(e.target.value)}>
              <option value="">All</option>
              <option value="fb">Facebook</option>
              <option value="ig">Instagram</option>
            </select>
          </label>
        </div>

        <div className="sl-filter-foot">
          <div className="sl-status-line">
            <i aria-hidden="true" />
            <span className="sl-filter-summary">
              Showing all {num(totals.leads)} leads across {partners} NGO{partners === 1 ? '' : 's'} partner{partners === 1 ? '' : 's'}
            </span>
          </div>
          <div className="sl-filter-actions">
            <button type="button" className="sl-btn" onClick={load} disabled={loading}>
              <Icon name="refresh" size={15} /> {loading ? 'Loading…' : 'Refresh'}
            </button>
            <button type="button" className="sl-btn sl-btn-text" onClick={resetFilters}>Reset</button>
            <button type="button" className="sl-btn sl-btn-primary" onClick={exportCsv} disabled={!recent.length}>
              <Icon name="download" size={15} /> Export CSV
            </button>
          </div>
        </div>
      </section>

      {error && <div className="sl-error">{error}</div>}

      {/* KPI hero + supporting 2x2 */}
      <section className="sl-kpi-section" aria-label="Lead KPI summary">
        <article className="sl-hero sl-stagger" style={{ '--stagger': 2 }}>
          <div className="sl-hero-top">
            <div>
              <span className="sl-hero-eyebrow">Total Leads · {data?.days || 30} Days</span>
              <div className="sl-hero-value-row">
                <span className="sl-hero-value">{num(totals.leads)}</span>
                {delta != null && (
                  <span className="sl-hero-delta">
                    {delta > 0 ? '▲' : delta < 0 ? '▼' : '■'} {Math.abs(delta)}% vs {num(totals.previous)}
                  </span>
                )}
              </div>
            </div>
            <span className="sl-hero-icon"><Icon name="groups" size={20} /></span>
          </div>

          <div className="sl-hero-tiles">
            <div className="sl-hero-tile">
              <span>Station Placed</span>
              <div><strong>{num(totals.placed)}</strong><em>{pct(placedRate)}</em></div>
            </div>
            <div className="sl-hero-tile">
              <span>Hot / Interested</span>
              <div><strong>{num(totals.hot)}</strong><em>Avg {num(totals.avg_score)}</em></div>
            </div>
          </div>
        </article>

        <div className="sl-kpi-grid">
          <article className="sl-kpi-card sl-stagger" style={{ '--stagger': 3 }}>
            <div className="sl-kpi-card-head">
              <span>Social Split</span>
              <i className="is-sage"><Icon name="share" size={15} /></i>
            </div>
            <div className="sl-social-split">
              <span className="sl-fb">{num(totals.facebook)}</span><small>FB</small>
              <span className="sl-sep">/</span>
              <span className="sl-ig">{num(totals.instagram)}</span><small>IG</small>
            </div>
            <div className="sl-split-bar">
              <i style={{ width: `${fbShare}%`, background: '#0284c7' }} />
              <i style={{ width: `${100 - fbShare}%`, background: '#b45309' }} />
            </div>
            <div className="sl-kpi-card-foot">
              <span>{num(totals.google)} Google</span>
              <span>{num(totals.unscored)} unscored</span>
            </div>
          </article>

          <article className="sl-kpi-card sl-stagger" style={{ '--stagger': 4 }}>
            <div className="sl-kpi-card-head">
              <span>Meta Spend / CPL</span>
              <i className="is-sage"><Icon name="payments" size={15} /></i>
            </div>
            <div className="sl-spend-row">
              <strong>{insights ? money(insights.cpl) : '—'}</strong>
              <span className="sl-mini-pill">{insights ? `${num(insights.clicks)} clicks` : 'No Meta account'}</span>
            </div>
            <div className="sl-kpi-card-foot is-line">
              <span>Total Spend</span>
              <strong>{insights ? money(insights.spend) : '—'}</strong>
            </div>
          </article>

          <article className="sl-kpi-card sl-stagger" style={{ '--stagger': 5 }}>
            <div className="sl-kpi-card-head">
              <span>Lead Quality</span>
              <i className="is-amber"><Icon name="insights" size={15} /></i>
            </div>
            <div className="sl-quality-bar">
              <i style={{ width: `${(safe(totals.hot) / qualityTotal) * 100}%`, background: '#b45309' }} />
              <i style={{ width: `${(safe(totals.review) / qualityTotal) * 100}%`, background: '#1d4ed8' }} />
              <i style={{ width: `${(safe(totals.low) / qualityTotal) * 100}%`, background: '#cbd5e1' }} />
              <i style={{ width: `${(safe(totals.unscored) / qualityTotal) * 100}%`, background: '#e2e8f0' }} />
            </div>
            <div className="sl-quality-legend">
              <span><strong>{num(totals.hot)}</strong> Hot</span>
              <span><strong>{num(totals.review)}</strong> Review</span>
              <span><strong>{num(totals.low)}</strong> Low</span>
              <span><strong>{num(totals.unscored)}</strong> —</span>
            </div>
          </article>

          <article className="sl-kpi-card sl-stagger" style={{ '--stagger': 6 }}>
            <div className="sl-kpi-card-head">
              <span>Mapping Coverage</span>
              <i className="is-blue"><Icon name="check" size={15} /></i>
            </div>
            <div className="sl-spend-row">
              <strong>{num(totals.mapped)} / {num(totals.leads)}</strong>
              <span className="sl-mini-pill is-blue">{pct(mappedRate)}</span>
            </div>
            <div className="sl-kpi-card-foot is-line">
              <span>{num(totals.scored)} scored</span>
              <span>{num(totals.today)} today</span>
            </div>
          </article>
        </div>
      </section>

      {/* Outreach campaigns: two balanced cards */}
      <section className="sl-outreach-grid" aria-label="Outreach campaigns">
        <article className="sl-card sl-outreach-card sl-stagger" style={{ '--stagger': 7 }}>
          <div className="sl-outreach-card-top">
            <div className="sl-outreach-card-title">
              <span className="sl-outreach-icon is-sage"><Icon name="mail" size={18} /></span>
              <span>Email Campaigns</span>
            </div>
            <span className="sl-mini-pill">{pct(emailReach / 100)} reach</span>
          </div>
          <div className="sl-outreach-stats">
            <div>
              <strong>{num(emailCamp.count)}</strong>
              <span>campaigns sent</span>
            </div>
            <span className="sl-outreach-recipients">{num(emailCamp.recipients)} recipients</span>
          </div>
          <div className="sl-outreach-bar">
            <i style={{ width: `${emailReach}%`, background: 'var(--sl-primary)' }} />
          </div>
          <div className="sl-outreach-foot">
            <span>{num(emailCamp.replies)} email replies</span>
            <span>{pct(safe(emailCamp.reply_rate) / 100)} reply rate</span>
          </div>
        </article>

        <article className="sl-card sl-outreach-card sl-stagger" style={{ '--stagger': 8 }}>
          <div className="sl-outreach-card-top">
            <div className="sl-outreach-card-title">
              <span className="sl-outreach-icon is-blue"><Icon name="chat" size={18} /></span>
              <span>WhatsApp Campaigns</span>
            </div>
            <span className="sl-mini-pill is-blue">{pct(waReach / 100)} reach</span>
          </div>
          <div className="sl-outreach-stats">
            <div>
              <strong>{num(waCamp.count)}</strong>
              <span>broadcasts sent</span>
            </div>
            <span className="sl-outreach-recipients">{num(waCamp.recipients)} recipients</span>
          </div>
          <div className="sl-outreach-bar">
            <i style={{ width: `${waReach}%`, background: 'var(--sl-tertiary)' }} />
          </div>
          <div className="sl-outreach-foot">
            <span>{num(waCamp.leads)} inbound leads</span>
            <span>{pct(safe(waCamp.response_rate) / 100)} response</span>
          </div>
        </article>
      </section>

      {/* Ingestion chart + Channel mix */}
      <section className="sl-two-col" aria-label="Lead trajectory and channel mix">
        <article className="sl-card sl-reply-card sl-stagger" style={{ '--stagger': 10 }}>
          <div className="sl-card-head">
            <div>
              <h2>Mail replies</h2>
              <p>Unread campaign replies, sender employee and mailbox</p>
            </div>
            <span className="sl-pill">{num(emailReplyTotal)} unread</span>
          </div>
          <div className="sl-reply-list">
            {!emailReplySummary.length && <div className="sl-empty">No unread mail replies in this period.</div>}
            {emailReplySummary.map((item) => (
              <div className="sl-reply-row" key={item.campaign_id}>
                <div className="sl-reply-main">
                  <div className="sl-reply-title">
                    <strong>{item.subject || '(no subject)'}</strong>
                    <span className="sl-reply-count">{num(item.reply_count)} {Number(item.reply_count) === 1 ? 'reply' : 'replies'}</span>
                  </div>
                  <div className="sl-reply-meta">
                    <span><b>Sent by:</b> {item.created_by || '—'}</span>
                    <span><b>Mail ID:</b> {(item.sender_emails || []).length ? item.sender_emails.join(', ') : '—'}</span>
                    <span><b>Sent:</b> {fmtDateTime(item.sent_at)}</span>
                  </div>
                  {(item.responders || []).length > 0 && (
                    <div className="sl-reply-people">
                      <span className="sl-reply-people-label">Replied by:</span>
                      {item.responders.map((person) => (
                        <span className="sl-reply-person" key={person.from_email || person.from_name || 'responder'}>
                          <b>{person.from_name || person.from_email || 'Unknown'}</b>
                          {person.from_name && person.from_email ? <em>{person.from_email}</em> : null}
                          <i>{Number(person.replies || 1)}×</i>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
                <span className="sl-reply-when">{fmtDateTime(item.last_reply_at)}</span>
              </div>
            ))}
          </div>
        </article>

        <article className="sl-card sl-channel-card sl-stagger" style={{ '--stagger': 11 }}>
          <div className="sl-card-head">
            <div>
              <h2>Channel mix</h2>
              <p>Volume share &amp; yield</p>
            </div>
            <span className="sl-pill">{num(totals.leads)}</span>
          </div>
          <div className="sl-channel-list">
            {bySource.map((s) => {
              const share = totals.leads ? s.leads / totals.leads : 0
              const yieldPct = s.leads ? s.placed / s.leads : 0
              const color = SOURCE_COLOR[s.key] || '#64748b'
              return (
                <div className="sl-channel-item" key={s.source}>
                  <div className="sl-channel-top">
                    <span className="sl-channel-name"><i style={{ background: color }} />{SOURCE_LABEL[s.key] || s.source}</span>
                    <span className="sl-channel-meta">{num(s.leads)} · {pct(share)}</span>
                  </div>
                  <div className="sl-channel-bar">
                    <i style={{ width: `${Math.max(2, share * 100)}%`, background: color }} />
                  </div>
                  <div className="sl-channel-foot">
                    <span>{num(s.placed)} placed</span>
                    <span>{pct(yieldPct)} yield</span>
                  </div>
                </div>
              )
            })}
            {!bySource.length && <div className="sl-empty">No leads in this period.</div>}
          </div>
        </article>
      </section>

      {/* Funnel + NGO cards */}
      <section className="sl-two-col is-funnel" aria-label="Conversion funnel and partner fulfilment">
        <article className="sl-card sl-stagger" style={{ '--stagger': 12 }}>
          <div className="sl-card-head">
            <div>
              <h2>Conversion funnel</h2>
              <p>Impressions to station placement</p>
            </div>
            <span className="sl-pill">{pct(placedRate)} placed</span>
          </div>
          <div className="sl-funnel-list">
            {funnelSteps.map((step, i) => (
              <div className="sl-funnel-step" key={step.label}>
                <div className="sl-funnel-head">
                  <span><b>{i + 1}.</b> {step.label}</span>
                  <em>{num(step.value)}{step.label === 'Station placed' ? ` · ${pct(placedRate)} placed` : ''}</em>
                </div>
                <div className="sl-funnel-bar">
                  <i style={{ width: `${Math.max(2, (step.value / funnelBase) * 100)}%`, background: step.color }} />
                </div>
              </div>
            ))}
          </div>
        </article>

        <article className="sl-card sl-stagger" style={{ '--stagger': 13 }}>
          <div className="sl-card-head">
            <div>
              <h2>NGO &amp; station fulfilment</h2>
              <p>Leads and placements per partner</p>
            </div>
            <span className="sl-pill">{byNgo.length} partners</span>
          </div>
          <div className="sl-ngo-grid">
            {byNgo.map((n) => {
              const rate = n.leads ? n.placed / n.leads : 0
              const tone = rate >= 0.5 ? 'is-primary' : n.placed > 0 ? 'is-blue' : 'is-muted'
              return (
                <div className="sl-ngo-card" key={n.ngo}>
                  <div className="sl-ngo-card-top">
                    <strong>{n.ngo === 'Unmapped' ? 'Other' : n.ngo}</strong>
                    <span className={`sl-mini-pill ${tone}`}>{num(n.placed)} placed</span>
                  </div>
                  <div className="sl-channel-bar">
                    <i style={{ width: `${Math.max(0, Math.min(100, rate * 100))}%`, background: rate >= 0.5 ? '#1d4ed8' : n.placed > 0 ? '#0284c7' : '#cbd5e1' }} />
                  </div>
                  <div className="sl-ngo-card-foot">
                    <span>{num(n.leads)} leads</span>
                    <span>{pct(rate)} rate</span>
                  </div>
                </div>
              )
            })}
            {!byNgo.length && <div className="sl-empty">No leads in this period.</div>}
          </div>
        </article>
      </section>

      {/* Campaign + form tables */}
      <section className="sl-two-col is-tables" aria-label="Campaign and form performance">
        <article className="sl-card sl-table-card is-wide sl-stagger" style={{ '--stagger': 14 }}>
          <div className="sl-card-head">
            <div>
              <h2>Campaign performance</h2>
              <p>Top campaigns by leads</p>
            </div>
            <span className="sl-pill">{byCampaign.length} campaigns</span>
          </div>
          <div className="sl-table-wrap">
            <table className="sl-table">
              <thead>
                <tr>
                  <th>Campaign</th>
                  <th>Source</th>
                  <th className="num">Leads</th>
                  <th className="num">Hot</th>
                  <th className="num">Placed</th>
                </tr>
              </thead>
              <tbody>
                {byCampaign.slice(0, 12).map((c, i) => (
                  <tr key={`${c.source}-${c.campaign_id || c.campaign_name || i}`}>
                    <td className="sl-strong sl-clip" title={c.campaign_name || c.campaign_id}>{c.campaign_name || c.campaign_id || '—'}</td>
                    <td><SourceBadge sourceKey={data?.sources?.find((s) => s.source === c.source)?.key} text={c.source} /></td>
                    <td className="num sl-mono">{num(c.leads)}</td>
                    <td className="num sl-mono sl-muted">{num(c.hot)}</td>
                    <td className="num sl-mono">{num(c.placed)}</td>
                  </tr>
                ))}
                {!byCampaign.length && <tr><td colSpan={5}><div className="sl-empty">No campaigns yet.</div></td></tr>}
              </tbody>
            </table>
          </div>
        </article>

        <article className="sl-card sl-table-card sl-stagger" style={{ '--stagger': 15 }}>
          <div className="sl-card-head">
            <div>
              <h2>Form performance</h2>
              <p>Lead assets by NGO</p>
            </div>
            <span className="sl-pill">{byForm.length} forms</span>
          </div>
          <div className="sl-table-wrap">
            <table className="sl-table">
              <thead>
                <tr>
                  <th>Form</th>
                  <th>NGO</th>
                  <th className="num">Leads</th>
                  <th className="num">Hot</th>
                  <th className="num">Placed</th>
                </tr>
              </thead>
              <tbody>
                {byForm.slice(0, 12).map((f, i) => (
                  <tr key={`${f.source}-${f.form_id || f.form_name || i}`}>
                    <td className="sl-strong sl-clip" title={f.form_name || f.form_id}>{f.form_name || f.form_id || '—'}</td>
                    <td className="sl-mono sl-muted">{f.ngo || '—'}</td>
                    <td className="num sl-mono">{num(f.leads)}</td>
                    <td className="num sl-mono sl-muted">{num(f.hot)}</td>
                    <td className="num sl-mono">{num(f.placed)}</td>
                  </tr>
                ))}
                {!byForm.length && <tr><td colSpan={5}><div className="sl-empty">No forms yet.</div></td></tr>}
              </tbody>
            </table>
          </div>
        </article>
      </section>

      {/* Live inbound leads */}
      <section className="sl-card sl-live-card sl-stagger" style={{ '--stagger': 16 }} aria-label="Live inbound leads">
        <div className="sl-card-head">
          <div>
            <h2>Live inbound leads</h2>
            <p>{num(recent.length)} shown · {data?.from || '—'} → {data?.to || '—'}</p>
          </div>
          <span className="sl-pill">{loading ? 'Syncing…' : 'Up to date'}</span>
        </div>
        <div className="sl-table-wrap">
          <table className="sl-table sl-live-table">
            <thead>
              <tr>
                <th>Time</th>
                <th>Lead</th>
                <th>Phone</th>
                <th>Source</th>
                <th>Platform</th>
                <th>Campaign</th>
                <th>NGO</th>
                <th>Status</th>
                <th className="num">Placed</th>
              </tr>
            </thead>
            <tbody>
              {paged.map((r) => (
                <tr key={r.id}>
                  <td className="sl-mono sl-muted sl-nowrap">{fmtDateTime(r.created_at)}</td>
                  <td className="sl-strong sl-nowrap">{r.name || '—'}</td>
                  <td className="sl-mono sl-muted sl-nowrap">{r.phone || '—'}</td>
                  <td><SourceBadge sourceKey={data?.sources?.find((s) => s.source === r.source)?.key} text={r.source} /></td>
                  <td className="sl-muted">{r.platform || '—'}</td>
                  <td className="sl-clip sl-muted" title={r.campaign_name}>{r.campaign_name || '—'}</td>
                  <td className="sl-mono">{r.ngo || '—'}</td>
                  <td className="sl-muted">{r.status || '—'}</td>
                  <td className="num">
                    {r.placed
                      ? <span className="sl-source-badge is-whatsapp">Placed</span>
                      : <span className="sl-muted">—</span>}
                  </td>
                </tr>
              ))}
              {!paged.length && <tr><td colSpan={9}><div className="sl-empty">No leads match this view.</div></td></tr>}
            </tbody>
          </table>
        </div>
        <div className="sl-live-foot">
          <button type="button" className="sl-page-btn" disabled={safePage <= 1} onClick={() => setPage(safePage - 1)}>Prev</button>
          <span className="sl-page-indicator">Page {safePage} / {pageCount}</span>
          <button type="button" className="sl-page-btn is-next" disabled={safePage >= pageCount} onClick={() => setPage(safePage + 1)}>Next</button>
        </div>
      </section>
    </div>
  )
}
