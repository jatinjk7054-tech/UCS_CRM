import { useCallback, useEffect, useMemo, useState } from 'react'
import * as XLSX from 'xlsx'
import {
  fetchMasterLeadDetail,
  fetchMasterLeads,
  fetchMasterLeadsOverview,
  syncMasterLeads,
} from '../../../api/socialMasterLeads'
import { toast } from '../../../components/Toast'
import './socialLeads.css'
import './socialMasterDatabase.css'

const PAGE_SIZE = 25
const SOURCE_LABEL = {
  extractor: 'Extractor',
  maps_scraper: 'Maps Scraper',
  ai_scraper: 'AI Scraper',
}
const SOURCE_CLASS = {
  extractor: 'is-extractor',
  maps_scraper: 'is-maps',
  ai_scraper: 'is-ai',
}
const EMPTY_FILTERS = {
  q: '',
  category: 'all',
  city: 'all',
  source: 'all',
  owner: 'all',
  email: 'all',
  whatsapp: 'all',
  status: 'all',
  sort: 'newest',
}
const EXPORT_HEADERS = [
  'Name', 'Category', 'Primary Phone', 'All Phones', 'Primary Email', 'All Emails',
  'Website', 'City', 'State', 'Pincode', 'Address', 'Instagram', 'Facebook',
  'LinkedIn', 'YouTube', 'X', 'TikTok', 'Primary Source', 'All Sources',
  'Extracted By', 'Folder', 'Email Valid', 'WhatsApp Valid', 'AI Score',
  'Lead Status', 'Google Place ID', 'Source URL', 'First Seen', 'Last Seen',
]

const num = (value) => Number(value || 0).toLocaleString('en-IN')
const fmtDate = (value) => {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleString('en-IN', {
    day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: true,
  }).toLowerCase()
}
const shortDate = (value) => {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
}
const boolText = (value) => (value === true ? 'Yes' : value === false ? 'No' : '—')

function Icon({ name, size = 16 }) {
  const c = {
    width: size, height: size, viewBox: '0 0 24 24', fill: 'none',
    stroke: 'currentColor', strokeWidth: 1.9, strokeLinecap: 'round',
    strokeLinejoin: 'round', 'aria-hidden': true,
  }
  switch (name) {
    case 'database': return <svg {...c}><ellipse cx="12" cy="5" rx="8" ry="3" /><path d="M4 5v6c0 1.7 3.6 3 8 3s8-1.3 8-3V5" /><path d="M4 11v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6" /></svg>
    case 'refresh': return <svg {...c}><polyline points="23 4 23 10 17 10" /><polyline points="1 20 1 14 7 14" /><path d="M3.5 9a9 9 0 0 1 14.9-3.4L23 10" /><path d="M20.5 15a9 9 0 0 1-14.9 3.4L1 14" /></svg>
    case 'download': return <svg {...c}><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" /></svg>
    case 'search': return <svg {...c}><circle cx="11" cy="11" r="7" /><line x1="21" y1="21" x2="16.65" y2="16.65" /></svg>
    case 'close': return <svg {...c}><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
    case 'mail': return <svg {...c}><rect x="2.5" y="4.5" width="19" height="15" rx="2" /><path d="m3 7 9 6 9-6" /></svg>
    case 'phone': return <svg {...c}><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.2 4.2 2 2 0 0 1 4.2 2h3a2 2 0 0 1 2 1.7c.1.9.3 1.8.7 2.7a2 2 0 0 1-.4 2.1L8.1 9.9a16 16 0 0 0 6 6l1.4-1.4a2 2 0 0 1 2.1-.4c.9.4 1.8.6 2.7.7a2 2 0 0 1 1.7 2.1z" /></svg>
    case 'check': return <svg {...c}><circle cx="12" cy="12" r="9" /><polyline points="8.5 12.5 11 15 15.5 9.5" /></svg>
    case 'users': return <svg {...c}><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M23 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" /></svg>
    case 'sparkle': return <svg {...c}><path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3L12 3Z" /></svg>
    case 'layers': return <svg {...c}><polygon points="12 2 2 7 12 12 22 7 12 2" /><polyline points="2 12 12 17 22 12" /><polyline points="2 17 12 22 22 17" /></svg>
    case 'globe': return <svg {...c}><circle cx="12" cy="12" r="10" /><line x1="2" y1="12" x2="22" y2="12" /><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" /></svg>
    case 'pin': return <svg {...c}><path d="M12 21s-6-5.2-6-10a6 6 0 1 1 12 0c0 4.8-6 10-6 10z" /><circle cx="12" cy="11" r="2.2" /></svg>
    case 'left': return <svg {...c}><polyline points="15 18 9 12 15 6" /></svg>
    case 'right': return <svg {...c}><polyline points="9 18 15 12 9 6" /></svg>
    case 'external': return <svg {...c}><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" /><polyline points="15 3 21 3 21 9" /><line x1="10" y1="14" x2="21" y2="3" /></svg>
    default: return null
  }
}

