import { useCallback, useEffect, useMemo, useState } from 'react'
import { AlertTriangle, CheckCircle2, Download, Info, RefreshCw, Search, Users } from 'lucide-react'
import { apiGet } from '../api/auth'
import { toast } from '../../../components/Toast'
import { istMonthKey } from '../../../utils/istDate'

const CATEGORY_META = {
  premium: { label: 'Premium', color: '#6d28d9', bg: '#f5f3ff', border: '#ddd6fe' },
  high: { label: 'High Value', color: '#1d4ed8', bg: '#eff6ff', border: '#bfdbfe' },
  medium: { label: 'Medium', color: '#0284c7', bg: '#f0fdfa', border: '#99f6e4' },
  low: { label: 'Low Value', color: '#b45309', bg: '#fffbeb', border: '#fde68a' },
  below: { label: 'Below Low', color: '#475569', bg: '#f8fafc', border: '#e2e8f0' },
}
const CATEGORY_ORDER = ['premium', 'high', 'medium', 'low', 'below']
const cat = (k) => CATEGORY_META[k] || CATEGORY_META.below
const ngoCode = (n) => String(n?.code || n?.name || '').toUpperCase()
const inr = (v) => `₹${Math.round(Number(v) || 0).toLocaleString('en-IN')}`
const nf = (v) => Number(v || 0).toLocaleString('en-IN')
const PAGE_SIZE = 50

const REASON_LABELS = {
  inactive: 'Inactive — last donation 12+ months ago',
  no_station: 'No live station assignment',
  dnd: 'Marked DND',
  excluded_station: 'Excluded fresh-data station (BFD/AFD/MFD)',
  not_in_snapshot: 'Eligible but missing from run snapshot',
  no_run: 'No run generated for this month',
}

function Badge({ category }) {
  const m = cat(category)
  return (
    <span style={{ display: 'inline-block', padding: '2px 8px', borderRadius: 20, fontSize: 11, fontWeight: 700, color: m.color, background: m.bg, border: `1px solid ${m.border}` }}>
      {m.label}
    </span>
  )
}

function StatCard({ label, value, sub, tone = '#0f172a', bg = '#fff' }) {
  return (
    <div style={{ flex: 1, minWidth: 150, background: bg, border: '1px solid #e5e7eb', borderRadius: 12, padding: '14px 16px' }}>
      <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: '.04em', textTransform: 'uppercase', color: '#64748b' }}>{label}</div>
      <div style={{ fontSize: 24, fontWeight: 800, color: tone, marginTop: 4 }}>{value}</div>
      {sub ? <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 2 }}>{sub}</div> : null}
    </div>
  )
}

