import { useCallback, useEffect, useMemo, useState } from 'react'
import { AlertTriangle, Download, Info, RefreshCw, Search, Target, Users } from 'lucide-react'
import { apiGet } from '../api/auth'
import { toast } from '../../../components/Toast'
import { istMonthKey } from '../../../utils/istDate'

// The reactivation book is derived from the same monthly-donor report the
// Monthly Donors page uses, but only the lapsed half of it. A donor is
// "inactive" there when they have no receipt in the 12 completed months before
// the selected month, which is exactly the audience this plan is for.
const NGO_ORDER = ['BSCT', 'AFLF', 'MANN']
const DAY_MS = 24 * 60 * 60 * 1000
const AVG_DAYS_IN_MONTH = 30.4375
const PAGE_SIZE = 50

const CATEGORY_META = {
  premium: { label: 'Premium', color: '#6d28d9', bg: '#f5f3ff', border: '#ddd6fe' },
  high: { label: 'High Value', color: '#1d4ed8', bg: '#eff6ff', border: '#bfdbfe' },
  medium: { label: 'Medium', color: '#0284c7', bg: '#f0fdfa', border: '#99f6e4' },
  low: { label: 'Low Value', color: '#b45309', bg: '#fffbeb', border: '#fde68a' },
  below: { label: 'Below Low', color: '#475569', bg: '#f8fafc', border: '#e2e8f0' },
}
const CATEGORY_ORDER = ['premium', 'high', 'medium', 'low', 'below']
const catMeta = (key) => CATEGORY_META[key] || CATEGORY_META.below
const ngoCode = (ngo) => String(ngo?.code || ngo?.name || '').toUpperCase()
const inr = (value) => `₹${Math.round(Number(value) || 0).toLocaleString('en-IN')}`
const nf = (value) => Number(value || 0).toLocaleString('en-IN')

const AGE_BUCKETS = [
  { key: '12_24', label: '12–24 months', tone: '#b45309', bg: '#fffbeb', border: '#fde68a' },
  { key: '24_36', label: '24–36 months', tone: '#c2410c', bg: '#fff7ed', border: '#fed7aa' },
  { key: '36_plus', label: '36+ months', tone: '#b91c1c', bg: '#fef2f2', border: '#fecaca' },
]

function monthLabel(key) {
  const match = /^(\d{4})-(\d{2})$/.exec(String(key || ''))
  if (!match) return key || ''
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, 1))
  return date.toLocaleString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' })
}

// Whole calendar months between a receipt date and the first day of the month
// being planned. The report already limits donors to the 12-month window, so
// this only drives the age buckets and the "last gave" column.
function monthsSince(dateStr, monthKey) {
  if (!dateStr || !/^\d{4}-\d{2}$/.test(monthKey || '')) return 0
  const last = new Date(dateStr)
  if (!Number.isFinite(last.getTime())) return 0
  const [year, month] = monthKey.split('-').map(Number)
  const asOn = Date.UTC(year, month - 1, 1)
  const months = (asOn - Date.UTC(last.getUTCFullYear(), last.getUTCMonth(), last.getUTCDate())) / DAY_MS / AVG_DAYS_IN_MONTH
  return Math.max(0, Math.round(months))
}

function ageBucketOf(months) {
  if (months <= 24) return '12_24'
  if (months <= 36) return '24_36'
  return '36_plus'
}

function Badge({ category }) {
  const meta = catMeta(category)
  return (
    <span style={{ display: 'inline-block', padding: '2px 8px', borderRadius: 20, fontSize: 11, fontWeight: 700, color: meta.color, background: meta.bg, border: `1px solid ${meta.border}` }}>
      {meta.label}
    </span>
  )
}

function StatCard({ label, value, sub, tone = '#0f172a' }) {
  return (
    <div style={{ flex: 1, minWidth: 155, background: '#fff', border: '1px solid #e5e7eb', borderRadius: 12, padding: '14px 16px' }}>
      <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: '.04em', textTransform: 'uppercase', color: '#64748b' }}>{label}</div>
      <div style={{ fontSize: 24, fontWeight: 800, color: tone, marginTop: 4 }}>{value}</div>
      {sub ? <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 2 }}>{sub}</div> : null}
    </div>
  )
}

