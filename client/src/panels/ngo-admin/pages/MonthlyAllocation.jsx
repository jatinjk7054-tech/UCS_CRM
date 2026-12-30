import { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, RefreshCw, Search, Users, X, RotateCcw, ChevronDown, ChevronRight, Layers } from 'lucide-react';
import { apiGet, apiPost } from '../api/auth';
import { toast } from '../../../components/Toast';
import { istMonthKey } from '../../../utils/istDate';

const CATEGORY_META = {
  premium: { label: 'Premium', color: '#6d28d9', bg: '#f5f3ff', border: '#ddd6fe' },
  high: { label: 'High', color: '#1d4ed8', bg: '#eff6ff', border: '#bfdbfe' },
  medium: { label: 'Medium', color: '#0284c7', bg: '#f0fdfa', border: '#99f6e4' },
  low: { label: 'Low', color: '#b45309', bg: '#fffbeb', border: '#fde68a' },
  below: { label: 'Below Low', color: '#475569', bg: '#f8fafc', border: '#e2e8f0' },
};
const CATEGORY_ORDER = ['premium', 'high', 'medium', 'low', 'below'];
const catMeta = (k) => CATEGORY_META[k] || CATEGORY_META.below;
const ngoCode = (n) => String(n?.code || n?.name || '').toUpperCase();
const inr = (v) => `₹${Math.round(Number(v) || 0).toLocaleString('en-IN')}`;
const nf = (v) => Number(v || 0).toLocaleString('en-IN');

function Badge({ category }) {
  const m = catMeta(category);
  return (
    <span style={{ display: 'inline-block', padding: '2px 8px', borderRadius: 20, fontSize: 11, fontWeight: 700, color: m.color, background: m.bg, border: `1px solid ${m.border}` }}>
      {m.label}
    </span>
  );
}

function StatCard({ label, value, tone = '#0f172a', sub }) {
  return (
    <div style={{ flex: 1, minWidth: 150, background: '#fff', border: '1px solid #e5e7eb', borderRadius: 12, padding: '14px 16px' }}>
      <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: '.04em', textTransform: 'uppercase', color: '#64748b' }}>{label}</div>
      <div style={{ fontSize: 24, fontWeight: 800, color: tone, marginTop: 4 }}>{value}</div>
      {sub ? <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 2 }}>{sub}</div> : null}
    </div>
  );
}

function Modal({ title, subtitle, onClose, children, width = 560 }) {
  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 2000, background: 'rgba(15,23,42,.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }} onMouseDown={onClose}>
      <div style={{ width: `min(${width}px, 100%)`, maxHeight: '88vh', overflow: 'auto', background: '#fff', borderRadius: 16, boxShadow: '0 24px 70px rgba(2,6,23,.35)' }} onMouseDown={e => e.stopPropagation()}>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12, padding: '18px 20px', borderBottom: '1px solid #f1f5f9' }}>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 16, fontWeight: 800, color: '#0f172a' }}>{title}</div>
            {subtitle ? <div style={{ fontSize: 12, color: '#64748b', marginTop: 2 }}>{subtitle}</div> : null}
          </div>
          <button type="button" onClick={onClose} style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: '#94a3b8' }} aria-label="Close"><X size={18} /></button>
        </div>
        <div style={{ padding: 20 }}>{children}</div>
      </div>
    </div>
  );
}