export default function MonthlyDonors() {
  const [ngos, setNgos] = useState([])
  const [ngoId, setNgoId] = useState('')
  const [month, setMonth] = useState(istMonthKey())
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const [q, setQ] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [page, setPage] = useState(1)

  useEffect(() => {
    let alive = true
    apiGet('/ngo-admin/ngos/all')
      .then(list => {
        if (!alive) return
        const usable = (Array.isArray(list) ? list : []).filter(n => ['BSCT', 'AFLF', 'MANN'].includes(ngoCode(n)))
        setNgos(usable)
        const first = usable.find(n => ngoCode(n) === 'BSCT') || usable[0]
        if (first) setNgoId(first.id)
      })
      .catch(e => { if (alive) setError(e?.message || 'Failed to load NGOs') })
    return () => { alive = false }
  }, [])

  const load = useCallback(async () => {
    if (!ngoId) return
    setLoading(true)
    setError('')
    try {
      const res = await apiGet(`/ngo-admin/monthly-donors/report?ngo_id=${encodeURIComponent(ngoId)}&month=${encodeURIComponent(month)}`)
      setData(res)
      setPage(1)
    } catch (e) {
      setError(e?.message || 'Failed to load monthly donor report')
      setData(null)
    } finally {
      setLoading(false)
    }
  }, [ngoId, month])

  useEffect(() => { load() }, [load])

  const selectedNgo = ngos.find(n => n.id === ngoId)
  const donors = Array.isArray(data?.donors) ? data.donors : []

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase()
    return donors.filter(d => {
      if (categoryFilter && d.category !== categoryFilter) return false
      if (statusFilter === 'active' && !d.active) return false
      if (statusFilter === 'inactive' && d.active) return false
      if (statusFilter === 'in_run' && !d.in_run) return false
      if (statusFilter === 'not_in_run' && d.in_run) return false
      if (statusFilter === 'eligible' && !d.eligible) return false
      if (!term) return true
      return String(d.donor_name || '').toLowerCase().includes(term)
        || String(d.mobile_number || '').includes(term)
        || String(d.mobile_2 || '').includes(term)
        || String(d.station || '').toLowerCase().includes(term)
        || String(d.fro_name || '').toLowerCase().includes(term)
    })
  }, [donors, q, categoryFilter, statusFilter])

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const safePage = Math.min(page, pageCount)
  const pageRows = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE)

  useEffect(() => { if (page > pageCount) setPage(pageCount) }, [page, pageCount])

  const exportCsv = () => {
    if (filtered.length === 0) { toast('Nothing to export', 'error'); return }
    const head = ['NGO', 'Donor ID', 'Donor', 'Mobile', 'Station', 'FRO', 'Category', 'Status', 'Receipts', 'Total', 'Average', 'Avg gap (days)', 'Last 12 months receipts', 'Months with donation', 'First donation', 'Last donation', 'In run', 'Reason not in run']
    const lines = filtered.map(d => [
      ngoCode(selectedNgo), d.donor_id, d.donor_name, d.mobile_number, d.station, d.fro_name,
      cat(d.category).label, d.status, d.receipt_count, d.total_amount, d.avg_amount, d.avg_gap_days,
      d.last12_count, d.months12, d.first_receipt_date, d.last_receipt_date,
      d.in_run ? 'Yes' : 'No', d.reason ? (REASON_LABELS[d.reason] || d.reason) : '',
    ])
    const csv = [head, ...lines].map(cols => cols.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `monthly-donors-${ngoCode(selectedNgo) || 'ngo'}-${month}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const reasonEntries = Object.entries(data?.reasons || {}).filter(([, n]) => Number(n) > 0)

  return (
    <div style={{ padding: '22px 24px 40px', maxWidth: 1600, margin: '0 auto' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', gap: 14, marginBottom: 18 }}>
        <div style={{ flex: 1, minWidth: 280 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
            <div style={{ width: 38, height: 38, borderRadius: 10, background: '#ecfdf5', color: '#047857', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Users size={20} /></div>
            <div>
              <h1 style={{ margin: 0, fontSize: 21, fontWeight: 800, color: '#0f172a' }}>Monthly Donors</h1>
              <div style={{ fontSize: 12, color: '#64748b' }}>
                Full monthly book from receipts + audit against the {month} allocation run.
              </div>
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <input type="month" value={month} onChange={e => setMonth(e.target.value || istMonthKey())}
            style={{ height: 36, padding: '0 10px', borderRadius: 8, border: '1px solid #d1d5db', background: '#fff', fontSize: 13 }} />
          <select value={ngoId} onChange={e => setNgoId(e.target.value)}
            style={{ height: 36, padding: '0 10px', borderRadius: 8, border: '1px solid #d1d5db', background: '#fff', fontSize: 13, fontWeight: 600 }}>
            {ngos.map(n => <option key={n.id} value={n.id}>{ngoCode(n)} — {n.name}</option>)}
          </select>
          <button type="button" className="btn" onClick={load} disabled={loading || !ngoId} style={{ height: 36, display: 'inline-flex', alignItems: 'center', gap: 7 }}>
            <RefreshCw size={15} className={loading ? 'spin' : ''} /> {loading ? 'Loading…' : 'Refresh'}
          </button>
          <button type="button" className="btn" onClick={exportCsv} style={{ height: 36, display: 'inline-flex', alignItems: 'center', gap: 7 }}>
            <Download size={15} /> Export CSV
          </button>
        </div>
      </div>

      {error ? (
        <div style={{ marginBottom: 14, padding: '10px 12px', borderRadius: 8, background: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c', fontSize: 12.5 }}>{error}</div>
      ) : null}

      {data ? (
        <>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 14 }}>
            <StatCard label="Monthly book (root)" value={nf(data.totals?.monthly)} sub="2+ donations, avg gap ≤ 1.5 months (sub-monthly included)" />
            <StatCard label="Active" value={nf(data.totals?.active)} sub={`Last donation on/after ${data.window?.from || ''}`} tone="#0284c7" />
            <StatCard label="Inactive" value={nf(data.totals?.inactive)} sub="No donation in the 12-month window — included for reactivation" tone="#b45309" />
            <StatCard label="Eligible for run" value={nf(data.totals?.eligible)} sub="All monthly + station + not DND/excluded (inactive included)" tone="#15803d" />
            <StatCard label={`In ${data.month} run`} value={nf(data.totals?.in_run)} sub={data.run ? `Snapshot: ${nf(data.totals?.run_snapshot_total)} · ${data.run.status}` : 'No run generated'} tone="#6d28d9" />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.35fr) minmax(0, 1fr)', gap: 14, marginBottom: 14 }}>
            <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
              <div style={{ padding: '13px 16px', borderBottom: '1px solid #f1f5f9', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <div style={{ fontSize: 13.5, fontWeight: 800, color: '#0f172a' }}>Category audit</div>
                <div style={{ fontSize: 11, color: '#94a3b8' }}>{ngoCode(selectedNgo)} · {data.month}</div>
              </div>
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
                  <thead>
                    <tr style={{ background: '#f8fafc', color: '#64748b', textTransform: 'uppercase', fontSize: 10, letterSpacing: '.04em' }}>
                      <th style={{ textAlign: 'left', padding: '9px 12px' }}>Category</th>
                      <th style={{ textAlign: 'right', padding: '9px 12px' }}>Root book</th>
                      <th style={{ textAlign: 'right', padding: '9px 12px' }}>Active</th>
                      <th style={{ textAlign: 'right', padding: '9px 12px' }}>Eligible</th>
                      <th style={{ textAlign: 'right', padding: '9px 12px' }}>In run</th>
                    </tr>
                  </thead>
                  <tbody>
                    {CATEGORY_ORDER.map(key => (
                      <tr key={key} style={{ borderTop: '1px solid #f1f5f9' }}>
                        <td style={{ padding: '9px 12px' }}><Badge category={key} /></td>
                        <td style={{ padding: '9px 12px', textAlign: 'right', fontWeight: 700 }}>{nf(data.categories?.monthly?.[key])}</td>
                        <td style={{ padding: '9px 12px', textAlign: 'right' }}>{nf(data.categories?.active?.[key])}</td>
                        <td style={{ padding: '9px 12px', textAlign: 'right', color: '#15803d', fontWeight: 600 }}>{nf(data.categories?.eligible?.[key])}</td>
                        <td style={{ padding: '9px 12px', textAlign: 'right', color: '#6d28d9', fontWeight: 700 }}>{nf(data.categories?.in_run?.[key])}</td>
                      </tr>
                    ))}
                    <tr style={{ borderTop: '2px solid #e2e8f0', background: '#f8fafc' }}>
                      <td style={{ padding: '10px 12px', fontWeight: 800 }}>Total</td>
                      <td style={{ padding: '10px 12px', textAlign: 'right', fontWeight: 800 }}>{nf(data.totals?.monthly)}</td>
                      <td style={{ padding: '10px 12px', textAlign: 'right', fontWeight: 800 }}>{nf(data.totals?.active)}</td>
                      <td style={{ padding: '10px 12px', textAlign: 'right', fontWeight: 800, color: '#15803d' }}>{nf(data.totals?.eligible)}</td>
                      <td style={{ padding: '10px 12px', textAlign: 'right', fontWeight: 800, color: '#6d28d9' }}>{nf(data.totals?.in_run)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            <div className="card" style={{ padding: 16 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 13.5, fontWeight: 800, color: '#0f172a' }}>
                <AlertTriangle size={16} style={{ color: '#d97706' }} /> Why the run is lower
              </div>
              <div style={{ fontSize: 11.5, color: '#64748b', marginTop: 4, lineHeight: 1.5 }}>
                Root book {nf(data.totals?.monthly)} → Eligible {nf(data.totals?.eligible)} → In run {nf(data.totals?.in_run)}.
                {' '}Inactive donors ({nf(data.totals?.inactive)}) stay in the eligible monthly queue so FROs can reactivate them.
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 7, marginTop: 12 }}>
                {reasonEntries.length === 0 ? (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: '#15803d' }}>
                    <CheckCircle2 size={15} /> No donor is missing from this run.
                  </div>
                ) : reasonEntries.map(([key, count]) => (
                  <div key={key} style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10, padding: '7px 9px', background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 7 }}>
                    <span style={{ fontSize: 11.5, color: '#92400e' }}>{REASON_LABELS[key] || key}</span>
                    <strong style={{ fontSize: 12, color: '#b45309', flexShrink: 0 }}>{nf(count)}</strong>
                  </div>
                ))}
              </div>

              {Number(data.totals?.inactive) > 0 && (
                <div style={{ marginTop: 10, paddingTop: 9, borderTop: '1px dashed #fde68a' }}>
                  <div style={{ fontSize: 10, fontWeight: 800, letterSpacing: '.04em', textTransform: 'uppercase', color: '#92400e', marginBottom: 6 }}>
                    Inactive book — last donation age
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 6 }}>
                    {[
                      ['12–24 months', data.inactive_buckets?.['12_24']],
                      ['24–36 months', data.inactive_buckets?.['24_36']],
                      ['36+ months', data.inactive_buckets?.['36_plus']],
                    ].map(([label, count]) => (
                      <div key={label} style={{ background: '#fff', border: '1px solid #f1f5f9', borderRadius: 7, padding: '7px 8px' }}>
                        <div style={{ fontSize: 10, color: '#94a3b8' }}>{label}</div>
                        <div style={{ fontSize: 15, fontWeight: 800, color: '#b45309' }}>{nf(count)}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {data.totals?.eligible !== data.totals?.in_run ? (
                <div style={{ marginTop: 10, fontSize: 11.5, color: '#b45309' }}>
                  {nf(Number(data.totals?.eligible) - Number(data.totals?.in_run))} eligible donor(s) are not in the run snapshot — regenerate the run for {data.month} to include them.
                </div>
              ) : null}
            </div>
          </div>

          <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
            <div style={{ padding: '13px 16px', borderBottom: '1px solid #f1f5f9', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <div style={{ position: 'relative', flex: '1 1 240px', minWidth: 210 }}>
                <Search size={15} style={{ position: 'absolute', left: 10, top: 10, color: '#94a3b8' }} />
                <input value={q} onChange={e => { setQ(e.target.value); setPage(1) }} placeholder="Search donor, mobile, station or FRO…"
                  style={{ width: '100%', height: 34, padding: '0 10px 0 32px', borderRadius: 8, border: '1px solid #d1d5db', fontSize: 12.5 }} />
              </div>
              <select value={categoryFilter} onChange={e => { setCategoryFilter(e.target.value); setPage(1) }}
                style={{ height: 34, borderRadius: 8, border: '1px solid #d1d5db', padding: '0 8px', fontSize: 12.5 }}>
                <option value="">All categories</option>
                {CATEGORY_ORDER.map(k => <option key={k} value={k}>{cat(k).label}</option>)}
              </select>
              <select value={statusFilter} onChange={e => { setStatusFilter(e.target.value); setPage(1) }}
                style={{ height: 34, borderRadius: 8, border: '1px solid #d1d5db', padding: '0 8px', fontSize: 12.5 }}>
                <option value="">All statuses</option>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
                <option value="eligible">Eligible for run</option>
                <option value="in_run">In run</option>
                <option value="not_in_run">Not in run</option>
              </select>
              <div style={{ marginLeft: 'auto', fontSize: 12, color: '#64748b' }}>
                {nf(filtered.length)} of {nf(donors.length)} donors
              </div>
            </div>

            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5, minWidth: 1180 }}>
                <thead>
                  <tr style={{ background: '#f8fafc', color: '#64748b', textTransform: 'uppercase', fontSize: 10, letterSpacing: '.04em' }}>
                    <th style={{ textAlign: 'left', padding: '10px 12px' }}>Donor</th>
                    <th style={{ textAlign: 'left', padding: '10px 12px' }}>Mobile</th>
                    <th style={{ textAlign: 'left', padding: '10px 12px' }}>Station</th>
                    <th style={{ textAlign: 'left', padding: '10px 12px' }}>FRO</th>
                    <th style={{ textAlign: 'left', padding: '10px 12px' }}>Category</th>
                    <th style={{ textAlign: 'left', padding: '10px 12px' }}>Status</th>
                    <th style={{ textAlign: 'right', padding: '10px 12px' }}>Donations</th>
                    <th style={{ textAlign: 'right', padding: '10px 12px' }}>Avg</th>
                    <th style={{ textAlign: 'right', padding: '10px 12px' }}>Gap</th>
                    <th style={{ textAlign: 'right', padding: '10px 12px' }}>Last 12m</th>
                    <th style={{ textAlign: 'left', padding: '10px 12px' }}>Last donation</th>
                    <th style={{ textAlign: 'left', padding: '10px 12px' }}>Run</th>
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    <tr><td colSpan={12} style={{ padding: 28, textAlign: 'center', color: '#94a3b8' }}>Loading monthly donors…</td></tr>
                  ) : pageRows.length === 0 ? (
                    <tr><td colSpan={12} style={{ padding: 28, textAlign: 'center', color: '#94a3b8' }}>No monthly donors match these filters.</td></tr>
                  ) : pageRows.map(d => (
                    <tr key={d.donor_id} style={{ borderTop: '1px solid #f1f5f9' }}>
                      <td style={{ padding: '9px 12px', fontWeight: 600, color: '#0f172a', minWidth: 180 }}>{d.donor_name}</td>
                      <td style={{ padding: '9px 12px', fontFamily: 'monospace', whiteSpace: 'nowrap' }}>{d.mobile_number || '—'}</td>
                      <td style={{ padding: '9px 12px', whiteSpace: 'nowrap' }}>{d.station || '—'}</td>
                      <td style={{ padding: '9px 12px', whiteSpace: 'nowrap' }}>{d.fro_name || '—'}</td>
                      <td style={{ padding: '9px 12px' }}><Badge category={d.category} /></td>
                      <td style={{ padding: '9px 12px', whiteSpace: 'nowrap' }}>
                        <span style={{ fontSize: 11, fontWeight: 700, color: d.active ? '#15803d' : '#b45309', background: d.active ? '#ecfdf5' : '#fffbeb', border: `1px solid ${d.active ? '#bbf7d0' : '#fde68a'}`, borderRadius: 20, padding: '2px 8px' }}>
                          {d.status}
                        </span>
                      </td>
                      <td style={{ padding: '9px 12px', textAlign: 'right' }}>{nf(d.receipt_count)}</td>
                      <td style={{ padding: '9px 12px', textAlign: 'right', whiteSpace: 'nowrap' }}>{inr(d.avg_amount)}</td>
                      <td style={{ padding: '9px 12px', textAlign: 'right', whiteSpace: 'nowrap' }}>{Number(d.avg_gap_days || 0).toFixed(1)}d</td>
                      <td style={{ padding: '9px 12px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                        {nf(d.last12_count)} <span style={{ color: '#94a3b8' }}>({nf(d.months12)}m)</span>
                      </td>
                      <td style={{ padding: '9px 12px', whiteSpace: 'nowrap' }}>{d.last_receipt_date || '—'}</td>
                      <td style={{ padding: '9px 12px', minWidth: 170 }}>
                        {d.in_run ? (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11, fontWeight: 700, color: '#15803d' }}>
                            <CheckCircle2 size={13} /> In run
                          </span>
                        ) : (
                          <span style={{ fontSize: 11, color: '#b45309' }} title={REASON_LABELS[d.reason] || d.reason}>
                            {REASON_LABELS[d.reason] || d.reason || 'Not in run'}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: '10px 14px', borderTop: '1px solid #f1f5f9', flexWrap: 'wrap' }}>
              <div style={{ fontSize: 11.5, color: '#64748b' }}>
                Definitions: monthly = 2+ donations & avg gap ≤ 1.5 months (sub-monthly included) · Active = last donation on/after {data.window?.from} · Eligible = all monthly + live station + not DND/excluded (inactive included).
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <button className="btn btn-sm" disabled={safePage <= 1} onClick={() => setPage(p => Math.max(1, p - 1))}>Prev</button>
                <span style={{ fontSize: 12, color: '#475569' }}>Page {safePage} / {pageCount}</span>
                <button className="btn btn-sm" disabled={safePage >= pageCount} onClick={() => setPage(p => Math.min(pageCount, p + 1))}>Next</button>
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 7, marginTop: 12, fontSize: 11.5, color: '#64748b' }}>
            <Info size={14} style={{ flexShrink: 0, marginTop: 1 }} />
            <span>
              The root monthly book is computed directly from receipts: 2+ donations and avg gap ≤ 1.5 months.
              It intentionally includes <strong>sub-monthly</strong> and <strong>inactive</strong> monthly donors, so it can be larger than an older <strong>monthly.xlsx</strong> export.
              The run leaves out only donors that cannot be routed (no station), are DND, or sit on an excluded fresh-data station.
            </span>
          </div>
        </>
      ) : !loading && !error ? (
        <div className="card" style={{ padding: 40, textAlign: 'center', color: '#64748b', fontSize: 13 }}>
          Select an NGO and month to view the monthly donor report.
        </div>
      ) : null}
    </div>
  )
}