function SourceBadge({ source }) {
  return (
    <span className={`smd-source-badge ${SOURCE_CLASS[source] || ''}`}>
      {SOURCE_LABEL[source] || source}
    </span>
  )
}

function CategoryBadge({ lead }) {
  const color = lead.category_color || '#6b7280'
  return (
    <span className="smd-category-badge" style={{ '--cat-color': color }}>
      <i style={{ background: color }} />
      {lead.category_name || 'Other'}
    </span>
  )
}

function Spinner({ size = 14 }) {
  return (
    <svg className="smd-spin" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
      <path d="M21 12a9 9 0 1 1-6.2-8.56" />
    </svg>
  )
}

export default function SocialMasterDatabase() {
  const [overview, setOverview] = useState(null)
  const [overviewLoading, setOverviewLoading] = useState(true)
  const [filters, setFilters] = useState(EMPTY_FILTERS)
  const [searchInput, setSearchInput] = useState('')
  const [page, setPage] = useState(1)
  const [data, setData] = useState({ rows: [], total: 0, page: 1, pages: 0 })
  const [listLoading, setListLoading] = useState(true)
  const [listError, setListError] = useState('')
  const [refreshKey, setRefreshKey] = useState(0)
  const [syncing, setSyncing] = useState(false)
  const [exporting, setExporting] = useState('')
  const [detailId, setDetailId] = useState(null)
  const [detail, setDetail] = useState(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState('')

  const loadOverview = useCallback(async (showLoader = false) => {
    if (showLoader) setOverviewLoading(true)
    try {
      const res = await fetchMasterLeadsOverview()
      setOverview(res)
    } catch (err) {
      toast(err?.message || 'Could not load master database overview', 'error')
    } finally {
      if (showLoader) setOverviewLoading(false)
    }
  }, [])

  useEffect(() => { loadOverview(true) }, [loadOverview])

  useEffect(() => {
    const timer = setTimeout(() => {
      const next = searchInput.trim()
      setFilters((prev) => (prev.q === next ? prev : { ...prev, q: next }))
      setPage(1)
    }, 350)
    return () => clearTimeout(timer)
  }, [searchInput])

  useEffect(() => {
    let alive = true
    setListLoading(true)
    fetchMasterLeads({ ...filters, page, limit: PAGE_SIZE })
      .then((res) => {
        if (!alive) return
        setData(res)
        setListError('')
      })
      .catch((err) => {
        if (!alive) return
        setListError(err?.message || 'Could not load leads')
      })
      .finally(() => { if (alive) setListLoading(false) })
    return () => { alive = false }
  }, [filters, page, refreshKey])

  useEffect(() => {
    if (!detailId) return undefined
    let alive = true
    setDetailLoading(true)
    setDetailError('')
    setDetail(null)
    fetchMasterLeadDetail(detailId)
      .then((res) => { if (alive) setDetail(res) })
      .catch((err) => { if (alive) setDetailError(err?.message || 'Could not load lead details') })
      .finally(() => { if (alive) setDetailLoading(false) })
    return () => { alive = false }
  }, [detailId])

  useEffect(() => {
    if (!detailId) return undefined
    const onKey = (event) => { if (event.key === 'Escape') setDetailId(null) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [detailId])

  const updateFilter = (key, value) => {
    setFilters((prev) => ({ ...prev, [key]: value }))
    setPage(1)
  }

  const clearFilters = () => {
    setSearchInput('')
    setFilters(EMPTY_FILTERS)
    setPage(1)
  }

  const activeFilterCount = useMemo(() => {
    let count = 0
    for (const key of Object.keys(EMPTY_FILTERS)) {
      if (filters[key] !== EMPTY_FILTERS[key]) count += 1
    }
    return count
  }, [filters])

  const handleSync = async () => {
    if (syncing) return
    setSyncing(true)
    try {
      const res = await syncMasterLeads('all')
      toast(`Sync complete — ${num(res.created)} new, ${num(res.updated)} updated`, 'success')
      await loadOverview(false)
      setRefreshKey((key) => key + 1)
    } catch (err) {
      if (err?.status === 409) toast('Sync is already running. Please wait a moment.', 'info')
      else toast(err?.message || 'Master database sync failed', 'error')
    } finally {
      setSyncing(false)
    }
  }

  const handleExport = async (format) => {
    if (exporting) return
    setExporting(format)
    try {
      const allRows = []
      let currentPage = 1
      let total = 0
      const limit = 5000
      for (;;) {
        const res = await fetchMasterLeads({ ...filters, page: currentPage, limit, sort: filters.sort })
        total = Number(res.total) || 0
        const rows = res.rows || []
        allRows.push(...rows)
        if (!rows.length || allRows.length >= total || currentPage >= 20) break
        currentPage += 1
      }
      if (!allRows.length) {
        toast('No leads match the current filters', 'info')
        return
      }
      const aoa = [EXPORT_HEADERS, ...allRows.map((row) => [
        row.name || '',
        row.category_name || row.category_label || '',
        row.primary_phone || '',
        (row.phones || []).join(', '),
        row.primary_email || '',
        (row.emails || []).join(', '),
        row.website || '',
        row.city || '',
        row.state || '',
        row.pincode || '',
        row.address || '',
        row.instagram || '',
        row.facebook || '',
        row.linkedin || '',
        row.youtube || '',
        row.twitter_x || '',
        row.tiktok || '',
        SOURCE_LABEL[row.source_type] || row.source_type || '',
        (row.source_types || []).map((src) => SOURCE_LABEL[src] || src).join(', '),
        row.extracted_by_name || '',
        row.folder_id || '',
        boolText(row.email_valid),
        boolText(row.whatsapp_valid),
        row.ai_score ?? '',
        row.lead_status || '',
        row.google_place_id || '',
        row.source_url || '',
        fmtDate(row.first_seen_at),
        fmtDate(row.last_seen_at),
      ])]
      const sheet = XLSX.utils.aoa_to_sheet(aoa)
      sheet['!cols'] = [
        { wch: 34 }, { wch: 24 }, { wch: 17 }, { wch: 28 }, { wch: 30 }, { wch: 34 },
        { wch: 30 }, { wch: 16 }, { wch: 16 }, { wch: 10 }, { wch: 46 },
        { wch: 28 }, { wch: 28 }, { wch: 28 }, { wch: 28 }, { wch: 24 }, { wch: 24 },
        { wch: 14 }, { wch: 26 }, { wch: 22 }, { wch: 18 }, { wch: 12 }, { wch: 14 },
        { wch: 10 }, { wch: 14 }, { wch: 28 }, { wch: 38 }, { wch: 22 }, { wch: 22 },
      ]
      const workbook = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(workbook, sheet, 'Master Leads')
      const stamp = new Date().toISOString().slice(0, 10)
      const slug = filters.category && filters.category !== 'all' ? filters.category : 'all-categories'
      if (format === 'csv') {
        XLSX.writeFile(workbook, `master-leads-${slug}-${stamp}.csv`, { bookType: 'csv' })
      } else {
        XLSX.writeFile(workbook, `master-leads-${slug}-${stamp}.xlsx`, { bookType: 'xlsx' })
      }
      toast(`Exported ${num(allRows.length)} leads`, 'success')
    } catch (err) {
      toast(err?.message || 'Export failed', 'error')
    } finally {
      setExporting('')
    }
  }

  const totals = overview?.totals || {}
  const categories = overview?.categories || []
  const categoryForFilter = categories.find((cat) => cat.slug === filters.category)
  const totalLeads = Number(totals.total) || 0
  const pctOf = (value) => (totalLeads > 0 ? `${Math.round((Number(value || 0) / totalLeads) * 1000) / 10}%` : '0%')
  const startRow = data.total ? (page - 1) * PAGE_SIZE + 1 : 0
  const endRow = Math.min(page * PAGE_SIZE, data.total || 0)
  const cityOptions = overview?.cities || []
  const sourceOptions = overview?.sources || []
  const ownerOptions = overview?.owners || []

  const detailLead = detail?.lead || null
  const detailSources = detail?.sources || []
  const detailOutreach = detail?.outreach || []

  return (
    <div className="social-leads social-master-db">
      <header className="sl-page-head smd-head">
        <div>
          <h1>Master Database</h1>
          <p>Category-wise unified lead database from Extractor, Maps Scraper and AI Scraper — deduplicated in one place.</p>
          {overview?.last_sync && (
            <div className="smd-last-sync">
              <i />
              Last sync: {fmtDate(overview.last_sync.finished_at || overview.last_sync.started_at)}
              {overview.last_sync.finished_at
                ? ` · ${num(overview.last_sync.scanned)} scanned · +${num(overview.last_sync.created_count)} new`
                : ' · running…'}
              {overview.last_sync.error ? ` · ${overview.last_sync.error}` : ''}
            </div>
          )}
        </div>
        <div className="smd-head-actions">
          <button type="button" className="sl-btn" onClick={() => { loadOverview(false); setRefreshKey((k) => k + 1) }} disabled={listLoading || syncing}>
            <Icon name="refresh" size={14} /> Refresh
          </button>
          <button type="button" className="sl-btn" onClick={() => handleExport('csv')} disabled={Boolean(exporting)}>
            {exporting === 'csv' ? <Spinner size={13} /> : <Icon name="download" size={14} />} CSV
          </button>
          <button type="button" className="sl-btn" onClick={() => handleExport('xlsx')} disabled={Boolean(exporting)}>
            {exporting === 'xlsx' ? <Spinner size={13} /> : <Icon name="download" size={14} />} Excel
          </button>
          <button type="button" className="sl-btn sl-btn-primary smd-sync-btn" onClick={handleSync} disabled={syncing}>
            {syncing ? <Spinner size={14} /> : <Icon name="refresh" size={14} />}
            {syncing ? 'Syncing…' : 'Sync now'}
          </button>
        </div>
      </header>

      <section className="smd-kpi-grid" aria-label="Master database summary">
        <div className="sl-card smd-kpi-card smd-kpi-card--hero">
          <div className="smd-kpi-top">
            <span>Total unique leads</span>
            <i className="smd-kpi-icon"><Icon name="database" size={17} /></i>
          </div>
          <div className="smd-kpi-value">{overviewLoading ? '…' : num(totals.total)}</div>
          <div className="smd-kpi-sub">Deduplicated across {sourceOptions.length || 3} sources</div>
        </div>
        <div className="sl-card smd-kpi-card">
          <div className="smd-kpi-top">
            <span>Valid emails</span>
            <i className="smd-kpi-icon is-blue"><Icon name="mail" size={16} /></i>
          </div>
          <div className="smd-kpi-value">{overviewLoading ? '…' : num(totals.valid_emails)}</div>
          <div className="smd-kpi-sub">{pctOf(totals.valid_emails)} of master · {num(totals.with_email)} with email</div>
        </div>
        <div className="sl-card smd-kpi-card">
          <div className="smd-kpi-top">
            <span>WhatsApp ready</span>
            <i className="smd-kpi-icon is-green"><Icon name="phone" size={16} /></i>
          </div>
          <div className="smd-kpi-value">{overviewLoading ? '…' : num(totals.whatsapp_valid)}</div>
          <div className="smd-kpi-sub">{pctOf(totals.whatsapp_valid)} of master · {num(totals.with_phone)} with phone</div>
        </div>
        <div className="sl-card smd-kpi-card">
          <div className="smd-kpi-top">
            <span>New this week</span>
            <i className="smd-kpi-icon is-amber"><Icon name="sparkle" size={16} /></i>
          </div>
          <div className="smd-kpi-value">{overviewLoading ? '…' : num(totals.new_this_week)}</div>
          <div className="smd-kpi-sub">Added in the last 7 days</div>
        </div>
        <div className="sl-card smd-kpi-card">
          <div className="smd-kpi-top">
            <span>Contacted</span>
            <i className="smd-kpi-icon is-purple"><Icon name="check" size={16} /></i>
          </div>
          <div className="smd-kpi-value">{overviewLoading ? '…' : num(totals.contacted)}</div>
          <div className="smd-kpi-sub">{num(totals.with_website)} with website · {pctOf(totals.contacted)} contacted</div>
        </div>
      </section>

      <section className="sl-card smd-category-panel">
        <div className="sl-card-head">
          <div>
            <h2>Browse by category</h2>
            <p>Pick a category to filter the master database. Counts update as new leads are synced.</p>
          </div>
          <span className="sl-pill">{categories.length || 17} categories</span>
        </div>
        <div className="smd-category-grid">
          <button
            type="button"
            className={`smd-category-tile smd-category-tile--all${filters.category === 'all' ? ' is-active' : ''}`}
            onClick={() => updateFilter('category', 'all')}
          >
            <span className="smd-category-tile-top">
              <i className="smd-category-dot" style={{ background: '#1d4ed8' }} />
              <strong>All Categories</strong>
            </span>
            <span className="smd-category-count">{overviewLoading ? '…' : num(totals.total)}</span>
            <span className="smd-category-bar"><i style={{ width: '100%', background: '#1d4ed8' }} /></span>
          </button>
          {categories.map((cat) => {
            const share = totalLeads > 0 ? Math.max(2, Math.round((cat.count / totalLeads) * 100)) : 0
            return (
              <button
                key={cat.id}
                type="button"
                className={`smd-category-tile${filters.category === cat.slug ? ' is-active' : ''}`}
                onClick={() => updateFilter('category', cat.slug)}
                style={{ '--cat-color': cat.color || '#6b7280' }}
              >
                <span className="smd-category-tile-top">
                  <i className="smd-category-dot" style={{ background: cat.color || '#6b7280' }} />
                  <strong>{cat.name}</strong>
                </span>
                <span className="smd-category-count">{num(cat.count)}</span>
                <span className="smd-category-bar"><i style={{ width: `${share}%`, background: cat.color || '#6b7280' }} /></span>
              </button>
            )
          })}
        </div>
      </section>

      <section className="sl-card smd-filter-card">
        <div className="smd-filter-grid">
          <label className="smd-search-box">
            <Icon name="search" size={15} />
            <input
              type="search"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="Search name, phone, email, city, website…"
              aria-label="Search master leads"
            />
            {searchInput && (
              <button type="button" className="smd-search-clear" onClick={() => setSearchInput('')} aria-label="Clear search">
                <Icon name="close" size={13} />
              </button>
            )}
          </label>
          <label className="smd-select-wrap">
            <span>Category</span>
            <select value={filters.category} onChange={(e) => updateFilter('category', e.target.value)}>
              <option value="all">All categories</option>
              {categories.map((cat) => (
                <option key={cat.slug} value={cat.slug}>{cat.name} ({cat.count})</option>
              ))}
            </select>
          </label>
          <label className="smd-select-wrap">
            <span>City</span>
            <select value={filters.city} onChange={(e) => updateFilter('city', e.target.value)}>
              <option value="all">All cities</option>
              {cityOptions.map((item) => (
                <option key={item.city} value={item.city}>{item.city} ({item.count})</option>
              ))}
            </select>
          </label>
          <label className="smd-select-wrap">
            <span>Source</span>
            <select value={filters.source} onChange={(e) => updateFilter('source', e.target.value)}>
              <option value="all">All sources</option>
              {sourceOptions.map((item) => (
                <option key={item.key} value={item.key}>{item.label} ({item.count})</option>
              ))}
            </select>
          </label>
          <label className="smd-select-wrap">
            <span>Extracted by</span>
            <select value={filters.owner} onChange={(e) => updateFilter('owner', e.target.value)}>
              <option value="all">Everyone</option>
              {ownerOptions.map((item) => {
                const value = item.owner_user_id || item.extracted_by_name
                const label = item.extracted_by_name || item.owner_user_id || 'Unknown'
                return <option key={`${item.owner_user_id}-${item.extracted_by_name}`} value={value}>{label} ({item.count})</option>
              })}
            </select>
          </label>
          <label className="smd-select-wrap">
            <span>Email</span>
            <select value={filters.email} onChange={(e) => updateFilter('email', e.target.value)}>
              <option value="all">Any email</option>
              <option value="with">Has email</option>
              <option value="valid">Valid email</option>
              <option value="missing">No email</option>
            </select>
          </label>
          <label className="smd-select-wrap">
            <span>WhatsApp</span>
            <select value={filters.whatsapp} onChange={(e) => updateFilter('whatsapp', e.target.value)}>
              <option value="all">Any status</option>
              <option value="valid">WhatsApp valid</option>
              <option value="with_phone">Has phone</option>
              <option value="unknown">Not verified</option>
            </select>
          </label>
          <label className="smd-select-wrap">
            <span>Status</span>
            <select value={filters.status} onChange={(e) => updateFilter('status', e.target.value)}>
              <option value="all">All statuses</option>
              <option value="new">New</option>
              <option value="contacted">Contacted</option>
              <option value="qualified">Qualified</option>
              <option value="interested">Interested</option>
              <option value="converted">Converted</option>
              <option value="lost">Lost</option>
            </select>
          </label>
          <label className="smd-select-wrap">
            <span>Sort</span>
            <select value={filters.sort} onChange={(e) => updateFilter('sort', e.target.value)}>
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
              <option value="name">Name A–Z</option>
              <option value="name_desc">Name Z–A</option>
              <option value="score">Highest AI score</option>
              <option value="category">Category</option>
              <option value="city">City</option>
            </select>
          </label>
        </div>
        <div className="smd-filter-foot">
          <div className="smd-filter-summary">
            <strong>{num(data.total)}</strong> {data.total === 1 ? 'lead' : 'leads'}
            {categoryForFilter ? ` in ${categoryForFilter.name}` : ''}
            {activeFilterCount > 0 ? ` · ${activeFilterCount} filter${activeFilterCount === 1 ? '' : 's'} active` : ''}
          </div>
          <button type="button" className="sl-btn sl-btn-text" onClick={clearFilters} disabled={activeFilterCount === 0 && !searchInput}>
            Clear filters
          </button>
        </div>
      </section>

      {listError && (
        <div className="sl-error smd-error-banner">
          <span>{listError}</span>
          <button type="button" className="sl-btn" onClick={() => setRefreshKey((k) => k + 1)}>Retry</button>
        </div>
      )}

      <section className="sl-card smd-table-card">
        <div className="sl-card-head smd-table-head">
          <div>
            <h2>{categoryForFilter ? categoryForFilter.name : 'All master leads'}</h2>
            <p>Click any row to see full contact details, social profiles, source history and outreach.</p>
          </div>
          <div className="smd-table-head-right">
            {listLoading && <Spinner size={14} />}
            <span className="sl-pill">{num(data.total)} total</span>
          </div>
        </div>
        <div className="smd-table-wrap">
          <table className="smd-table">
            <thead>
              <tr>
                <th>Lead</th>
                <th>Category</th>
                <th>Contact</th>
                <th>Sources</th>
                <th>Extracted by</th>
                <th>Quality</th>
                <th>Last seen</th>
              </tr>
            </thead>
            <tbody>
              {listLoading && !data.rows.length ? (
                Array.from({ length: 7 }).map((_, index) => (
                  <tr key={`skeleton-${index}`} className="smd-skeleton-row">
                    <td colSpan={7}><span className="smd-skeleton-line" /></td>
                  </tr>
                ))
              ) : !data.rows.length ? (
                <tr>
                  <td colSpan={7}>
                    <div className="smd-empty">
                      <Icon name="database" size={26} />
                      <strong>No leads found</strong>
                      <span>{totalLeads === 0 ? 'Master database is empty. Click Sync now to pull leads from the scrapers.' : 'Try clearing filters or searching a different keyword.'}</span>
                    </div>
                  </td>
                </tr>
              ) : data.rows.map((lead) => (
                <tr key={lead.id} onClick={() => setDetailId(lead.id)} className="smd-row">
                  <td>
                    <div className="smd-lead-cell">
                      <strong>{lead.name || 'Unnamed lead'}</strong>
                      <span>
                        <Icon name="pin" size={12} />
                        {[lead.city, lead.state].filter(Boolean).join(', ') || lead.address || 'Location not available'}
                      </span>
                    </div>
                  </td>
                  <td><CategoryBadge lead={lead} /></td>
                  <td>
                    <div className="smd-contact-cell">
                      {lead.primary_phone ? <span><Icon name="phone" size={12} />{lead.primary_phone}</span> : null}
                      {lead.primary_email ? <span><Icon name="mail" size={12} />{lead.primary_email}</span> : null}
                      {!lead.primary_phone && !lead.primary_email && <span className="is-muted">No contact</span>}
                    </div>
                  </td>
                  <td>
                    <div className="smd-source-list">
                      {(lead.source_types && lead.source_types.length ? lead.source_types : [lead.source_type]).filter(Boolean).map((src) => (
                        <SourceBadge key={src} source={src} />
                      ))}
                    </div>
                  </td>
                  <td>
                    <div className="smd-owner-cell">
                      <span>{lead.extracted_by_name || '—'}</span>
                      {lead.folder_id && <small>Folder linked</small>}
                    </div>
                  </td>
                  <td>
                    <div className="smd-quality-cell">
                      {lead.email_valid === true && <span className="smd-chip is-green">Email ✓</span>}
                      {lead.whatsapp_valid === true && <span className="smd-chip is-green">WA ✓</span>}
                      {lead.ai_score != null && <span className="smd-chip is-blue">AI {lead.ai_score}</span>}
                      {lead.email_valid !== true && lead.whatsapp_valid !== true && lead.ai_score == null && (
                        <span className="smd-chip is-muted">Unverified</span>
                      )}
                    </div>
                  </td>
                  <td>
                    <div className="smd-date-cell">
                      <span>{shortDate(lead.last_seen_at)}</span>
                      <small>{lead.source_count ? `${lead.source_count} source record${lead.source_count === 1 ? '' : 's'}` : ''}</small>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {data.total > 0 && (
          <div className="smd-pagination">
            <span>Showing {num(startRow)}–{num(endRow)} of {num(data.total)}</span>
            <div className="smd-pagination-controls">
              <button type="button" className="sl-btn" disabled={page <= 1 || listLoading} onClick={() => setPage((p) => Math.max(1, p - 1))}>
                <Icon name="left" size={14} /> Prev
              </button>
              <span className="smd-page-pill">Page {page} of {Math.max(1, data.pages || 1)}</span>
              <button type="button" className="sl-btn" disabled={page >= (data.pages || 1) || listLoading} onClick={() => setPage((p) => p + 1)}>
                Next <Icon name="right" size={14} />
              </button>
            </div>
          </div>
        )}
      </section>

      {detailId && (
        <div className="smd-drawer-backdrop" onMouseDown={() => setDetailId(null)}>
          <aside className="smd-drawer" onMouseDown={(event) => event.stopPropagation()} aria-label="Lead details">
            <div className="smd-drawer-head">
              <div>
                <span className="smd-drawer-eyebrow">Master lead #{detailId}</span>
                <h2>{detailLead?.name || (detailLoading ? 'Loading…' : 'Lead details')}</h2>
                {detailLead && (
                  <div className="smd-drawer-badges">
                    <CategoryBadge lead={detailLead} />
                    {(detail?.source_summary || []).map((item) => (
                      <SourceBadge key={item.source_type} source={item.source_type} />
                    ))}
                  </div>
                )}
              </div>
              <button type="button" className="smd-drawer-close" onClick={() => setDetailId(null)} aria-label="Close lead details">
                <Icon name="close" size={18} />
              </button>
            </div>
            <div className="smd-drawer-body">
              {detailLoading && (
                <div className="smd-drawer-loading"><Spinner size={18} /> Loading lead details…</div>
              )}
              {detailError && <div className="sl-error">{detailError}</div>}
              {detailLead && (
                <>
                  <div className="smd-detail-chips">
                    <span className={`smd-chip ${detailLead.email_valid === true ? 'is-green' : 'is-muted'}`}>
                      Email {detailLead.email_valid === true ? 'valid' : 'unverified'}
                    </span>
                    <span className={`smd-chip ${detailLead.whatsapp_valid === true ? 'is-green' : 'is-muted'}`}>
                      WhatsApp {detailLead.whatsapp_valid === true ? 'valid' : 'unverified'}
                    </span>
                    {detailLead.ai_score != null && <span className="smd-chip is-blue">AI score {detailLead.ai_score}</span>}
                    <span className="smd-chip is-neutral">Status: {detailLead.lead_status || 'new'}</span>
                    {detailLead.verification_status && <span className="smd-chip is-neutral">{detailLead.verification_status}</span>}
                  </div>

                  <section className="smd-detail-section">
                    <h3>Contact & location</h3>
                    <dl className="smd-detail-list">
                      <div>
                        <dt><Icon name="phone" size={13} /> Phones</dt>
                        <dd>
                          {(detailLead.phones || []).length
                            ? (detailLead.phones || []).map((phone) => <a key={phone} href={`tel:${phone}`}>{phone}</a>)
                            : <span className="is-muted">—</span>}
                        </dd>
                      </div>
                      <div>
                        <dt><Icon name="mail" size={13} /> Emails</dt>
                        <dd>
                          {(detailLead.emails || []).length
                            ? (detailLead.emails || []).map((email) => <a key={email} href={`mailto:${email}`}>{email}</a>)
                            : <span className="is-muted">—</span>}
                        </dd>
                      </div>
                      <div>
                        <dt><Icon name="globe" size={13} /> Website</dt>
                        <dd>
                          {detailLead.website
                            ? <a href={detailLead.website} target="_blank" rel="noreferrer">{detailLead.website} <Icon name="external" size={11} /></a>
                            : <span className="is-muted">—</span>}
                        </dd>
                      </div>
                      <div>
                        <dt><Icon name="pin" size={13} /> Address</dt>
                        <dd>{detailLead.address || [detailLead.city, detailLead.state, detailLead.pincode].filter(Boolean).join(', ') || '—'}</dd>
                      </div>
                      {(detailLead.city || detailLead.state || detailLead.pincode) && (
                        <div>
                          <dt>City / State</dt>
                          <dd>{[detailLead.city, detailLead.state, detailLead.pincode].filter(Boolean).join(' · ')}</dd>
                        </div>
                      )}
                      {detailLead.google_place_id && (
                        <div>
                          <dt>Google Place ID</dt>
                          <dd className="is-mono">{detailLead.google_place_id}</dd>
                        </div>
                      )}
                    </dl>
                  </section>

                  {(detailLead.instagram || detailLead.facebook || detailLead.linkedin || detailLead.youtube || detailLead.twitter_x || detailLead.tiktok) && (
                    <section className="smd-detail-section">
                      <h3>Social profiles</h3>
                      <div className="smd-social-links">
                        {[
                          ['Instagram', detailLead.instagram],
                          ['Facebook', detailLead.facebook],
                          ['LinkedIn', detailLead.linkedin],
                          ['YouTube', detailLead.youtube],
                          ['X / Twitter', detailLead.twitter_x],
                          ['TikTok', detailLead.tiktok],
                        ].filter(([, url]) => Boolean(url)).map(([label, url]) => (
                          <a key={label} href={url} target="_blank" rel="noreferrer">
                            {label} <Icon name="external" size={11} />
                          </a>
                        ))}
                      </div>
                    </section>
                  )}

                  <section className="smd-detail-section">
                    <h3>Ownership & activity</h3>
                    <dl className="smd-detail-list is-two-col">
                      <div><dt>Extracted by</dt><dd>{detailLead.extracted_by_name || '—'}</dd></div>
                      <div><dt>Primary source</dt><dd>{SOURCE_LABEL[detailLead.source_type] || detailLead.source_type || '—'}</dd></div>
                      <div><dt>Lead status</dt><dd>{detailLead.lead_status || 'new'}</dd></div>
                      <div><dt>Outreach status</dt><dd>{detailLead.outreach_status || 'Not contacted'}</dd></div>
                      <div><dt>First seen</dt><dd>{fmtDate(detailLead.first_seen_at)}</dd></div>
                      <div><dt>Last seen</dt><dd>{fmtDate(detailLead.last_seen_at)}</dd></div>
                      <div><dt>Last contacted</dt><dd>{fmtDate(detailLead.last_contacted_at)}</dd></div>
                      <div><dt>Source records</dt><dd>{num(detailSources.length)}</dd></div>
                    </dl>
                    {detailLead.source_url && (
                      <a className="smd-detail-source-url" href={detailLead.source_url} target="_blank" rel="noreferrer">
                        Open primary source <Icon name="external" size={12} />
                      </a>
                    )}
                  </section>

                  <section className="smd-detail-section">
                    <h3>Source history</h3>
                    <div className="smd-source-history">
                      {detailSources.map((source) => (
                        <div key={source.id} className="smd-source-history-row">
                          <div className="smd-source-history-top">
                            <SourceBadge source={source.source_type} />
                            <span className="is-mono">#{source.source_ref}</span>
                          </div>
                          <div className="smd-source-history-meta">
                            {source.captured_by ? <span>By {source.captured_by}</span> : null}
                            <span>{fmtDate(source.captured_at || source.created_at)}</span>
                            {source.source_url ? (
                              <a href={source.source_url} target="_blank" rel="noreferrer">View source <Icon name="external" size={10} /></a>
                            ) : null}
                          </div>
                        </div>
                      ))}
                    </div>
                  </section>

                  {detailOutreach.length > 0 && (
                    <section className="smd-detail-section">
                      <h3>Outreach history</h3>
                      <div className="smd-source-history">
                        {detailOutreach.map((item) => (
                          <div key={item.id} className="smd-source-history-row">
                            <div className="smd-source-history-top">
                              <span className="smd-chip is-green">{item.status || 'sent'}</span>
                              <span className="is-mono">{fmtDate(item.sent_at)}</span>
                            </div>
                            <div className="smd-source-history-meta">
                              <span>{item.phone_e164}</span>
                              {item.ngo_id ? <span>NGO {item.ngo_id}</span> : null}
                            </div>
                          </div>
                        ))}
                      </div>
                    </section>
                  )}
                </>
              )}
            </div>
          </aside>
        </div>
      )}
    </div>
  )
}