export default function MonthlyAllocation() {
  const [ngos, setNgos] = useState([]);
  const [ngoId, setNgoId] = useState('');
  const [month, setMonth] = useState(istMonthKey());
  const [runs, setRuns] = useState([]);
  const [run, setRun] = useState(null);
  const [summary, setSummary] = useState({ rows: [], totals: { total: 0, assigned: 0, unassigned: 0 } });
  const [donors, setDonors] = useState([]);
  const [stations, setStations] = useState([]);
  const [loading, setLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState('');

  const [q, setQ] = useState('');
  const [stationFilter, setStationFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  const [selectedBuckets, setSelectedBuckets] = useState(new Set());
  const [assignOpen, setAssignOpen] = useState(false);
  const [ownerStations, setOwnerStations] = useState([]);
  const [assignMode, setAssignMode] = useState('single');
  const [assignNote, setAssignNote] = useState('');
  const [assigning, setAssigning] = useState(false);

  const [drawer, setDrawer] = useState(null); // { station, category }
  const [historyOpen, setHistoryOpen] = useState(false);
  const [busyRevert, setBusyRevert] = useState(false);

  const selectedNgo = ngos.find(n => n.id === ngoId);

  const loadRuns = useCallback(async (id = ngoId) => {
    if (!id) return [];
    const list = await apiGet(`/ngo-admin/monthly-runs?ngo_id=${encodeURIComponent(id)}`);
    setRuns(Array.isArray(list) ? list : []);
    return Array.isArray(list) ? list : [];
  }, [ngoId]);

  const loadRunData = useCallback(async (r) => {
    if (!r) { setSummary({ rows: [], totals: { total: 0, assigned: 0, unassigned: 0 } }); setDonors([]); return; }
    setLoading(true);
    try {
      const [s, d] = await Promise.all([
        apiGet(`/ngo-admin/monthly-runs/${r.id}/summary`),
        apiGet(`/ngo-admin/monthly-runs/${r.id}/donors`),
      ]);
      setSummary(s || { rows: [], totals: {} });
      setDonors(Array.isArray(d) ? d : []);
      setSelectedBuckets(new Set());
    } catch (e) {
      setError(e?.message || 'Failed to load run');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const list = await apiGet('/ngo-admin/ngos/all');
        const usable = (Array.isArray(list) ? list : []).filter(n => ['BSCT', 'AFLF', 'MANN'].includes(ngoCode(n)));
        if (!alive) return;
        setNgos(usable);
        const first = usable.find(n => ngoCode(n) === 'BSCT') || usable[0];
        if (first) setNgoId(first.id);
      } catch (e) {
        if (alive) setError(e?.message || 'Failed to load NGOs');
      }
    })();
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (!ngoId) return;
    let alive = true;
    (async () => {
      setLoading(true);
      try {
        const [list, fr] = await Promise.all([
          loadRuns(ngoId, month),
          apiGet(`/ngo-admin/monthly-stations?ngo_id=${encodeURIComponent(ngoId)}`),
        ]);
        if (!alive) return;
        setStations(Array.isArray(fr) ? fr : []);
        const current = (list || []).find(r => r.month === month) || null;
        setRun(current);
        await loadRunData(current);
      } catch (e) {
        if (alive) setError(e?.message || 'Failed to load');
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [ngoId, month, loadRuns, loadRunData]);

  const generate = async () => {
    if (!ngoId) return;
    setGenerating(true);
    setError('');
    try {
      const res = await apiPost('/ngo-admin/monthly-runs', { month, ngo_id: ngoId });
      toast(`Monthly run generated: ${res.total} donors`, 'success');
      const list = await loadRuns(ngoId, month);
      const current = (list || []).find(r => r.month === month) || null;
      setRun(current);
      await loadRunData(current);
    } catch (e) {
      setError(e?.message || 'Generate failed');
      toast(e?.message || 'Generate failed', 'error');
    } finally {
      setGenerating(false);
    }
  };

  const stationOptions = useMemo(
    () => [...new Set((summary.rows || []).map(r => r.station).filter(Boolean))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })),
    [summary.rows],
  );

  const filteredDonors = useMemo(() => {
    const term = q.trim().toLowerCase();
    return donors.filter(d => {
      if (stationFilter && d.station !== stationFilter) return false;
      if (categoryFilter && d.category !== categoryFilter) return false;
      if (statusFilter === 'assigned' && !d.allocation_id) return false;
      if (statusFilter === 'unassigned' && d.allocation_id) return false;
      if (!term) return true;
      return String(d.donor_name || '').toLowerCase().includes(term)
        || String(d.mobile_number || '').includes(term)
        || String(d.mobile_2 || '').includes(term);
    });
  }, [donors, q, stationFilter, categoryFilter, statusFilter]);

  const toggleBucket = (row) => {
    const key = `${row.station}|${row.category}`;
    setSelectedBuckets(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  };

  const selectedDonors = useMemo(() => donors.filter(d => selectedBuckets.has(`${d.station}|${d.category}`)), [donors, selectedBuckets]);
  const selectedAssignedCount = useMemo(() => selectedDonors.filter(d => d.allocation_id).length, [selectedDonors]);

  const openAssign = () => {
    if (!run) return;
    if (selectedDonors.length === 0) { toast('Select at least one bucket', 'error'); return; }
    setOwnerStations([]);
    setAssignMode('single');
    setAssignNote('');
    setAssignOpen(true);
  };

  const submitAssign = async () => {
    if (!run) return;
    if (ownerStations.length === 0) { toast('Select at least one station', 'error'); return; }
    if (assignMode === 'single' && ownerStations.length !== 1) { toast('Single mode needs exactly one station', 'error'); return; }
    setAssigning(true);
    try {
      const body = {
        run_id: run.id,
        donor_ids: selectedDonors.map(d => d.donor_id),
        owner_station: ownerStations[0],
        owner_stations: ownerStations,
        mode: assignMode,
        note: assignNote || undefined,
      };
      const res = await apiPost('/ngo-admin/monthly-allocations', body);
      toast(`Assigned ${res.assigned} donors`, 'success');
      setAssignOpen(false);
      await loadRunData(run);
    } catch (e) {
      toast(e?.message || 'Assign failed', 'error');
    } finally {
      setAssigning(false);
    }
  };

  const revertAll = async () => {
    if (!run) return;
    if (!window.confirm(`Revert ALL monthly allocations for ${run.ngo_code || ''} ${run.month}? Donors will return to their station queues.`)) return;
    setBusyRevert(true);
    try {
      const res = await apiPost('/ngo-admin/monthly-allocations/revert', { run_id: run.id, all: true, reason: 'admin revert all' });
      toast(`Reverted ${res.reverted} allocations`, 'success');
      await loadRunData(run);
    } catch (e) {
      toast(e?.message || 'Revert failed', 'error');
    } finally {
      setBusyRevert(false);
    }
  };

  const revertDonor = async (donor) => {
    if (!run || !donor?.allocation_id) return;
    if (!window.confirm(`Revert ${donor.donor_name}? The donor will return to ${donor.station}.`)) return;
    try {
      await apiPost('/ngo-admin/monthly-allocations/revert', { run_id: run.id, donor_ids: [donor.donor_id], reason: 'admin revert donor' });
      toast('Allocation reverted', 'success');
      await loadRunData(run);
    } catch (e) {
      toast(e?.message || 'Revert failed', 'error');
    }
  };

  const exportCsv = () => {
    const rows = filteredDonors;
    if (rows.length === 0) { toast('Nothing to export', 'error'); return; }
    const head = ['NGO', 'Station', 'Donor', 'Mobile', 'Category', 'Frequency', 'Receipts', 'Total', 'Average', 'Last donation', 'Assigned to'];
    const lines = rows.map(d => [
      selectedNgo ? ngoCode(selectedNgo) : '', d.station || '', d.donor_name || '', d.mobile_number || '',
      catMeta(d.category).label, d.frequency_label || '', d.receipt_count || 0,
      d.total_amount || 0, d.avg_amount || 0, d.last_receipt_date || '', d.owner_station ? `${d.owner_station}${d.owner_name ? ` (${d.owner_name})` : ''}` : '',
    ]);
    const csv = [head, ...lines].map(cols => cols.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `monthly-${ngoCode(selectedNgo) || 'ngo'}-${month}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const drawerDonors = useMemo(() => {
    if (!drawer) return [];
    return filteredDonors.filter(d => d.station === drawer.station && d.category === drawer.category);
  }, [filteredDonors, drawer]);

  return (
    <div style={{ padding: '22px 24px 40px', maxWidth: 1500, margin: '0 auto' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', gap: 14, marginBottom: 18 }}>
        <div style={{ flex: 1, minWidth: 260 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
            <div style={{ width: 38, height: 38, borderRadius: 10, background: '#eef2ff', color: '#4338ca', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Layers size={20} /></div>
            <div>
              <h1 style={{ margin: 0, fontSize: 21, fontWeight: 800, color: '#0f172a' }}>Monthly Allocation</h1>
              <div style={{ fontSize: 12, color: '#64748b' }}>Per-NGO monthly donors, split by station and category. Sub-monthly and inactive reactivation donors are included; ownership is never moved.</div>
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
          <button type="button" className="btn btn-primary" onClick={generate} disabled={generating || !ngoId} style={{ height: 36, display: 'inline-flex', alignItems: 'center', gap: 7 }}>
            <RefreshCw size={15} className={generating ? 'spin' : ''} /> {generating ? 'Generating…' : run ? 'Regenerate' : 'Generate run'}
          </button>
          <button type="button" className="btn" onClick={exportCsv} style={{ height: 36, display: 'inline-flex', alignItems: 'center', gap: 7 }}>
            <Download size={15} /> Export CSV
          </button>
        </div>
      </div>

      {error ? (
        <div style={{ marginBottom: 14, padding: '10px 12px', borderRadius: 8, background: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c', fontSize: 12.5 }}>{error}</div>
      ) : null}

      {!run && !loading ? (
        <div className="card" style={{ padding: 40, textAlign: 'center' }}>
          <div style={{ fontSize: 15, fontWeight: 700, color: '#334155' }}>No monthly run for {month}</div>
          <div style={{ fontSize: 12.5, color: '#64748b', margin: '6px 0 16px' }}>Generate the run to snapshot every monthly donor for {ngoCode(selectedNgo) || 'this NGO'} and start allocating them.</div>
          <button className="btn btn-primary" onClick={generate} disabled={generating}>Generate {month}</button>
        </div>
      ) : null}

      {run ? (
        <>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 14 }}>
            <StatCard label="Monthly donors" value={nf(summary.totals?.total)} sub={`${run.ngo_code || ''} • ${month} • sub-monthly + inactive included`} />
            <StatCard label="Active" value={nf(summary.totals?.active)} tone="#0284c7" />
            <StatCard label="Inactive" value={nf(summary.totals?.inactive)} tone="#b45309" sub="reactivation leads" />
            <StatCard label="Assigned" value={nf(summary.totals?.assigned)} tone="#15803d" />
            <StatCard label="Unassigned" value={nf(summary.totals?.unassigned)} tone="#b45309" />
            <StatCard label="Stations" value={nf(stationOptions.length)} />
            <StatCard label="Categories" value={nf(CATEGORY_ORDER.filter(c => (summary.rows || []).some(r => r.category === c && r.total > 0)).length)} />
          </div>

          <div className="card" style={{ padding: 14, marginBottom: 14 }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <div style={{ position: 'relative', flex: '1 1 220px', minWidth: 200 }}>
                <Search size={15} style={{ position: 'absolute', left: 10, top: 10, color: '#94a3b8' }} />
                <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search donor name or mobile…"
                  style={{ width: '100%', height: 34, padding: '0 10px 0 32px', borderRadius: 8, border: '1px solid #d1d5db', fontSize: 12.5 }} />
              </div>
              <select value={stationFilter} onChange={e => setStationFilter(e.target.value)} style={{ height: 34, borderRadius: 8, border: '1px solid #d1d5db', padding: '0 8px', fontSize: 12.5 }}>
                <option value="">All stations</option>
                {stationOptions.map(s => <option key={s} value={s}>{s}</option>)}
              </select>
              <select value={categoryFilter} onChange={e => setCategoryFilter(e.target.value)} style={{ height: 34, borderRadius: 8, border: '1px solid #d1d5db', padding: '0 8px', fontSize: 12.5 }}>
                <option value="">All categories</option>
                {CATEGORY_ORDER.map(c => <option key={c} value={c}>{catMeta(c).label}</option>)}
              </select>
              <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)} style={{ height: 34, borderRadius: 8, border: '1px solid #d1d5db', padding: '0 8px', fontSize: 12.5 }}>
                <option value="">All statuses</option>
                <option value="assigned">Assigned</option>
                <option value="unassigned">Unassigned</option>
              </select>
              <div style={{ flex: 1 }} />
              <button type="button" className="btn" onClick={revertAll} disabled={busyRevert || !summary.totals?.assigned}
                style={{ height: 34, display: 'inline-flex', alignItems: 'center', gap: 6, color: '#b91c1c', borderColor: '#fecaca' }}>
                <RotateCcw size={14} /> {busyRevert ? 'Reverting…' : 'Revert all'}
              </button>
            </div>
          </div>

          <div className="card" style={{ overflow: 'hidden' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 14px', borderBottom: '1px solid #f1f5f9', background: '#f8fafc' }}>
              <div style={{ fontSize: 13, fontWeight: 800, color: '#0f172a' }}>Station × Category</div>
              <div style={{ fontSize: 11.5, color: '#64748b' }}>{filteredDonors.length.toLocaleString('en-IN')} donors match the filters</div>
              <div style={{ flex: 1 }} />
              {selectedBuckets.size > 0 ? (
                <button className="btn btn-primary" onClick={openAssign} style={{ height: 32, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <Users size={14} /> {selectedAssignedCount > 0 ? 'Reassign' : 'Assign'} {selectedDonors.length} donors
                </button>
              ) : (
                <div style={{ fontSize: 11.5, color: '#94a3b8' }}>Tick buckets to bulk-assign</div>
              )}
            </div>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
                <thead>
                  <tr style={{ background: '#fff', color: '#64748b', textAlign: 'left' }}>
                    <th style={{ width: 36, padding: '9px 10px' }} />
                    <th style={{ padding: '9px 10px', fontWeight: 700 }}>Station</th>
                    <th style={{ padding: '9px 10px', fontWeight: 700 }}>Category</th>
                    <th style={{ padding: '9px 10px', fontWeight: 700, textAlign: 'right' }}>Monthly</th>
                    <th style={{ padding: '9px 10px', fontWeight: 700, textAlign: 'right' }}>Active</th>
                    <th style={{ padding: '9px 10px', fontWeight: 700, textAlign: 'right' }}>Inactive</th>
                    <th style={{ padding: '9px 10px', fontWeight: 700, textAlign: 'right' }}>Assigned</th>
                    <th style={{ padding: '9px 10px', fontWeight: 700, textAlign: 'right' }}>Unassigned</th>
                    <th style={{ padding: '9px 10px', fontWeight: 700, textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {(summary.rows || []).filter(r => (!stationFilter || r.station === stationFilter) && (!categoryFilter || r.category === categoryFilter)).map((r, i) => {
                    const key = `${r.station}|${r.category}`;
                    const checked = selectedBuckets.has(key);
                    return (
                      <tr key={key} style={{ borderTop: '1px solid #f1f5f9', background: checked ? '#f8fafc' : undefined }}>
                        <td style={{ padding: '8px 10px' }}>
                          <input type="checkbox" checked={checked} disabled={r.total === 0} onChange={() => toggleBucket(r)} />
                        </td>
                        <td style={{ padding: '8px 10px', fontWeight: 700, color: '#0f172a' }}>{r.station}</td>
                        <td style={{ padding: '8px 10px' }}><Badge category={r.category} /></td>
                        <td style={{ padding: '8px 10px', textAlign: 'right', fontWeight: 700 }}>{nf(r.total)}</td>
                        <td style={{ padding: '8px 10px', textAlign: 'right', color: '#0284c7', fontWeight: 600 }}>{nf(r.active)}</td>
                        <td style={{ padding: '8px 10px', textAlign: 'right', color: '#b45309', fontWeight: 600 }}>{nf(r.inactive)}</td>
                        <td style={{ padding: '8px 10px', textAlign: 'right', color: r.assigned ? '#15803d' : '#94a3b8', fontWeight: 600 }}>{nf(r.assigned)}</td>
                        <td style={{ padding: '8px 10px', textAlign: 'right', color: r.unassigned ? '#b45309' : '#94a3b8', fontWeight: 600 }}>{nf(r.unassigned)}</td>
                        <td style={{ padding: '8px 10px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                          <button className="btn btn-sm" onClick={() => setDrawer({ station: r.station, category: r.category })} style={{ marginRight: 6 }}>View</button>
                          <button className="btn btn-sm btn-primary" disabled={r.total === 0}
                            onClick={() => { setSelectedBuckets(new Set([key])); setOwnerStations([]); setAssignMode('single'); setAssignNote(''); setAssignOpen(true); }}>
                            {r.unassigned === 0 && r.assigned > 0 ? 'Reassign' : 'Assign'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                  {(summary.rows || []).length === 0 ? (
                    <tr><td colSpan={9} style={{ padding: 30, textAlign: 'center', color: '#94a3b8' }}>No monthly donors in this run.</td></tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          </div>

          <div style={{ marginTop: 16 }} className="card">
            <button type="button" onClick={() => setHistoryOpen(v => !v)} style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 8, padding: '12px 14px', border: 'none', background: 'transparent', cursor: 'pointer', textAlign: 'left' }}>
              {historyOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
              <span style={{ fontSize: 13, fontWeight: 800, color: '#0f172a' }}>Run history</span>
              <span style={{ fontSize: 11.5, color: '#64748b' }}>{runs.length} run{runs.length === 1 ? '' : 's'}</span>
            </button>
            {historyOpen ? (
              <div style={{ borderTop: '1px solid #f1f5f9' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
                  <thead><tr style={{ color: '#64748b', textAlign: 'left' }}><th style={{ padding: '8px 14px' }}>Month</th><th style={{ padding: '8px 14px' }}>NGO</th><th style={{ padding: '8px 14px', textAlign: 'right' }}>Donors</th><th style={{ padding: '8px 14px', textAlign: 'right' }}>Assigned</th><th style={{ padding: '8px 14px' }}>Status</th><th style={{ padding: '8px 14px' }} /></tr></thead>
                  <tbody>
                    {runs.map(r => (
                      <tr key={r.id} style={{ borderTop: '1px solid #f1f5f9' }}>
                        <td style={{ padding: '8px 14px', fontWeight: 700 }}>{r.month}</td>
                        <td style={{ padding: '8px 14px' }}>{r.ngo_code}</td>
                        <td style={{ padding: '8px 14px', textAlign: 'right' }}>{nf(r.total)}</td>
                        <td style={{ padding: '8px 14px', textAlign: 'right' }}>{nf(r.assigned)}</td>
                        <td style={{ padding: '8px 14px' }}><span className="pill" style={{ background: '#eef2ff', color: '#4338ca' }}>{r.status}</span></td>
                        <td style={{ padding: '8px 14px', textAlign: 'right' }}>
                          <button className="btn btn-sm" onClick={async () => { setMonth(r.month); setRun(r); await loadRunData(r); }}>Open</button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </div>
        </>
      ) : null}

      {loading ? <div style={{ marginTop: 12, fontSize: 12, color: '#64748b' }}>Loading…</div> : null}

      {assignOpen ? (
        <Modal
          title={`${selectedAssignedCount > 0 ? 'Reassign' : 'Assign'} ${selectedDonors.length} monthly donors`}
          subtitle={`${ngoCode(selectedNgo)} • ${month} • ${[...selectedBuckets].map(k => k.split('|').map((v, i) => (i === 0 ? v : catMeta(v).label)).join(' — ')).join(', ')}`}
          onClose={() => setAssignOpen(false)}
          width={620}
        >
          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', marginBottom: 12 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5 }}>
              <input type="radio" checked={assignMode === 'single'} onChange={() => setAssignMode('single')} /> One station
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5 }}>
              <input type="radio" checked={assignMode === 'even'} onChange={() => setAssignMode('even')} /> Even split across stations
            </label>
          </div>
          <div style={{ maxHeight: 280, overflow: 'auto', border: '1px solid #e5e7eb', borderRadius: 10, padding: 8 }}>
            {stations.length === 0 ? <div style={{ fontSize: 12, color: '#94a3b8', padding: 10 }}>No stations found for this NGO.</div> : null}
            {stations.map(s => {
              const checked = ownerStations.includes(s.station);
              return (
                <label key={s.station} style={{ display: 'flex', alignItems: 'center', gap: 9, padding: '7px 8px', borderRadius: 7, cursor: 'pointer', background: checked ? '#f0fdf4' : undefined }}>
                  <input type="checkbox" checked={checked} onChange={() => {
                    setOwnerStations(prev => {
                      if (assignMode === 'single') return checked ? [] : [s.station];
                      return checked ? prev.filter(x => x !== s.station) : [...prev, s.station];
                    });
                  }} />
                  <span style={{ flex: 1, fontSize: 12.5, fontWeight: 700, color: '#0f172a' }}>{s.station}</span>
                  <span style={{ fontSize: 11, color: s.has_fro ? '#64748b' : '#b45309' }}>{s.fro_name || 'No FRO — queue will wait'}</span>
                </label>
              );
            })}
          </div>
          {selectedAssignedCount > 0 ? (
            <div style={{ marginTop: 12, padding: '9px 11px', borderRadius: 8, background: '#fffbeb', border: '1px solid #fde68a', color: '#92400e', fontSize: 12 }}>
              {selectedAssignedCount} donor{selectedAssignedCount === 1 ? '' : 's'} already assigned. Reassigning will move them to the selected station for this month; donor ownership stays unchanged.
            </div>
          ) : null}
          <div style={{ marginTop: 12 }}>
            <label style={{ fontSize: 11.5, color: '#64748b', fontWeight: 700 }}>Note (optional)</label>
            <input value={assignNote} onChange={e => setAssignNote(e.target.value)} placeholder="e.g. Premium bucket — Dec"
              style={{ width: '100%', height: 34, marginTop: 4, padding: '0 10px', borderRadius: 8, border: '1px solid #d1d5db', fontSize: 12.5 }} />
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>
            <button className="btn" onClick={() => setAssignOpen(false)} disabled={assigning}>Cancel</button>
            <button className="btn btn-primary" onClick={submitAssign} disabled={assigning || ownerStations.length === 0}>
              {assigning ? 'Assigning…' : `${selectedAssignedCount > 0 ? 'Reassign' : 'Assign'} ${selectedDonors.length}`}
            </button>
          </div>
        </Modal>
      ) : null}

      {drawer ? (
        <Modal
          title={`${drawer.station} — ${catMeta(drawer.category).label}`}
          subtitle={`${drawerDonors.length} monthly donors`}
          onClose={() => setDrawer(null)}
          width={920}
        >
          <div style={{ maxHeight: '60vh', overflow: 'auto', border: '1px solid #e5e7eb', borderRadius: 10 }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
              <thead style={{ position: 'sticky', top: 0, background: '#f8fafc', zIndex: 1 }}>
                <tr style={{ color: '#64748b', textAlign: 'left' }}>
                  <th style={{ padding: '8px 10px' }}>Donor</th>
                  <th style={{ padding: '8px 10px' }}>Mobile</th>
                  <th style={{ padding: '8px 10px', textAlign: 'right' }}>Avg</th>
                  <th style={{ padding: '8px 10px' }}>Frequency</th>
                  <th style={{ padding: '8px 10px' }}>Last</th>
                  <th style={{ padding: '8px 10px' }}>Assigned to</th>
                  <th style={{ padding: '8px 10px' }} />
                </tr>
              </thead>
              <tbody>
                {drawerDonors.map(d => (
                  <tr key={`${d.donor_id}-${d.station}`} style={{ borderTop: '1px solid #f1f5f9' }}>
                    <td style={{ padding: '7px 10px', fontWeight: 600, color: '#0f172a' }}>{d.donor_name}</td>
                    <td style={{ padding: '7px 10px', color: '#475569' }}>{d.mobile_number || d.mobile_2 || '—'}</td>
                    <td style={{ padding: '7px 10px', textAlign: 'right' }}>{inr(d.avg_amount)}</td>
                    <td style={{ padding: '7px 10px', color: '#475569' }}>{d.frequency_label || '—'}</td>
                    <td style={{ padding: '7px 10px', color: '#475569' }}>{d.last_receipt_date || '—'}</td>
                    <td style={{ padding: '7px 10px' }}>{d.owner_station ? <span style={{ color: '#15803d', fontWeight: 700 }}>{d.owner_station}{d.owner_name ? ` · ${d.owner_name}` : ''}</span> : <span style={{ color: '#b45309', fontWeight: 700 }}>Unassigned</span>}</td>
                    <td style={{ padding: '7px 10px', textAlign: 'right' }}>
                      {d.allocation_id ? <button className="btn btn-sm" onClick={() => revertDonor(d)} style={{ color: '#b91c1c', borderColor: '#fecaca' }}>Revert</button> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