export default function ReactivationMaster() {
  const [ngos, setNgos] = useState([])
  const [ngoFilter, setNgoFilter] = useState('all')
  const [month, setMonth] = useState(istMonthKey())
  const [reports, setReports] = useState({})
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const [q, setQ] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('')
  const [ageFilter, setAgeFilter] = useState('')
  const [page, setPage] = useState(1)

  useEffect(() => {
    let alive = true
    apiGet('/ngo-admin/ngos/all')
      .then((list) => {
        if (!alive) return
        const usable = (Array.isArray(list) ? list : [])
          .filter((ngo) => NGO_ORDER.includes(ngoCode(ngo)))
          .sort((a, b) => NGO_ORDER.indexOf(ngoCode(a)) - NGO_ORDER.indexOf(ngoCode(b)))
        setNgos(usable)
      })
      .catch((e) => { if (alive) setError(e?.message || 'Failed to load NGOs') })
    return () => { alive = false }
  }, [])

  const load = useCallback(async () => {
    if (ngos.length === 0) return
    setLoading(true)
    setError('')
    try {
      const entries = await Promise.all(ngos.map(async (ngo) => {
        const report = await apiGet(`/ngo-admin/monthly-donors/report?ngo_id=${encodeURIComponent(ngo.id)}&month=${encodeURIComponent(month)}`)
        return [ngo.id, report]
      }))
      setReports(Object.fromEntries(entries))
    } catch (e) {
      setError(e?.message || 'Failed to load the reactivation book')
      setReports({})
    } finally {
      setLoading(false)
    }
  }, [ngos, month])

  useEffect(() => { load() }, [load])

  const visibleNgos = useMemo(
    () => (ngoFilter === 'all' ? ngos : ngos.filter((ngo) => String(ngo.id) === String(ngoFilter))),
    [ngos, ngoFilter],
  )

  const rows = useMemo(() => {
    const out = []
    for (const ngo of visibleNgos) {
      const donors = reports[ngo.id]?.donors
      if (!Array.isArray(donors)) continue
      for (const donor of donors) {
        if (donor.active) continue
        const months = monthsSince(donor.last_receipt_date, month)
        out.push({
          ...donor,
          ngo_id: ngo.id,
          ngo_code: ngoCode(ngo),
          ngo_name: ngo.name || '',
          age_months: months,
          age_bucket: ageBucketOf(months),
          monthly_value: (Number(donor.avg_amount) || 0) * (AVG_DAYS_IN_MONTH / Math.max(1, Number(donor.avg_gap_days) || AVG_DAYS_IN_MONTH)),
        })
      }
    }
    return out.sort((a, b) => (b.age_months - a.age_months)
      || (CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category))
      || String(a.donor_name).localeCompare(String(b.donor_name)))
  }, [visibleNgos, reports, month])

  const summary = useMemo(() => {
    let callReady = 0
    let dnd = 0
    let noStation = 0
    let historicValue = 0
    let monthlyValue = 0
    let receipts = 0
    for (const row of rows) {
      if (row.eligible) callReady += 1
      if (row.dnd) dnd += 1
      if (!row.station) noStation += 1
      historicValue += Number(row.total_amount) || 0
      monthlyValue += Number(row.monthly_value) || 0
      receipts += Number(row.receipt_count) || 0
    }
    return {
      count: rows.length,
      callReady,
      dnd,
      noStation,
      historicValue,
      monthlyValue,
      avgReceipts: rows.length ? receipts / rows.length : 0,
    }
  }, [rows])

  const ageBuckets = useMemo(() => {
    const counts = { '12_24': 0, '24_36': 0, '36_plus': 0 }
    for (const row of rows) {
      if (counts[row.age_bucket] != null) counts[row.age_bucket] += 1
    }
    return counts
  }, [rows])

  const ngoBreakdown = useMemo(() => visibleNgos.map((ngo) => {
    const report = reports[ngo.id]
    const donors = (Array.isArray(report?.donors) ? report.donors : []).filter((donor) => !donor.active)
    return {
      id: ngo.id,
      code: ngoCode(ngo),
      name: ngo.name || '',
      count: donors.length,
      callReady: donors.filter((donor) => donor.eligible).length,
      dnd: donors.filter((donor) => donor.dnd).length,
      noStation: donors.filter((donor) => !donor.station).length,
      historicValue: donors.reduce((sum, donor) => sum + (Number(donor.total_amount) || 0), 0),
      window: report?.window,
    }
  }), [visibleNgos, reports])

  const stationPlan = useMemo(() => {
    const groups = new Map()
    for (const row of rows) {
      if (!row.station) continue
      const key = `${row.ngo_code}|${row.station}`
      const group = groups.get(key) || {
        key,
        ngo: row.ngo_code,
        station: row.station,
        fros: new Set(),
        count: 0,
        callReady: 0,
        value: 0,
        lastDate: '',
      }
      if (row.fro_name) group.fros.add(row.fro_name)
      group.count += 1
      if (row.eligible) group.callReady += 1
      group.value += Number(row.monthly_value) || 0
      if (row.last_receipt_date && row.last_receipt_date > group.lastDate) group.lastDate = row.last_receipt_date
      groups.set(key, group)
    }
    return [...groups.values()]
      .map((group) => ({ ...group, fro: [...group.fros].join(', ') }))
      .sort((a, b) => (b.count - a.count) || (b.value - a.value) || a.station.localeCompare(b.station))
  }, [rows])

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase()
    return rows.filter((row) => {
      if (categoryFilter && row.category !== categoryFilter) return false
      if (ageFilter && row.age_bucket !== ageFilter) return false
      if (!term) return true
      return String(row.donor_name || '').toLowerCase().includes(term)
        || String(row.mobile_number || '').includes(term)
        || String(row.mobile_2 || '').includes(term)
        || String(row.station || '').toLowerCase().includes(term)
        || String(row.fro_name || '').toLowerCase().includes(term)
        || String(row.ngo_code || '').toLowerCase().includes(term)
    })
  }, [rows, q, categoryFilter, ageFilter])

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const safePage = Math.min(page, pageCount)
  const pageRows = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE)

  useEffect(() => { if (page > pageCount) setPage(pageCount) }, [page, pageCount])
  useEffect(() => { setPage(1) }, [q, categoryFilter, ageFilter, ngoFilter, month])

  const exportCsv = () => {
    if (filtered.length === 0) {
      toast('Nothing to export', 'error')
      return
    }
    const head = ['NGO', 'Donor', 'Mobile', 'Alt mobile', 'City', 'Station', 'FRO', 'Category', 'Last donation', 'Months inactive', 'Donations', 'Historic value', 'Average gift', 'Est. monthly value', 'Call ready', 'DND']
    const lines = filtered.map((row) => [
      row.ngo_code,
      row.donor_name,
      row.mobile_number,
      row.mobile_2,
      row.city,
      row.station,
      row.fro_name,
      catMeta(row.category).label,
      row.last_receipt_date,
      row.age_months,
      row.receipt_count,
      Math.round(Number(row.total_amount) || 0),
      Math.round(Number(row.avg_amount) || 0),
      Math.round(Number(row.monthly_value) || 0),
      row.eligible ? 'Yes' : 'No',
      row.dnd ? 'Yes' : 'No',
    ])
    const csv = [head, ...lines]
      .map((cols) => cols.map((value) => `"${String(value ?? '').replace(/"/g, '""')}"`).join(','))
      .join('\r\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `reactivation-plan-${ngoFilter === 'all' ? 'all-ngos' : ngoFilter}-${month}.csv`
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const selectedMonthLabel = monthLabel(month)
  const windowHint = reports[visibleNgos[0]?.id]?.window

  return (
    <div style={{ padding: '22px 24px 40px', maxWidth: 1600, margin: '0 auto' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', gap: 14, marginBottom: 18 }}>
        <div style={{ flex: 1, minWidth: 300 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
            <div style={{ width: 38, height: 38, borderRadius: 10, background: '#fff7ed', color: '#c2410c', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Target size={20} />
            </div>
            <div>
              <h1 style={{ margin: 0, fontSize: 21, fontWeight: 800, color: '#0f172a' }}>Reactivation Plan</h1>
              <div style={{ fontSize: 12, color: '#64748b' }}>
                Lapsed monthly donors for {selectedMonthLabel || 'the selected month'}, grouped into a call-ready recovery plan.
              </div>
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <input type="month" value={month} onChange={(e) => setMonth(e.target.value || istMonthKey())}
            style={{ height: 36, padding: '0 10px', borderRadius: 8, border: '1px solid #d1d5db', background: '#fff', fontSize: 13 }} />
          <select value={ngoFilter} onChange={(e) => setNgoFilter(e.target.value)}
            style={{ height: 36, padding: '0 10px', borderRadius: 8, border: '1px solid #d1d5db', background: '#fff', fontSize: 13, fontWeight: 600 }}>
            <option value="all">All NGOs</option>
            {ngos.map((ngo) => <option key={ngo.id} value={ngo.id}>{ngoCode(ngo)} — {ngo.name}</option>)}
          </select>
          <button type="button" className="btn" onClick={load} disabled={loading || ngos.length === 0} style={{ height: 36, display: 'inline-flex', alignItems: 'center', gap: 7 }}>
            <RefreshCw size={15} className={loading ? 'spin' : ''} /> {loading ? 'Loading…' : 'Refresh'}
          </button>
          <button type="button" className="btn" onClick={exportCsv} disabled={loading || filtered.length === 0} style={{ height: 36, display: 'inline-flex', alignItems: 'center', gap: 7 }}>
            <Download size={15} /> Export CSV
          </button>
        </div>
      </div>

      {error ? (
        <div style={{ marginBottom: 14, padding: '10px 12px', borderRadius: 8, background: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c', fontSize: 12.5 }}>{error}</div>
      ) : null}

      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 14 }}>
        <StatCard label="Lapsed donors" value={nf(summary.count)} sub={`No receipt in 12 months before ${selectedMonthLabel}`} tone="#b45309" />
        <StatCard label="Call-ready" value={nf(summary.callReady)} sub="Live station, not DND, not excluded" tone="#15803d" />
        <StatCard label="Needs a station" value={nf(summary.noStation)} sub="Cannot be routed to an FRO yet" tone="#b91c1c" />
        <StatCard label="DND" value={nf(summary.dnd)} sub="Excluded from calling" tone="#475569" />
        <StatCard label="Historic value" value={inr(summary.historicValue)} sub={`${summary.avgReceipts.toFixed(1)} donations per donor on average`} tone="#1d4ed8" />
        <StatCard label="Est. monthly value" value={inr(summary.monthlyValue)} sub="At each donor's previous giving pace" tone="#6d28d9" />
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1.4fr)', gap: 14, marginBottom: 14 }}>
        <div className="card" style={{ padding: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 13.5, fontWeight: 800, color: '#0f172a' }}>
            <AlertTriangle size={16} style={{ color: '#d97706' }} /> How stale is the book?
          </div>
          <div style={{ fontSize: 11.5, color: '#64748b', marginTop: 4, lineHeight: 1.5 }}>
            Measured from {selectedMonthLabel}. Older donors usually need a warmer, more personal first call.
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8, marginTop: 13 }}>
            {AGE_BUCKETS.map((bucket) => (
              <div key={bucket.key} style={{ background: bucket.bg, border: `1px solid ${bucket.border}`, borderRadius: 9, padding: '10px 11px' }}>
                <div style={{ fontSize: 10.5, fontWeight: 700, color: bucket.tone }}>{bucket.label}</div>
                <div style={{ fontSize: 21, fontWeight: 800, color: bucket.tone, marginTop: 2 }}>{nf(ageBuckets[bucket.key])}</div>
              </div>
            ))}
          </div>
          {windowHint ? (
            <div style={{ marginTop: 12, fontSize: 11, color: '#94a3b8' }}>
              Lapse window: {windowHint.from} to {windowHint.to} · plan month {month}
            </div>
          ) : null}
        </div>

        <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
          <div style={{ padding: '13px 16px', borderBottom: '1px solid #f1f5f9', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <div style={{ fontSize: 13.5, fontWeight: 800, color: '#0f172a' }}>NGO split</div>
            <div style={{ fontSize: 11, color: '#94a3b8' }}>{selectedMonthLabel}</div>
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
              <thead>
                <tr style={{ background: '#f8fafc', color: '#64748b', textTransform: 'uppercase', fontSize: 10, letterSpacing: '.04em' }}>
                  <th style={{ textAlign: 'left', padding: '9px 12px' }}>NGO</th>
                  <th style={{ textAlign: 'right', padding: '9px 12px' }}>Lapsed</th>
                  <th style={{ textAlign: 'right', padding: '9px 12px' }}>Call-ready</th>
                  <th style={{ textAlign: 'right', padding: '9px 12px' }}>DND</th>
                  <th style={{ textAlign: 'right', padding: '9px 12px' }}>No station</th>
                  <th style={{ textAlign: 'right', padding: '9px 12px' }}>Historic value</th>
                </tr>
              </thead>
              <tbody>
                {ngoBreakdown.length === 0 ? (
                  <tr><td colSpan={6} style={{ padding: 24, textAlign: 'center', color: '#94a3b8' }}>No NGOs loaded.</td></tr>
                ) : ngoBreakdown.map((row) => (
                  <tr key={row.id} style={{ borderTop: '1px solid #f1f5f9' }}>
                    <td style={{ padding: '9px 12px' }}>
                      <div style={{ fontWeight: 800, color: '#0f172a' }}>{row.code}</div>
                      <div style={{ fontSize: 10.5, color: '#94a3b8' }}>{row.name}</div>
                    </td>
                    <td style={{ padding: '9px 12px', textAlign: 'right', fontWeight: 800, color: '#b45309' }}>{nf(row.count)}</td>
                    <td style={{ padding: '9px 12px', textAlign: 'right', color: '#15803d', fontWeight: 700 }}>{nf(row.callReady)}</td>
                    <td style={{ padding: '9px 12px', textAlign: 'right' }}>{nf(row.dnd)}</td>
                    <td style={{ padding: '9px 12px', textAlign: 'right', color: row.noStation ? '#b91c1c' : '#475569' }}>{nf(row.noStation)}</td>
                    <td style={{ padding: '9px 12px', textAlign: 'right', whiteSpace: 'nowrap' }}>{inr(row.historicValue)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div className="card" style={{ padding: 0, overflow: 'hidden', marginBottom: 14 }}>
        <div style={{ padding: '13px 16px', borderBottom: '1px solid #f1f5f9', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <div style={{ fontSize: 13.5, fontWeight: 800, color: '#0f172a' }}>Station plan</div>
          <div style={{ fontSize: 11, color: '#94a3b8', marginRight: 'auto' }}>Where the calls should happen — highest lapsed book first.</div>
          <div style={{ fontSize: 11.5, color: '#64748b' }}>{nf(stationPlan.length)} station(s) with lapsed donors</div>
        </div>
        <div style={{ overflowX: 'auto', maxHeight: 330 }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5, minWidth: 860 }}>
            <thead style={{ position: 'sticky', top: 0, zIndex: 1 }}>
              <tr style={{ background: '#f8fafc', color: '#64748b', textTransform: 'uppercase', fontSize: 10, letterSpacing: '.04em' }}>
                <th style={{ textAlign: 'left', padding: '9px 12px' }}>Station</th>
                <th style={{ textAlign: 'left', padding: '9px 12px' }}>NGO</th>
                <th style={{ textAlign: 'left', padding: '9px 12px' }}>FRO</th>
                <th style={{ textAlign: 'right', padding: '9px 12px' }}>Lapsed</th>
                <th style={{ textAlign: 'right', padding: '9px 12px' }}>Call-ready</th>
                <th style={{ textAlign: 'right', padding: '9px 12px' }}>Est. monthly value</th>
                <th style={{ textAlign: 'left', padding: '9px 12px' }}>Latest last gift</th>
              </tr>
            </thead>
            <tbody>
              {stationPlan.length === 0 ? (
                <tr><td colSpan={7} style={{ padding: 28, textAlign: 'center', color: '#94a3b8' }}>No station-routed lapsed donors in this view.</td></tr>
              ) : stationPlan.map((row) => (
                <tr key={row.key} style={{ borderTop: '1px solid #f1f5f9' }}>
                  <td style={{ padding: '9px 12px', fontWeight: 700, color: '#0f172a', whiteSpace: 'nowrap' }}>{row.station}</td>
                  <td style={{ padding: '9px 12px', fontWeight: 700 }}>{row.ngo}</td>
                  <td style={{ padding: '9px 12px', color: '#475569' }}>{row.fro || '—'}</td>
                  <td style={{ padding: '9px 12px', textAlign: 'right', fontWeight: 800, color: '#b45309' }}>{nf(row.count)}</td>
                  <td style={{ padding: '9px 12px', textAlign: 'right', color: '#15803d', fontWeight: 700 }}>{nf(row.callReady)}</td>
                  <td style={{ padding: '9px 12px', textAlign: 'right', whiteSpace: 'nowrap' }}>{inr(row.value)}</td>
                  <td style={{ padding: '9px 12px', whiteSpace: 'nowrap' }}>{row.lastDate || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        <div style={{ padding: '13px 16px', borderBottom: '1px solid #f1f5f9', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <div style={{ position: 'relative', flex: '1 1 240px', minWidth: 210 }}>
            <Search size={15} style={{ position: 'absolute', left: 10, top: 10, color: '#94a3b8' }} />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search donor, mobile, station, FRO or NGO…"
              style={{ width: '100%', height: 34, padding: '0 10px 0 32px', borderRadius: 8, border: '1px solid #d1d5db', fontSize: 12.5 }} />
          </div>
          <select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}
            style={{ height: 34, borderRadius: 8, border: '1px solid #d1d5db', padding: '0 8px', fontSize: 12.5 }}>
            <option value="">All categories</option>
            {CATEGORY_ORDER.map((key) => <option key={key} value={key}>{catMeta(key).label}</option>)}
          </select>
          <select value={ageFilter} onChange={(e) => setAgeFilter(e.target.value)}
            style={{ height: 34, borderRadius: 8, border: '1px solid #d1d5db', padding: '0 8px', fontSize: 12.5 }}>
            <option value="">All inactive ages</option>
            {AGE_BUCKETS.map((bucket) => <option key={bucket.key} value={bucket.key}>{bucket.label}</option>)}
          </select>
          <div style={{ marginLeft: 'auto', fontSize: 12, color: '#64748b' }}>
            {nf(filtered.length)} of {nf(rows.length)} lapsed donors
          </div>
        </div>

        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5, minWidth: 1180 }}>
            <thead>
              <tr style={{ background: '#f8fafc', color: '#64748b', textTransform: 'uppercase', fontSize: 10, letterSpacing: '.04em' }}>
                <th style={{ textAlign: 'left', padding: '10px 12px' }}>Donor</th>
                <th style={{ textAlign: 'left', padding: '10px 12px' }}>Mobile</th>
                <th style={{ textAlign: 'left', padding: '10px 12px' }}>NGO</th>
                <th style={{ textAlign: 'left', padding: '10px 12px' }}>Station</th>
                <th style={{ textAlign: 'left', padding: '10px 12px' }}>FRO</th>
                <th style={{ textAlign: 'left', padding: '10px 12px' }}>Category</th>
                <th style={{ textAlign: 'right', padding: '10px 12px' }}>Donations</th>
                <th style={{ textAlign: 'right', padding: '10px 12px' }}>Avg gift</th>
                <th style={{ textAlign: 'right', padding: '10px 12px' }}>Historic value</th>
                <th style={{ textAlign: 'left', padding: '10px 12px' }}>Last donation</th>
                <th style={{ textAlign: 'right', padding: '10px 12px' }}>Inactive</th>
                <th style={{ textAlign: 'left', padding: '10px 12px' }}>Call status</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={12} style={{ padding: 28, textAlign: 'center', color: '#94a3b8' }}>Loading the reactivation book…</td></tr>
              ) : pageRows.length === 0 ? (
                <tr><td colSpan={12} style={{ padding: 28, textAlign: 'center', color: '#94a3b8' }}>
                  {rows.length === 0 ? 'No lapsed monthly donors for this month. The book is fully active.' : 'No lapsed donors match these filters.'}
                </td></tr>
              ) : pageRows.map((row) => (
                <tr key={`${row.ngo_id}-${row.donor_id}`} style={{ borderTop: '1px solid #f1f5f9' }}>
                  <td style={{ padding: '9px 12px', fontWeight: 600, color: '#0f172a', minWidth: 180 }}>
                    {row.donor_name}
                    {row.city ? <div style={{ fontSize: 10.5, color: '#94a3b8', fontWeight: 400 }}>{row.city}</div> : null}
                  </td>
                  <td style={{ padding: '9px 12px', fontFamily: 'monospace', whiteSpace: 'nowrap' }}>
                    {row.mobile_number || '—'}
                    {row.mobile_2 ? <div style={{ fontSize: 10.5, color: '#94a3b8' }}>{row.mobile_2}</div> : null}
                  </td>
                  <td style={{ padding: '9px 12px', fontWeight: 700 }}>{row.ngo_code}</td>
                  <td style={{ padding: '9px 12px', whiteSpace: 'nowrap' }}>{row.station || <span style={{ color: '#b91c1c' }}>No station</span>}</td>
                  <td style={{ padding: '9px 12px', whiteSpace: 'nowrap', color: '#475569' }}>{row.fro_name || '—'}</td>
                  <td style={{ padding: '9px 12px' }}><Badge category={row.category} /></td>
                  <td style={{ padding: '9px 12px', textAlign: 'right' }}>{nf(row.receipt_count)}</td>
                  <td style={{ padding: '9px 12px', textAlign: 'right', whiteSpace: 'nowrap' }}>{inr(row.avg_amount)}</td>
                  <td style={{ padding: '9px 12px', textAlign: 'right', whiteSpace: 'nowrap' }}>{inr(row.total_amount)}</td>
                  <td style={{ padding: '9px 12px', whiteSpace: 'nowrap' }}>{row.last_receipt_date || '—'}</td>
                  <td style={{ padding: '9px 12px', textAlign: 'right', whiteSpace: 'nowrap', fontWeight: 700, color: row.age_months >= 36 ? '#b91c1c' : '#b45309' }}>
                    {row.age_months}m
                  </td>
                  <td style={{ padding: '9px 12px', whiteSpace: 'nowrap' }}>
                    {row.dnd ? (
                      <span style={{ fontSize: 11, fontWeight: 700, color: '#475569', background: '#f1f5f9', border: '1px solid #e2e8f0', borderRadius: 20, padding: '2px 8px' }}>DND</span>
                    ) : row.eligible ? (
                      <span style={{ fontSize: 11, fontWeight: 700, color: '#15803d', background: '#ecfdf5', border: '1px solid #bbf7d0', borderRadius: 20, padding: '2px 8px' }}>Call-ready</span>
                    ) : (
                      <span style={{ fontSize: 11, fontWeight: 700, color: '#b45309', background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 20, padding: '2px 8px' }}>Needs routing</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: '10px 14px', borderTop: '1px solid #f1f5f9', flexWrap: 'wrap' }}>
          <div style={{ fontSize: 11.5, color: '#64748b' }}>
            Lapsed = 2+ donations with an average gap under 1.5 months, and no receipt in the 12 completed months before {selectedMonthLabel}.
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button className="btn btn-sm" disabled={safePage <= 1} onClick={() => setPage((value) => Math.max(1, value - 1))}>Prev</button>
            <span style={{ fontSize: 12, color: '#475569' }}>Page {safePage} / {pageCount}</span>
            <button className="btn btn-sm" disabled={safePage >= pageCount} onClick={() => setPage((value) => Math.min(pageCount, value + 1))}>Next</button>
          </div>
        </div>
      </div>

      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 7, marginTop: 12, fontSize: 11.5, color: '#64748b' }}>
        <Info size={14} style={{ flexShrink: 0, marginTop: 1 }} />
        <span>
          Historic value is everything these donors have given. Estimated monthly value spreads their average gift across their previous giving rhythm, so it is a planning number, not a promise.
          Donors marked <strong>Needs routing</strong> have no live station assignment or sit on an excluded station and must be fixed before an FRO can call them.
        </span>
      </div>
    </div>
  )
}
