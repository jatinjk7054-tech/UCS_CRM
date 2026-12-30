import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  RefreshCw, CalendarDays, TriangleAlert, Trophy, Target, Users, Phone, Download, Megaphone,
} from 'lucide-react';
import {
  apiGet, apiPost, getFroHourlyPerformance, getFroDailyStats, getStationWiseCollection,
} from '../api/auth';
import { toast } from '../../../components/Toast';
import { formatDuration } from '../../../utils/formatDuration';
import { warnToneFor } from '../../../utils/warnTone';
import './dashboardNew.css';

const PERIOD_TABS = [
  ['today', 'Today'],
  ['yesterday', 'Yesterday'],
  ['weekly', 'Weekly'],
  ['monthly', 'Monthly'],
  ['custom', 'Custom'],
];
const PERIOD_LABELS = { today: 'Today', yesterday: 'Yesterday', weekly: 'Weekly', monthly: 'Monthly', custom: 'Custom' };
const GRID_NGO_ORDER = ['bsct', 'aflf', 'mann'];
const NGO_META = {
  bsct: { label: 'BSCT', mark: 'B', color: '#2563eb' },
  aflf: { label: 'AFLF', mark: 'A', color: '#047857' },
  mann: { label: 'MANN', mark: 'M', color: '#be185d' },
};
const STATION_FAMILIES = {
  old: { BSCT: 'BOD', AFLF: 'AOD', MANN: 'MOD' },
  new: { BSCT: 'BFD', AFLF: 'AFD', MANN: 'MFD' },
};
const HIDDEN_FRO_IDS = new Set([
  '0b6af56d-512c-4ffc-a671-a27ad7c7bfe0',
  '766fc6ea-9102-45d9-9475-812287d1bbd7',
]);
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const toIstDate = (d = new Date()) =>
  new Date(new Date(d).getTime() + ((5 * 60) + 30) * 60000).toISOString().slice(0, 10);
const currentIstMonth = () => {
  const ist = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
  return `${ist.getFullYear()}-${String(ist.getMonth() + 1).padStart(2, '0')}`;
};
const currentIstYear = () => {
  const ist = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
  return String(ist.getFullYear());
};
const monthsBetween = (fromYm, toYm) => (
  (Number(toYm.slice(0, 4)) - Number(fromYm.slice(0, 4))) * 12
  + (Number(toYm.slice(5, 7)) - Number(fromYm.slice(5, 7))) + 1
);
const ngoKeyOf = (name) => {
  const s = String(name || '').toLowerCase();
  if (s.includes('bsct')) return 'bsct';
  if (s.includes('aflf')) return 'aflf';
  if (s.includes('mann')) return 'mann';
  return 'other';
};
const fmtMoney = (v) => `₹${Math.round(Number(v) || 0).toLocaleString('en-IN')}`;
const fmtMoney1 = (v) => `₹${(Number(v) || 0).toLocaleString('en-IN', { maximumFractionDigits: 1 })}`;
const fmtCompact = (n) => {
  const v = Math.round(Number(n) || 0);
  if (v >= 10000000) return `₹${(v / 10000000).toFixed(2)} Cr`;
  if (v >= 100000) return `₹${(v / 100000).toFixed(2)} L`;
  if (v >= 1000) return `₹${(v / 1000).toFixed(1)}K`;
  return `₹${v.toLocaleString('en-IN')}`;
};
const initialsOf = (name) => {
  const parts = String(name || '?').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  return (parts.length > 1 ? parts[0][0] + parts[1][0] : parts[0].slice(0, 2)).toUpperCase();
};
const monthLabelOf = (ym) => {
  const [y, m] = String(ym || '').split('-').map(Number);
  if (!y || !m) return ym || '';
  return `${MONTH_NAMES[m - 1] || ''}, ${y}`;
};
const statusOf = (p) => {
  if (!p) return 'offline';
  if (['online', 'on_call'].includes(p.status)) return 'online';
  if (p.status === 'meeting') return 'meeting';
  if (p.status === 'idle') return 'idle';
  return 'offline';
};
const perfBandOf = (score) => {
  if (score === null || score === undefined) return { color: '#94a3b8', label: 'Not scored' };
  if (score >= 90) return { color: '#15803d', label: 'Excellent' };
  if (score >= 75) return { color: '#166534', label: 'Good' };
  if (score >= 50) return { color: '#b45309', label: 'Average' };
  return { color: '#b91c1c', label: 'Poor' };
};

const Sk = ({ w, h = 12, r, style }) => (
  <span className="nga-sk" style={{ width: w, height: h, borderRadius: r ?? Math.min(6, h / 2), ...style }} />
);

function SvgDonut({ present, late, absent }) {
  const r = 30;
  const C = 2 * Math.PI * r; // ~188.5
  const total = Math.max(1, present + late + absent);
  const segs = [
    { v: present, color: '#15803D' },
    { v: late, color: '#D97706' },
    { v: absent, color: '#DC2626' },
  ];
  let offset = 0;
  return (
    <svg viewBox="0 0 80 80" width="80" height="80" aria-hidden="true" style={{ width: 80, height: 80, flexShrink: 0 }}>
      <circle cx="40" cy="40" r={r} fill="none" stroke="#e2e8f0" strokeWidth="10" />
      {segs.map((s, i) => {
        const len = (s.v / total) * C;
        const dash = `${len} ${C}`;
        const dashOffset = -offset;
        offset += len;
        if (s.v <= 0) return null;
        return (
          <circle key={i} cx="40" cy="40" r={r} fill="none" stroke={s.color} strokeWidth="10"
            strokeDasharray={dash} strokeDashoffset={dashOffset} transform="rotate(-90 40 40)" />
        );
      })}
    </svg>
  );
}

export default function DashboardNew() {
  const [accessibleNgos, setAccessibleNgos] = useState([]);
  const [dashPeriod, setDashPeriod] = useState('today');
  const [customFrom, setCustomFrom] = useState(() => toIstDate());
  const [customTo, setCustomTo] = useState(() => toIstDate());
  const [selectedNgoId, setSelectedNgoId] = useState('all');
  const [selectedFroId, setSelectedFroId] = useState('');
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [refreshing, setRefreshing] = useState(false);

  const [dashData, setDashData] = useState(null);
  const [dashLoading, setDashLoading] = useState(true);
  const [stationsData, setStationsData] = useState([]);
  const [suspenseEntries, setSuspenseEntries] = useState([]);
  const [tlData, setTlData] = useState(null);
  const [tlLoading, setTlLoading] = useState(true);
  const [teamData, setTeamData] = useState(null);
  const [teamLoading, setTeamLoading] = useState(true);
  const [weakPerformers, setWeakPerformers] = useState([]);
  const [perfLoading, setPerfLoading] = useState(true);
  const [hourlyLoading, setHourlyLoading] = useState(true);
  const [hourlyFroRows, setHourlyFroRows] = useState([]);
  const [dailyStats, setDailyStats] = useState([]);
  const [connTarget, setConnTarget] = useState(200);
  const [stationCollection, setStationCollection] = useState(null);
  const [stationLoading, setStationLoading] = useState(false);

  const [perfSearch, setPerfSearch] = useState('');
  const [perfStatusFilter, setPerfStatusFilter] = useState('all');
  const [bulkWarnLoading, setBulkWarnLoading] = useState(null);
  const [telePeriod, setTelePeriod] = useState('today');
  const [highSearch, setHighSearch] = useState('');
  const [lowSearch, setLowSearch] = useState('');
  const [lowAttendance, setLowAttendance] = useState('present');
  const [hourlySearch, setHourlySearch] = useState('');
  const [froStatusSearch, setFroStatusSearch] = useState('');
  const [pausingFroId, setPausingFroId] = useState(null);
  const [celebrating, setCelebrating] = useState(false);

  const [stationPeriodMode, setStationPeriodMode] = useState('monthly');
  const [stationMode, setStationMode] = useState('total');
  const [stationMonth, setStationMonth] = useState(currentIstMonth);
  const [stationYear, setStationYear] = useState(currentIstYear);
  const stationAutoApplied = useRef(false);

  const activeRange = useMemo(() => {
    const now = new Date();
    if (dashPeriod === 'today') return { from: toIstDate(), to: toIstDate() };
    if (dashPeriod === 'yesterday') {
      const d = toIstDate(new Date(Date.now() - 86400000));
      return { from: d, to: d };
    }
    if (dashPeriod === 'weekly') {
      const s = new Date(now);
      s.setDate(now.getDate() - now.getDay());
      return { from: toIstDate(s), to: toIstDate(now) };
    }
    if (dashPeriod === 'monthly') {
      const s = new Date(now.getFullYear(), now.getMonth(), 1);
      return { from: toIstDate(s), to: toIstDate(now) };
    }
    return { from: customFrom, to: customTo };
  }, [dashPeriod, customFrom, customTo]);

  const hourlyDate = useMemo(() => {
    const { from, to } = activeRange;
    return from && from === to ? from : (to || toIstDate());
  }, [activeRange]);

  // Accessible NGOs
  useEffect(() => {
    let alive = true;
    apiGet('/ngo-admin/ngos').then((rows) => {
      if (alive) setAccessibleNgos(Array.isArray(rows) ? rows : []);
    }).catch(() => {});
    return () => { alive = false; };
  }, []);

  // Dashboard aggregate (attendance, monthly target, stations)
  useEffect(() => {
    let alive = true;
    const params = new URLSearchParams();
    if (selectedNgoId !== 'all') params.set('ngo_id', selectedNgoId);
    if (activeRange.from) params.set('from', activeRange.from);
    if (activeRange.to) params.set('to', activeRange.to);
    if (refreshNonce > 0) params.set('fresh', '1');
    const qs = params.toString() ? `?${params.toString()}` : '';
    setDashLoading(true);
    apiGet(`/ngo-admin/dashboard${qs}`, { timeout: 180000 })
      .then((d) => { if (alive) setDashData(d); })
      .catch(() => {})
      .finally(() => {
        if (alive) { setRefreshing(false); setDashLoading(false); }
      });
    apiGet('/ngo-admin/stations', { timeout: 180000 })
      .then((st) => { if (alive) setStationsData(Array.isArray(st) ? st : []); })
      .catch(() => {});
    apiGet('/ngo-admin/suspense')
      .then((rows) => { if (alive) setSuspenseEntries(Array.isArray(rows) ? rows : []); })
      .catch(() => {});
    return () => { alive = false; };
  }, [selectedNgoId, activeRange, refreshNonce]);

  // Telecaller dashboard (poll every 15s)
  useEffect(() => {
    let alive = true;
    const params = [];
    if (selectedNgoId !== 'all') params.push(`ngo_id=${selectedNgoId}`);
    if (activeRange.from) params.push(`from=${activeRange.from}`);
    if (activeRange.to) params.push(`to=${activeRange.to}`);
    if (selectedFroId) params.push(`fro_id=${selectedFroId}`);
    if (refreshNonce > 0) params.push('fresh=1');
    const url = `/ngo-admin/tl-dashboard${params.length ? `?${params.join('&')}` : ''}`;
    setTlLoading(true);
    const load = () => {
      apiGet(url)
        .then((d) => { if (alive) setTlData(d); })
        .catch(() => {})
        .finally(() => { if (alive) setTlLoading(false); });
    };
    load();
    const timer = setInterval(load, 15000);
    return () => { alive = false; clearInterval(timer); };
  }, [selectedNgoId, activeRange, selectedFroId, refreshNonce]);

  // Team-wise collection
  useEffect(() => {
    let alive = true;
    const params = new URLSearchParams({ from: activeRange.from, to: activeRange.to });
    if (selectedNgoId !== 'all') params.set('ngo_id', selectedNgoId);
    if (selectedFroId) params.set('fro_id', selectedFroId);
    setTeamLoading(true);
    apiGet(`/ngo-admin/team-collection?${params.toString()}`)
      .then((d) => { if (alive) setTeamData(d || null); })
      .catch(() => { if (alive) setTeamData(null); })
      .finally(() => { if (alive) setTeamLoading(false); });
    return () => { alive = false; };
  }, [activeRange, selectedNgoId, selectedFroId, refreshNonce]);

  // High / Low performance leaderboard
  useEffect(() => {
    let alive = true;
    const p = new URLSearchParams({ from: activeRange.from, to: activeRange.to });
    if (selectedNgoId !== 'all') p.set('ngo_id', selectedNgoId);
    setPerfLoading(true);
    apiGet(`/ngo-admin/fro-performance?${p.toString()}`)
      .then((d) => { if (alive) setWeakPerformers(Array.isArray(d) ? d : []); })
      .catch(() => { if (alive) setWeakPerformers([]); })
      .finally(() => { if (alive) setPerfLoading(false); });
    return () => { alive = false; };
  }, [activeRange, selectedNgoId, refreshNonce]);

  // Hourly performance + FRO daily presence
  useEffect(() => {
    let alive = true;
    const ngo = selectedNgoId !== 'all' ? { ngo_id: selectedNgoId } : {};
    setHourlyLoading(true);
    Promise.allSettled([
      getFroHourlyPerformance({ from: hourlyDate, to: hourlyDate, ...ngo })
        .then((d) => { if (alive) setHourlyFroRows(Array.isArray(d) ? d : []); })
        .catch(() => { if (alive) setHourlyFroRows([]); }),
      getFroDailyStats({ date: hourlyDate, ...ngo })
        .then((d) => { if (alive) setDailyStats(Array.isArray(d) ? d : []); })
        .catch(() => { if (alive) setDailyStats([]); }),
    ]).finally(() => { if (alive) setHourlyLoading(false); });
    return () => { alive = false; };
  }, [hourlyDate, selectedNgoId, refreshNonce]);

  // Connected call target setting
  useEffect(() => {
    let alive = true;
    apiGet('/settings').then((s) => {
      if (alive && s && s.connected_call_target) setConnTarget(Number(s.connected_call_target) || 200);
    }).catch(() => {});
    return () => { alive = false; };
  }, []);

  // Station-wise collection
  const stationRange = useMemo(() => {
    if (stationPeriodMode === 'lifetime') {
      return { lifetime: true, month: null, monthFrom: null, units: 1 };
    }
    if (stationPeriodMode === 'yearly') {
      const y = String(stationYear || currentIstYear());
      return {
        lifetime: false,
        month: `${y}-12`,
        monthFrom: stationMode === 'avg' ? `${y}-01` : null,
        units: 12,
      };
    }
    const to = stationMonth;
    const from = stationMode === 'avg' ? `${String(stationMonth).slice(0, 4)}-01` : null;
    return {
      lifetime: false,
      month: to,
      monthFrom: from,
      units: from ? Math.max(1, monthsBetween(from, to)) : 1,
    };
  }, [stationPeriodMode, stationMode, stationMonth, stationYear]);

  useEffect(() => {
    let alive = true;
    setStationLoading(true);
    const params = stationRange.lifetime
      ? { lifetime: '1' }
      : {
        month: stationRange.month,
        ...(stationRange.monthFrom ? { month_from: stationRange.monthFrom } : {}),
      };
    if (selectedNgoId !== 'all') params.ngo_id = selectedNgoId;
    getStationWiseCollection(params)
      .then((d) => {
        if (!alive) return;
        setStationCollection(d);
        if (!stationAutoApplied.current && stationPeriodMode === 'monthly' && stationMonth === currentIstMonth()
          && Number(d?.total || 0) <= 0 && d?.latest_month) {
          stationAutoApplied.current = true;
          if (d.latest_month !== stationMonth) setStationMonth(d.latest_month);
        }
      })
      .catch(() => { if (alive) setStationCollection(null); })
      .finally(() => { if (alive) setStationLoading(false); });
    return () => { alive = false; };
  }, [stationRange, selectedNgoId, refreshNonce, stationPeriodMode, stationMonth]);

  const stationFigures = useMemo(() => {
    const raw = stationCollection;
    if (!raw) return null;
    if (stationMode !== 'avg') return raw;
    const units = stationPeriodMode === 'lifetime'
      ? Math.max(1, Number(raw.months) || 1)
      : Math.max(1, Number(stationRange.units) || 1);
    const per = (v) => Math.round((Number(v) || 0) / units);
    const stations = (raw.stations || []).map((s) => ({ ...s, amount: per(s.amount) }));
    const other = { ...raw.other, amount: per(raw.other?.amount) };
    const unattributed = { ...raw.unattributed, amount: per(raw.unattributed?.amount) };
    const total = stations.reduce((s, r) => s + r.amount, 0) + other.amount + unattributed.amount;
    return { ...raw, stations, other, unattributed, total };
  }, [stationCollection, stationMode, stationPeriodMode, stationRange]);

  const ngoTabs = useMemo(() => {
    const list = (accessibleNgos || []).filter((n) => n && n.id);
    const order = ['bsct', 'mann', 'aflf', 'other'];
    return list.map((n) => ({ id: n.id, name: n.name || '', key: ngoKeyOf(n.name), label: NGO_META[ngoKeyOf(n.name)]?.label || (n.name || 'Other') }))
      .sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
  }, [accessibleNgos]);

  // Derived collection card
  const collTotal = Number(tlData?.kpis?.received_amount ?? 0);
  const collHighTier = Number(tlData?.kpis?.received_amount_high_tier ?? 0);
  const collByNgo = useMemo(() => {
    const map = { bsct: 0, aflf: 0, mann: 0 };
    for (const row of (tlData?.collections_per_ngo || [])) {
      const k = ngoKeyOf(row.ngo_name);
      if (k in map) map[k] += Number(row.amount) || 0;
    }
    return map;
  }, [tlData]);

  // Suspense card
  const stationInfoMap = useMemo(() => {
    const m = {};
    for (const st of stationsData) m[st.station] = st;
    return m;
  }, [stationsData]);
  const suspense_total = suspenseEntries.reduce((t, e) => t + (Number(e.amount) || 0), 0);
  const suspense_count = suspenseEntries.length;
  const suspenseTiles = useMemo(() => {
    const map = new Map(GRID_NGO_ORDER.map((k) => [k, { key: k, label: NGO_META[k].label, amount: 0, count: 0 }]));
    for (const e of suspenseEntries) {
      const amt = Number(e.amount) || 0;
      const station = e.donor_profiles?.station;
      const ngos = (station && stationInfoMap[station]?.ngos) || [];
      const keys = new Set(ngos.map((n) => ngoKeyOf(n.ngo_name || n.name)).filter((k) => map.has(k)));
      if (keys.size === 0) continue;
      for (const k of keys) {
        const cur = map.get(k);
        cur.amount += amt;
        cur.count += 1;
      }
    }
    return Array.from(map.values()).map((t) => ({ ...t, amount: Math.round(t.amount) }));
  }, [suspenseEntries, stationInfoMap]);

  // Team-wise collection derived
  const teams = useMemo(() => Array.isArray(teamData?.teams) ? teamData.teams : [], [teamData]);
  const teamTotal = Number(teamData?.total) || 0;
  const teamMaxAmount = teams.reduce((m, t) => Math.max(m, Number(t.amount) || 0), 0);
  const teamLeader = teams[0] || null;
  const teamRunnerUp = teams[1] || null;
  const teamGap = teamLeader && teamRunnerUp ? (Number(teamLeader.amount) || 0) - (Number(teamRunnerUp.amount) || 0) : 0;
  const teamMonthTarget = Number(teamData?.month_targets_total) || 0;
  const teamMonthCollected = teams.reduce((s, t) => s + (Number(t.month_amount) || 0), 0);
  const teamMembers = teams.reduce((s, t) => s + (Number(t.members) || 0), 0);
  const teamReceipts = teams.reduce((s, t) => s + (Number(t.receipts) || 0), 0);
  const teamUnassigned = teamData?.unassigned || { amount: 0, receipts: 0 };
  const teamHeadline = !teams.length
    ? 'No teams configured yet — add one in Accounts > Teams.'
    : !teamLeader || Number(teamLeader.amount) <= 0
      ? `${teamLeader?.team || 'Team'} is ready to race.`
      : !teamRunnerUp || Number(teamRunnerUp.amount) <= 0
        ? `${teamLeader.team} is the only team on the board. Own it.`
        : teamGap === 0
          ? `${teamLeader.team} and ${teamRunnerUp.team} are neck and neck.`
          : `${teamLeader.team} leads ${teamRunnerUp.team} by ${fmtMoney(teamGap)} — the podium is still open.`;
  const teamScope = `${PERIOD_LABELS[dashPeriod] || 'Today'} · ${selectedNgoId === 'all' ? 'All NGOs' : (ngoTabs.find((n) => n.id === selectedNgoId)?.label || 'NGO filtered')} · ${selectedFroId ? (tlData?.performance || []).find((p) => String(p.fro_id) === String(selectedFroId))?.fro_name || '1 Telecaller' : 'All Telecallers'}`;

  const celebrate = async () => {
    if (!teamLeader || celebrating) return;
    setCelebrating(true);
    try {
      await apiPost('/notifications/fro-team-broadcast', { teams: [teamLeader.team] });
      toast(`Congratulations sent to ${teamLeader.team}!`, 'success');
    } catch (e) {
      toast(e?.message || 'Could not send the congratulation.', 'error');
    } finally {
      setCelebrating(false);
    }
  };

  // Monthly target card
  const summary = dashData?.summary || {};
  const collSummary = summary.collection || {};
  const monthCollection = Number(collSummary.month?.total) || 0;
  const monthlyTarget = Number(collSummary.monthly_target) || 0;
  const remainingMonthly = Math.max(0, monthlyTarget - monthCollection);
  const monthlyPct = monthlyTarget > 0 ? Math.min(100, Math.round((monthCollection / monthlyTarget) * 100)) : 0;
  const teamTargetsMap = collSummary.team_targets || {};
  const teamTargetEntries = Object.entries(teamTargetsMap).sort((a, b) => (Number(b[1]) || 0) - (Number(a[1]) || 0));

  // Attendance card
  const workers = dashData?.workers || {};
  const activeFroCount = Number(workers.fro?.active ?? workers.fro?.total) || 0;
  const att = workers.attendance || {};
  const workersPresent = Number(att.present) || 0;
  const workersLate = Number(att.late) || 0;
  const workersAbsent = Number(att.absent) || 0;
  const attendancePct = Number(att.pct) || 0;

  // NGO queues + lead channels
  const stationsPerNgo = tlData?.stations_per_ngo || dashData?.stations_per_ngo || {};
  const queueRows = useMemo(() => {
    const entries = Object.entries(stationsPerNgo);
    const byKey = {};
    for (const [name, v] of entries) {
      const k = ngoKeyOf(name);
      if (!NGO_META[k]) continue;
      const total = typeof v === 'number' ? v : (Number(v?.total) || 0);
      const active = v && typeof v === 'object' ? (Number(v.active) || 0) : 0;
      const unused = Array.isArray(v?.inactive_stations) ? v.inactive_stations.length : (Number(v?.inactive) || Math.max(0, total - active));
      byKey[k] = { key: k, label: NGO_META[k].label, total, active, unused };
    }
    return GRID_NGO_ORDER.map((k) => byKey[k] || { key: k, label: NGO_META[k].label, total: 0, active: 0, unused: 0 });
  }, [stationsPerNgo]);

  const leadChannels = useMemo(() => {
    let key = 'bsct';
    if (selectedNgoId !== 'all') {
      const chosen = ngoTabs.find((n) => n.id === selectedNgoId);
      if (chosen && NGO_META[chosen.key]) key = chosen.key;
    }
    const prefix = NGO_META[key].mark;
    const names = [`${prefix}-Email-Leads`, `${prefix}-Google-Leads`, `${prefix}-Meta-Leads`, `${prefix}-WhatsApp-Leads`];
    return names.map((name) => {
      const station = stationsData.find((s) => String(s.station || '').trim() === name);
      const ngos = station?.ngos || [];
      const active = ngos.some((n) => {
        if (selectedNgoId !== 'all' && String(n.ngo_id) !== String(selectedNgoId)) return false;
        return !!n.fro_worker_id;
      });
      return { name, active };
    });
  }, [selectedNgoId, ngoTabs, stationsData]);

  // Telecaller performance
  const basePerfRows = useMemo(
    () => (tlData?.performance || []).filter((p) => !HIDDEN_FRO_IDS.has(p.fro_id)),
    [tlData],
  );
  const bucketCounts = useMemo(() => {
    const counts = { all: 0, online: 0, idle: 0, meeting: 0, offline: 0 };
    for (const p of basePerfRows) {
      const st = statusOf(p);
      counts[st] += 1;
      if (st !== 'offline') counts.all += 1;
    }
    return counts;
  }, [basePerfRows]);
  const perfRows = useMemo(() => {
    const q = perfSearch.trim().toLowerCase();
    const searched = basePerfRows.filter((p) => !q || String(p.fro_name || '').toLowerCase().includes(q));
    if (perfStatusFilter === 'all') return searched.filter((p) => statusOf(p) !== 'offline');
    return searched.filter((p) => statusOf(p) === perfStatusFilter);
  }, [basePerfRows, perfSearch, perfStatusFilter]);

  const ncOf = (p) => p.non_connected_range ?? Math.max(0, (Number(p.calls_range) || 0) - (Number(p.connected_range) || 0));
  const statusesOf = (p) => p.connectedStatuses_range || {};

  const bulkWarnByLevel = async (level) => {
    const targets = perfRows.filter((p) => warnToneFor(p.today_idle_seconds)?.level === level);
    if (targets.length === 0) { toast(`No FROs in the ${level} idle band`, 'info'); return; }
    if (!window.confirm(`Send the ${level} idle warning to ${targets.length} FRO${targets.length === 1 ? '' : 's'}?`)) return;
    setBulkWarnLoading(level);
    let ok = 0;
    let fail = 0;
    await Promise.all(targets.map(async (p) => {
      try { await apiPost('/ngo-admin/notify-fro', { workerId: p.fro_id, level }); ok += 1; }
      catch { fail += 1; }
    }));
    setBulkWarnLoading(null);
    if (fail === 0) toast(`${level[0].toUpperCase() + level.slice(1)} warning sent to ${ok} FRO${ok === 1 ? '' : 's'}`, 'success');
    else toast(`Sent to ${ok}, failed for ${fail}`, fail === targets.length ? 'error' : 'info');
  };

  const exportReport = async () => {
    try {
      const XLSX = await import('xlsx-js-style');
      const rows = perfRows.map((p) => ({
        'FRO Name': p.fro_name || '',
        Status: statusOf(p),
        Score: p.performance_score?.score ?? '',
        'Monthly Target': Math.round(Number(p.monthly_target) || 0),
        Collected: Math.round(Number(p.collected_amount) || 0),
        Remaining: Math.round(Number(p.remaining_target) || 0),
        'P Target': Math.round(Number(p.period_target) || 0),
        Today: Math.round(Number(p.period_today) || 0),
        Idle: formatDuration(p.today_idle_seconds),
        'Monthly Idle': formatDuration(p.month_idle_seconds),
        'Non-Connected Calls': ncOf(p),
        'Connected Calls': Number(p.connected_range) || 0,
        'Leads Done': statusesOf(p).lead_done || 0,
        'Follow-Up': statusesOf(p).scheduled || 0,
        'Follow-Up Overdue': Number(p.overdue_followups) || 0,
        Callback: statusesOf(p).callback || 0,
        'Callback Overdue': Number(p.overdue_calls) || 0,
        'Office / Program Visit': statusesOf(p).office_program_visit || 0,
        'Promise Pay / WA / Email': statusesOf(p).promise_pay_wa_email || 0,
        'Not Interested / Disconnect / No Pickup': statusesOf(p).not_interested_np || 0,
        DND: statusesOf(p).dnd || 0,
        'Logouts Today': Number(p.logout_today) || 0,
      }));
      const ws = XLSX.utils.json_to_sheet(rows);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Telecaller Performance');
      XLSX.writeFile(wb, `telecaller-performance-${toIstDate()}.xlsx`);
    } catch (e) {
      toast(e?.message || 'Could not export the report', 'error');
    }
  };

  // High / Low performance
  const topPerformers = useMemo(
    () => weakPerformers.filter((p) => !HIDDEN_FRO_IDS.has(p.fro_id) && p.monthly_target > 0 && p.punched_in === true && p.performance_pct >= 100)
      .sort((a, b) => b.performance_pct - a.performance_pct),
    [weakPerformers],
  );
  const lowAll = useMemo(
    () => weakPerformers.filter((p) => !HIDDEN_FRO_IDS.has(p.fro_id) && p.performance_pct < 100)
      .sort((a, b) => (Number(b.punched_in) - Number(a.punched_in)) || (a.performance_pct - b.performance_pct)),
    [weakPerformers],
  );
  const highRows = useMemo(
    () => topPerformers.filter((p) => (p.fro_name || '').toLowerCase().includes(highSearch.trim().toLowerCase())),
    [topPerformers, highSearch],
  );
  const lowRows = useMemo(
    () => lowAll.filter((p) => (lowAttendance !== 'absent' ? p.punched_in === true : p.punched_in !== true)
      && (p.fro_name || '').toLowerCase().includes(lowSearch.trim().toLowerCase())),
    [lowAll, lowSearch, lowAttendance],
  );
  const lowCounts = useMemo(() => ({
    present: lowAll.filter((p) => p.punched_in === true).length,
    absent: lowAll.filter((p) => p.punched_in !== true).length,
  }), [lowAll]);

  // Hourly performance
  const hourlyGroups = useMemo(() => {
    const nowHourIST = new Date(Date.now() + 5.5 * 3600 * 1000).getUTCHours();
    const isToday = hourlyDate === toIstDate();
    const elapsedIdx = isToday ? Math.min(11, Math.max(-1, nowHourIST - 9)) : 12;
    const presentIds = dailyStats && dailyStats.length > 0
      ? new Set(dailyStats.filter((s) => s.punched_in === true).map((s) => String(s.fro_id)))
      : null;
    const hourIdxOf = (r) => {
      const m = /^(\d{2}):/.exec(r.hour || '');
      return m ? parseInt(m[1], 10) - 9 : -1;
    };
    const isFuture = (r) => isToday && elapsedIdx >= 0 && hourIdxOf(r) > elapsedIdx;
    const map = {};
    for (const r of hourlyFroRows) {
      const id = r.fro_worker_id ?? r.fro_name ?? 'Unknown';
      if (!map[id]) map[id] = { id, name: r.fro_name || 'Unknown', rows: [], connected: 0, nonConnected: 0 };
      map[id].rows.push(r);
    }
    const groups = Object.values(map).map((g) => {
      g.rows.sort((a, b) => (a.hour || '').localeCompare(b.hour || ''));
      g.connected = 0;
      g.nonConnected = 0;
      for (const r of g.rows) {
        if (isFuture(r)) continue;
        g.connected += r.connected || 0;
        g.nonConnected += r.non_connected || 0;
      }
      return g;
    }).filter((g) => !presentIds || presentIds.has(String(g.id)));
    groups.sort((a, b) => (a.connected - b.connected) || a.name.localeCompare(b.name));
    return { groups, elapsedIdx, isToday };
  }, [hourlyFroRows, dailyStats, hourlyDate]);

  const hourlyDisplay = useMemo(() => {
    const { groups, elapsedIdx, isToday } = hourlyGroups;
    const elapsedHrs = isToday ? Math.max(0, elapsedIdx + 1) : 8;
    const targetPace = Math.round((connTarget * elapsedHrs) / 8);
    const withPerf = groups.map((g) => ({
      ...g,
      perf: targetPace > 0 ? Math.round((g.connected / targetPace) * 1000) / 10 : null,
      left: Math.max(0, connTarget - g.connected),
      targetPace,
    }));
    const q = hourlySearch.trim().toLowerCase();
    return withPerf
      .filter((g) => (!q || g.name.toLowerCase().includes(q)) && (g.perf ?? 0) < 100)
      .sort((a, b) => (a.perf - b.perf) || a.name.localeCompare(b.name));
  }, [hourlyGroups, connTarget, hourlySearch]);

  // FRO Status
  const presentFros = useMemo(() => {
    const q = froStatusSearch.trim().toLowerCase();
    return (tlData?.performance || [])
      .filter((p) => ['online', 'on_call', 'meeting', 'idle'].includes(p.status) || p.is_paused)
      .filter((p) => !q || String(p.fro_name || '').toLowerCase().includes(q))
      .sort((a, b) => String(a.fro_name || '').localeCompare(String(b.fro_name || '')));
  }, [tlData, froStatusSearch]);

  const handleTogglePause = useCallback(async (p) => {
    const id = p.fro_id;
    if (!id || pausingFroId) return;
    const pausing = !p.is_paused;
    if (pausing && !window.confirm(`Pause ${p.fro_name || 'this FRO'}? Their talk and idle timers stop until you resume them.`)) return;
    setPausingFroId(id);
    try {
      await apiPost(`/ngo-admin/fro/${id}/${pausing ? 'pause' : 'resume'}`, {});
      const stamp = new Date().toISOString();
      setTlData((prev) => prev && Array.isArray(prev.performance)
        ? { ...prev, performance: prev.performance.map((row) => String(row.fro_id) === String(id)
          ? { ...row, is_paused: pausing, paused_by: pausing ? (row.paused_by || 'Admin') : null, paused_at: pausing ? (row.paused_at || stamp) : null, status: pausing ? row.status : 'online' }
          : row) }
        : prev);
      setRefreshNonce((n) => n + 1);
      toast(pausing ? `${p.fro_name} paused` : `${p.fro_name} resumed`, 'success');
    } catch (e) {
      toast(e?.message || `Could not ${pausing ? 'pause' : 'resume'} this FRO`, 'error');
    } finally {
      setPausingFroId(null);
    }
  }, [pausingFroId]);

  // Station-wise collection sections
  const stationSections = useMemo(() => {
    const sections = [];
    for (const mode of ['old', 'new']) {
      const prefixes = STATION_FAMILIES[mode];
      const defaultMap = (num) => ({
        bsct: { code: `${prefixes.BSCT}-${num}`, amount: 0, receipts: 0 },
        aflf: { code: `${prefixes.AFLF}-${num}`, amount: 0, receipts: 0 },
        mann: { code: `${prefixes.MANN}-${num}`, amount: 0, receipts: 0 },
        total: 0,
      });
      const rowsMap = new Map();
      const ensure = (num) => {
        if (!rowsMap.has(num)) rowsMap.set(num, defaultMap(num));
        return rowsMap.get(num);
      };
      const add = (stationCode, amount, receipts) => {
        const m = /^([A-Za-z]+)[-_\s]?(\d+)$/.exec(String(stationCode || '').trim());
        if (!m) return false;
        const prefix = m[1].toUpperCase();
        const num = Number(m[2]);
        if (!Number.isFinite(num)) return false;
        const familyEntry = Object.entries(prefixes).find(([, p]) => p === prefix);
        if (!familyEntry) return false;
        const key = familyEntry[0].toLowerCase(); // 'bsct' | 'aflf' | 'mann'
        const row = ensure(num);
        row[key] = { code: `${prefix}-${num}`, amount: Number(amount) || 0, receipts: Number(receipts) || 0 };
        row.total += Number(amount) || 0;
        return true;
      };
      for (const r of (stationFigures?.stations || [])) add(r.station, r.amount, r.receipts);
      // Registered station codes only make sure the row exists — never call
      // add(code, 0, 0) here because it would overwrite a station family's
      // already-collected amount with 0 while leaving row.total intact.
      for (const code of (stationCollection?.registered || [])) {
        const m = /^([A-Za-z]+)[-_\s]?(\d+)$/.exec(String(code || '').trim());
        if (!m) continue;
        const prefix = m[1].toUpperCase();
        const num = Number(m[2]);
        if (!Number.isFinite(num)) continue;
        if (!Object.values(prefixes).includes(prefix)) continue;
        ensure(num);
      }
      const rows = Array.from(rowsMap.entries()).sort((a, b) => a[0] - b[0]).map(([, row]) => row);
      const sums = { bsct: 0, aflf: 0, mann: 0, total: 0, bsctCount: 0, aflfCount: 0, mannCount: 0, totalCount: 0 };
      for (const row of rows) {
        sums.bsct += row.bsct.amount;
        sums.aflf += row.aflf.amount;
        sums.mann += row.mann.amount;
        sums.total += row.total;
        sums.bsctCount += row.bsct.receipts;
        sums.aflfCount += row.aflf.receipts;
        sums.mannCount += row.mann.receipts;
        sums.totalCount += row.bsct.receipts + row.aflf.receipts + row.mann.receipts;
      }
      sections.push({ key: mode, title: mode === 'old' ? 'OLD Stations' : 'NEW Stations', sub: mode === 'old' ? 'Pre-rename codes' : 'Current codes', rows, sums });
    }
    return sections;
  }, [stationFigures, stationCollection]);

  const hasStationData = (stationCollection?.stations?.length || 0) > 0 || (stationCollection?.registered?.length || 0) > 0;
  const stationSectionsTotal = stationSections.reduce((sum, sec) => sum + (Number(sec.sums?.total) || 0), 0);

  const refreshAll = () => {
    setRefreshing(true);
    setRefreshNonce((n) => n + 1);
    window.setTimeout(() => setRefreshing(false), 1200);
  };

  const periodSub = `(As per global filter — e.g. ${PERIOD_LABELS[dashPeriod] || 'Today'})`;

  return (
    <div className="nga-dash-page">
      <header className="nga-dash-header">
        <div>
          <h1>Dashboard</h1>
          <p>Live NGO collections, team targets, telecaller activity, and station performance.</p>
        </div>
        <button type="button" className="nga-dash-btn" onClick={refreshAll} disabled={refreshing}>
          <RefreshCw size={16} className={refreshing ? 'nga-dash-spin' : ''} />
          <span>{refreshing ? 'Refreshing...' : 'Refresh'}</span>
        </button>
      </header>

      <div className="nga-dash-filterbar">
        <div className="nga-dash-filterbar-left">
          <div className="nga-dash-tabs" role="tablist" aria-label="Period filter">
            {PERIOD_TABS.map(([val, label]) => (
              <button key={val} type="button" role="tab" aria-selected={dashPeriod === val}
                className={`nga-dash-tab${dashPeriod === val ? ' is-active' : ''}`}
                onClick={() => { setDashPeriod(val); if (['today', 'yesterday', 'weekly', 'monthly'].includes(val)) setTelePeriod(val); }}>
                {label}
              </button>
            ))}
          </div>
          {dashPeriod === 'custom' && (
            <>
              <input type="date" className="nga-dash-input" value={customFrom} max={customTo}
                onChange={(e) => setCustomFrom(e.target.value)} aria-label="From date" />
              <span className="nga-dash-muted">to</span>
              <input type="date" className="nga-dash-input" value={customTo} min={customFrom}
                onChange={(e) => setCustomTo(e.target.value)} aria-label="To date" />
            </>
          )}
        </div>

        <div className="nga-dash-filterbar-right">
          <div className="nga-dash-tabs" role="tablist" aria-label="NGO filter">
            <button type="button" role="tab" aria-selected={selectedNgoId === 'all'}
              className={`nga-dash-tab nga-dash-ngo-tab${selectedNgoId === 'all' ? ' is-active' : ''}`}
              onClick={() => setSelectedNgoId('all')}>All NGOs</button>
            {ngoTabs.map((n) => (
              <button key={n.id} type="button" role="tab" aria-selected={selectedNgoId === n.id}
                className={`nga-dash-tab nga-dash-ngo-tab is-${n.key}${selectedNgoId === n.id ? ' is-active' : ''}`}
                onClick={() => setSelectedNgoId(n.id)} title={n.name}>{n.label}</button>
            ))}
          </div>
        </div>
      </div>

      {/* Row 1 */}
      <section className="nga-dash-row-2">
        <div className="nga-dash-col">
          <article className="nga-dash-card">
            <div className="nga-dash-card-head">
              <div>
                <div className="nga-dash-title-row">
                  <CalendarDays size={18} color="#d97706" />
                  <h2 className="nga-dash-card-title is-upper">Collection</h2>
                </div>
                <p className="nga-dash-sub">{periodSub}</p>
              </div>
              {tlLoading
                ? <Sk w={120} h={26} />
                : <span className="nga-dash-big-money">{fmtMoney(collTotal)}</span>}
            </div>
            <div className="nga-dash-ngoTiles">
              {GRID_NGO_ORDER.map((k) => (
                <div key={k} className={`nga-dash-ngoTile is-${k}`}>
                  <div className="nga-dash-ngoTile-label">{NGO_META[k].label}</div>
                  <div className="nga-dash-ngoTile-value">
                    {tlLoading ? <Sk w={74} h={16} /> : fmtMoney(collByNgo[k] || 0)}
                  </div>
                </div>
              ))}
            </div>

          </article>

          <article className="nga-dash-card" style={{ flex: 1 }}>
            <div className="nga-dash-card-head">
              <div>
                <div className="nga-dash-title-row">
                  <TriangleAlert size={18} color="#dc2626" />
                  <h2 className="nga-dash-card-title is-upper">Suspense</h2>
                </div>
                <p className="nga-dash-sub">
                  {dashLoading
                    ? <Sk w={138} h={11} />
                    : suspense_count === 0 ? 'No open suspense entries' : `${suspense_count} unresolved ${suspense_count === 1 ? 'entry' : 'entries'}`}
                </p>
              </div>
              <div className="nga-dash-right-text">
                <div className="nga-dash-big-money is-error">
                  {dashLoading ? <Sk w={104} h={26} /> : fmtMoney(suspense_total)}
                </div>
                <div className="nga-dash-sub">Open suspense</div>
              </div>
            </div>
            <div className="nga-dash-ngoTiles">
              {suspenseTiles.map((t) => (
                <div key={t.key} className={`nga-dash-ngoTile is-${t.key}`}>
                  <div className="nga-dash-ngoTile-label">{t.label}</div>
                  <div className="nga-dash-ngoTile-value" style={t.amount > 0 ? { color: 'var(--ufs-error)' } : undefined}>
                    {dashLoading ? <Sk w={74} h={16} /> : fmtMoney(t.amount)}
                  </div>
                  <div className="nga-dash-ngoTile-sub">
                    {dashLoading ? <Sk w={54} h={10} /> : `${t.count} ${t.count === 1 ? 'entry' : 'entries'}`}
                  </div>
                </div>
              ))}
            </div>
          </article>
        </div>

        <article className="nga-dash-card" style={{ display: 'flex', flexDirection: 'column', gap: 16, justifyContent: 'space-between' }}>
          <div className="nga-dash-card-head">
            <div>
              <div className="nga-dash-title-row">
                <Trophy size={18} color="#d97706" />
                <h2 className="nga-dash-card-title is-upper">UCS Team-Wise Collection</h2>
              </div>
              <p className="nga-dash-sub">{teamScope}</p>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
              {teamLoading ? <Sk w={104} h={26} /> : <span className="nga-dash-big-money">{fmtMoney(teamTotal)}</span>}
              <button type="button" className="nga-dash-celebrate" onClick={celebrate}
                disabled={teamLoading || !teamLeader || Number(teamLeader.amount) <= 0 || celebrating}>
                <Megaphone size={14} />
                <span>{celebrating ? 'Sending...' : 'Celebrate'}</span>
              </button>
            </div>
          </div>

          {teamLoading ? (
            <div className="nga-dash-team-list">
              {[68, 56, 48, 42, 34].map((w, i) => (
                <div key={i} className="nga-dash-team-row">
                  <div className="nga-dash-team-left">
                    <Sk w={20} h={20} r={999} />
                    <Sk w={54} h={18} r={4} />
                  </div>
                  <div className="nga-dash-team-track">
                    <Sk w={`${w}%`} h={12} r={999} style={{ display: 'block' }} />
                  </div>
                  <div className="nga-dash-team-right">
                    <Sk w={50} h={14} />
                    <Sk w={38} h={18} r={5} />
                  </div>
                </div>
              ))}
            </div>
          ) : teams.length === 0 ? (
            <div className="nga-dash-empty">No teams configured yet — add one in Accounts &gt; Teams.</div>
          ) : (
            <div className="nga-dash-team-list">
              {teams.slice(0, 8).map((t, i) => {
                const tone = i % 5;
                const targetPct = Number(t.targetPct) || 0;
                const achieved = Number(t.target) > 0
                  ? targetPct
                  : (teamMaxAmount > 0 ? (Number(t.amount) / teamMaxAmount) * 100 : 0);
                const barWidth = Math.min(100, Math.max(2, achieved));
                const remPct = Number(t.target) > 0
                  ? Math.max(0, Math.round(100 - targetPct))
                  : Math.round(Number(t.share) || 0);
                return (
                  <div key={`${t.team}-${i}`} className="nga-dash-team-row">
                    <div className="nga-dash-team-left">
                      <span className={`nga-dash-rank rank-${i + 1}`}>{i + 1}</span>
                      <span className={`nga-dash-team-pill tone-${tone}`} title={t.unrostered ? `${t.team} (not in the team roster)` : t.team}>{t.team}</span>
                    </div>
                    <div className="nga-dash-team-track" title={`${t.team} · ${fmtMoney(t.amount)}`}>
                      <div className={`nga-dash-team-fill tone-${tone}`} style={{ width: `${barWidth}%` }} />
                    </div>
                    <div className="nga-dash-team-right">
                      <span className="nga-dash-team-amt">{fmtMoney(t.amount)}</span>
                      <span className="nga-dash-team-pct">{remPct}%</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <div className="nga-dash-team-foot">
            {teamLoading ? (
              <>
                <Sk w="46%" h={12} />
                <Sk w="62%" h={10} />
                <Sk w="74%" h={10} />
                <Sk w="36%" h={10} />
              </>
            ) : (
              <>
                <div><strong>{teamHeadline}</strong></div>
                <div>{teams.length} teams · {teamMembers} FROs · {teamReceipts} receipts{Number(teamUnassigned.amount) > 0 ? ` · outside any team ${fmtMoney(teamUnassigned.amount)}` : ''}</div>
                {teamMonthTarget > 0 && (
                  <div>Targets (month): {fmtMoney(teamMonthTarget)} · Collected (month): {fmtMoney(teamMonthCollected)} · Remaining: {fmtMoney(Math.max(0, teamMonthTarget - teamMonthCollected))} · {Math.round((teamMonthCollected / teamMonthTarget) * 100)}%</div>
                )}
                {teamLeader?.top_fro && Number(teamLeader.amount) > 0 && (
                  <div>Top collector: <strong>{teamLeader.top_fro.name} {fmtMoney(teamLeader.top_fro.amount)}</strong></div>
                )}
              </>
            )}
          </div>
        </article>
      </section>

      {/* Row 2: Monthly collection target */}
      <section className="nga-dash-card">
        <div className="nga-dash-card-head" style={{ alignItems: 'center' }}>
          <div className="nga-dash-title-row">
            <Target size={18} color="#1d4ed8" />
            <h2 className="nga-dash-card-title">Monthly Collection Target</h2>
            <span className="nga-dash-sub">Current Month</span>
          </div>
          <div className="nga-dash-target-stats">
            <span>Target: <strong>{dashLoading ? <Sk w={84} h={12} /> : fmtMoney(monthlyTarget)}</strong></span>
            <span>Collected: <strong className="nga-dash-text-green">{dashLoading ? <Sk w={84} h={12} /> : fmtMoney1(monthCollection)}</strong></span>
            <span>Remaining: <strong className="nga-dash-text-red">{dashLoading ? <Sk w={84} h={12} /> : fmtMoney1(remainingMonthly)}</strong></span>
          </div>
        </div>
        <div className={`nga-dash-progress${dashLoading ? ' is-loading' : ''}`}>
          <span style={{ width: dashLoading ? '38%' : `${monthlyPct}%` }} />
        </div>
        <div className="nga-dash-target-foot">
          {dashLoading ? (
            <><Sk w={86} h={11} /><Sk w={86} h={11} /></>
          ) : (
            <>
              <span>{monthlyPct}% achieved</span>
              <span>{Math.max(0, 100 - monthlyPct)}% remaining</span>
            </>
          )}
        </div>
        {dashLoading ? (
          <div className="nga-dash-team-targets">
            {[92, 86, 84, 82, 80].map((w, i) => <Sk key={i} w={w} h={12} />)}
          </div>
        ) : teamTargetEntries.length > 0 && (
          <div className="nga-dash-team-targets">
            {teamTargetEntries.map(([name, val]) => (
              <span key={name}><strong>{name}:</strong> {fmtMoney(val)}</span>
            ))}
          </div>
        )}
      </section>

      {/* Row 3: Workforce + Queues */}
      <section className="nga-dash-row-2-eq">
        <article className="nga-dash-card">
          <div className="nga-dash-card-head" style={{ alignItems: 'center' }}>
            <div className="nga-dash-title-row">
              <Users size={18} color="#1d4ed8" />
              <h2 className="nga-dash-card-title">Workforce &amp; Attendance</h2>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span className="nga-dash-badge is-outline">Today · {activeRange.to || toIstDate()}</span>
              {dashLoading
                ? <Sk w={54} h={14} />
                : <span className="nga-dash-card-title">{activeFroCount} total</span>}
            </div>
          </div>
          <div className="nga-dash-att-row">
            {dashLoading
              ? <Sk w={80} h={80} r={999} />
              : <SvgDonut present={workersPresent} late={workersLate} absent={workersAbsent} />}
            <div className="nga-dash-att-copy">
              {dashLoading
                ? <><Sk w={68} h={26} /><Sk w={190} h={11} /></>
                : (
                  <>
                    <span className="nga-dash-att-pct">{attendancePct}%</span>
                    <span className="nga-dash-sub">Active attendance rate across {activeFroCount} FROs</span>
                  </>
                )}
            </div>
          </div>
          <div className="nga-dash-att-boxes">
            <div className="nga-dash-att-box is-present">
              <div className="nga-dash-att-num">{dashLoading ? <Sk w={30} h={20} /> : workersPresent}</div>
              <div className="nga-dash-att-lbl">Present</div>
            </div>
            <div className="nga-dash-att-box is-late">
              <div className="nga-dash-att-num">{dashLoading ? <Sk w={30} h={20} /> : workersLate}</div>
              <div className="nga-dash-att-lbl">Late</div>
            </div>
            <div className="nga-dash-att-box is-absent">
              <div className="nga-dash-att-num">{dashLoading ? <Sk w={30} h={20} /> : workersAbsent}</div>
              <div className="nga-dash-att-lbl">Absent</div>
            </div>
          </div>
        </article>

        <article className="nga-dash-card">
          <div className="nga-dash-queues">
            <div className="nga-dash-queues-col">
              <div className="nga-dash-mini-label">NGO Station Queues</div>
              {dashLoading ? (
                ['bsct', 'aflf', 'mann'].map((k) => (
                  <div key={k} className={`nga-dash-queue-row is-${k}`}>
                    <div className="nga-dash-queue-left">
                      <Sk w={28} h={28} r={6} />
                      <Sk w={46} h={13} />
                    </div>
                    <div className="nga-dash-queue-right">
                      <Sk w={44} h={11} />
                      <Sk w={26} h={18} r={999} />
                    </div>
                  </div>
                ))
              ) : queueRows.map((q) => (
                <div key={q.key} className={`nga-dash-queue-row is-${q.key}`}>
                  <div className="nga-dash-queue-left">
                    <span className="nga-dash-queue-mark">{NGO_META[q.key].mark}</span>
                    <span className="nga-dash-queue-name">{q.label}</span>
                  </div>
                  <div className="nga-dash-queue-right">
                    <span className="nga-dash-queue-count">{q.active}/{q.total}</span>
                    <span className="nga-dash-queue-unused">{q.unused}</span>
                  </div>
                </div>
              ))}
            </div>

            <div className="nga-dash-queues-col">
              <div className="nga-dash-mini-label">Lead Channels</div>
              {dashLoading ? (
                ['a', 'b', 'c', 'd'].map((k) => (
                  <div key={k} className="nga-dash-channel-row">
                    <Sk w={132} h={12} />
                    <Sk w={48} h={18} r={999} />
                  </div>
                ))
              ) : leadChannels.map((ch) => (
                <div key={ch.name} className={`nga-dash-channel-row${ch.active ? '' : ' is-off'}`}>
                  <span className="nga-dash-channel-name">{ch.name}</span>
                  <span className="nga-dash-channel-pill">{ch.active ? 'Active' : 'No FRO'}</span>
                </div>
              ))}
            </div>
          </div>
        </article>
      </section>

      {/* Row 4: Telecaller Performance */}
      <section className="nga-dash-card nga-dash-card-tight">
        <div className="nga-dash-tc-head">
          <div className="nga-dash-card-head" style={{ alignItems: 'center' }}>
            <div className="nga-dash-title-row">
              <h2 className="nga-dash-card-title">Telecaller Performance</h2>
              <span className="nga-dash-badge" style={{ minWidth: 46, display: 'inline-flex', justifyContent: 'center' }}>
                {tlLoading ? <Sk w={30} h={11} /> : `${perfRows.length} FROs`}
              </span>
              <span className="nga-dash-sub">Live performance overview</span>
            </div>
            <button type="button" className="nga-dash-btn nga-dash-btn-sm" onClick={exportReport} title="Export Telecaller Performance report (XLSX)">
              <Download size={15} />
              <span>Export Full Report (XLSX)</span>
            </button>
          </div>

          <div className="nga-dash-card-head" style={{ alignItems: 'center' }}>
            <div className="nga-dash-pills" role="tablist" aria-label="Telecaller status filter">
              {[
                ['all', `All ${bucketCounts.all}`],
                ['online', `● Online ${bucketCounts.online}`],
                ['idle', `● Idle ${bucketCounts.idle}`],
                ['meeting', `● Meeting ${bucketCounts.meeting}`],
                ['offline', `● Offline ${bucketCounts.offline}`],
              ].map(([key, label]) => (
                <button key={key} type="button" role="tab" aria-selected={perfStatusFilter === key}
                  className={`nga-dash-pill is-${key}${perfStatusFilter === key ? ' is-active' : ''}`}
                  onClick={() => setPerfStatusFilter(key)}>
                  {label}
                </button>
              ))}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
              <input type="search" className="nga-dash-input nga-dash-input-sm" style={{ width: 176 }}
                placeholder="Search FRO name..." aria-label="Search telecaller"
                value={perfSearch} onChange={(e) => setPerfSearch(e.target.value)} />
              <select className="nga-dash-select nga-dash-select-sm" aria-label="Telecaller period"
                value={['today', 'yesterday', 'weekly', 'monthly', 'custom'].includes(telePeriod) ? telePeriod : 'today'}
                onChange={(e) => { setTelePeriod(e.target.value); setDashPeriod(e.target.value); }}>
                <option value="today">Today</option>
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
                {!['today', 'weekly', 'monthly'].includes(telePeriod) && <option value={telePeriod}>{PERIOD_LABELS[telePeriod] || telePeriod}</option>}
              </select>
              {[
                ['red', 'Red'],
                ['orange', 'Orange'],
                ['green', 'Green'],
              ].map(([level, label]) => {
                const count = basePerfRows.filter((p) => warnToneFor(p.today_idle_seconds)?.level === level).length;
                return (
                  <button key={level} type="button" className={`nga-dash-legend is-${level}`}
                    disabled={count === 0 || !!bulkWarnLoading}
                    title={`Send the ${level} idle warning to all ${count} FRO${count === 1 ? '' : 's'} in the ${level} band`}
                    onClick={() => bulkWarnByLevel(level)}>
                    {bulkWarnLoading === level ? 'Sending...' : `${label} (${count})`}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="nga-dash-table-scroll">
          <table className="nga-dash-table is-wide">
            <thead>
              <tr>
                <th rowSpan={2} className="is-sub">FRO Name</th>
                <th colSpan={1} className="is-group is-group-perf">Performance</th>
                <th colSpan={5} className="is-group is-group-collection">Collection</th>
                <th colSpan={2} className="is-group is-group-idle">Idle</th>
                <th colSpan={3} className="is-group is-group-call">Call Activity</th>
                <th colSpan={2} className="is-group is-group-followup">Follow-up</th>
                <th colSpan={2} className="is-group is-group-callback">Callbacks</th>
                <th colSpan={2} className="is-group is-group-field">Field</th>
                <th colSpan={2} className="is-group is-group-other">Other</th>
                <th colSpan={1} className="is-group is-group-logout">Logout</th>
              </tr>
              <tr>
                <th className="is-sub is-sub-center has-left-border">Score</th>
                <th className="is-sub is-sub-right has-left-border">Monthly</th>
                <th className="is-sub is-sub-right">Collected</th>
                <th className="is-sub is-sub-right">Remaining</th>
                <th className="is-sub is-sub-right">P Tgt</th>
                <th className="is-sub is-sub-right">Today</th>
                <th className="is-sub is-sub-right has-left-border">Idle</th>
                <th className="is-sub is-sub-right">M Idle</th>
                <th className="is-sub is-sub-center has-left-border" title="Non-Connected Calls">NC</th>
                <th className="is-sub is-sub-center" title="Connected Calls">CONN</th>
                <th className="is-sub is-sub-center" title="Leads Done">LD</th>
                <th className="is-sub is-sub-center has-left-border" title="Follow-Up">FU</th>
                <th className="is-sub is-sub-center" title="Follow-Up Overdue">O/D</th>
                <th className="is-sub is-sub-center has-left-border" title="Callback">CB</th>
                <th className="is-sub is-sub-center" title="Callback Overdue">O/D</th>
                <th className="is-sub is-sub-center has-left-border" title="Office / Program Visit">VISIT</th>
                <th className="is-sub is-sub-center" title="Promise Pay / WhatsApp / Email">P</th>
                <th className="is-sub is-sub-center has-left-border" title="Not Interested / Disconnect / No Pickup">NI</th>
                <th className="is-sub is-sub-center" title="Do Not Disturb">DND</th>
                <th className="is-sub is-sub-center has-left-border" title="Logouts Today">LOGOUT</th>
              </tr>
            </thead>
            <tbody>
              {tlLoading && perfRows.length === 0 ? (
                Array.from({ length: 7 }).map((_, r) => (
                  <tr key={`tc-skel-${r}`} aria-hidden="true">
                    {Array.from({ length: 21 }).map((__, c) => (
                      <td key={c} className={c === 1 ? 'is-center' : c > 1 ? 'is-right' : ''}>
                        <Sk w={c === 0 ? 112 : c === 1 ? 26 : 36} h={c === 0 ? 14 : 11} />
                      </td>
                    ))}
                  </tr>
                ))
              ) : perfRows.length === 0 ? (
                <tr><td colSpan={21} className="nga-dash-empty">No telecallers match this filter.</td></tr>
              ) : perfRows.map((p) => {
                const st = statusOf(p);
                const score = p.performance_score?.score ?? null;
                const band = perfBandOf(score);
                const warn = warnToneFor(p.today_idle_seconds);
                const statuses = statusesOf(p);
                return (
                  <tr key={p.fro_id}>
                    <td>
                      <div className="nga-dash-fro-cell">
                        <span className={`nga-dash-dot is-${st}`} />
                        <span className="nga-dash-fro-name">{p.fro_name || 'Unknown'}</span>
                        {st === 'idle' && <span className="nga-dash-mini-pill is-neutral">Idle</span>}
                        {warn && <span className={`nga-dash-mini-pill is-${warn.level === 'green' ? 'neutral' : 'danger'}`}>Warn</span>}
                      </div>
                    </td>
                    <td className="is-center has-left-border">
                      <span className="nga-dash-score" style={{ color: band.color }} title={`Performance score: ${score ?? 'Not scored'}`}>
                        <strong>{score ?? '—'}</strong>
                        <small>{band.label}</small>
                      </span>
                    </td>
                    <td className="is-right has-left-border">{fmtMoney(p.monthly_target)}</td>
                    <td className="is-right nga-dash-num-green">{fmtMoney(p.collected_amount)}</td>
                    <td className="is-right nga-dash-num-amber">{fmtMoney(p.remaining_target)}</td>
                    <td className="is-right" style={{ color: 'var(--ufs-soft)' }}>{fmtMoney(p.period_target)}</td>
                    <td className="is-right nga-dash-num-green">{fmtMoney(p.period_today)}</td>
                    <td className="is-right has-left-border nga-dash-num-red">{formatDuration(p.today_idle_seconds)}</td>
                    <td className="is-right nga-dash-num-amber">{formatDuration(p.month_idle_seconds)}</td>
                    <td className="is-center has-left-border"><span className="nga-dash-metric-pill is-danger">{ncOf(p)}</span></td>
                    <td className="is-center"><span className="nga-dash-metric-pill is-success">{Number(p.connected_range) || 0}</span></td>
                    <td className="is-center"><span className="nga-dash-metric-pill is-amber">{statuses.lead_done || 0}</span></td>
                    <td className="is-center has-left-border"><span className="nga-dash-metric-pill is-success">{statuses.scheduled || 0}</span></td>
                    <td className="is-center"><span className="nga-dash-metric-pill is-amber">{Number(p.overdue_followups) || 0}</span></td>
                    <td className="is-center has-left-border"><span className="nga-dash-metric-num">{statuses.callback || 0}</span></td>
                    <td className="is-center"><span className="nga-dash-metric-pill is-danger">{Number(p.overdue_calls) || 0}</span></td>
                    <td className="is-center has-left-border"><span className="nga-dash-metric-num">{statuses.office_program_visit || 0}</span></td>
                    <td className="is-center"><span className="nga-dash-metric-num">{statuses.promise_pay_wa_email || 0}</span></td>
                    <td className="is-center has-left-border"><span className="nga-dash-metric-num">{statuses.not_interested_np || 0}</span></td>
                    <td className="is-center"><span className="nga-dash-metric-num">{statuses.dnd || 0}</span></td>
                    <td className="is-center has-left-border"><span className="nga-dash-metric-pill is-purple">{Number(p.logout_today) || 0}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Row 5: High / Low Performance */}
      <section className="nga-dash-row-2-eq">
        <article className="nga-dash-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="nga-dash-card-head" style={{ alignItems: 'center' }}>
            <div className="nga-dash-title-row">
              <Trophy size={18} color="#047857" />
              <h2 className="nga-dash-card-title">High Performance</h2>
              <span className="nga-dash-perf-badge is-green">
                {(tlLoading || perfLoading) ? <Sk w={92} h={12} /> : `${topPerformers.length} FROs · ≥100%`}
              </span>
            </div>
            <input type="search" className="nga-dash-input nga-dash-input-sm nga-dash-search-sm"
              placeholder="Search FRO name..." aria-label="Search high performance FRO"
              value={highSearch} onChange={(e) => setHighSearch(e.target.value)} />
          </div>
          {(tlLoading || perfLoading) ? (
            <div className="nga-dash-perf-list" aria-hidden="true">
              {[0, 1, 2].map((i) => (
                <div key={i} className="nga-dash-perf-item">
                  <div className="nga-dash-perf-left">
                    <Sk w={28} h={28} r={999} />
                    <div className="nga-dash-perf-body" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <Sk w={i === 1 ? 104 : 128} h={13} />
                      <Sk w={i === 1 ? 138 : 164} h={10} />
                    </div>
                  </div>
                  <div className="nga-dash-perf-right">
                    <Sk w={54} h={14} />
                    <Sk w={54} h={20} r={999} />
                  </div>
                </div>
              ))}
            </div>
          ) : highRows.length === 0 ? (
            <div className="nga-dash-empty">No high performers for this period.</div>
          ) : (
            <div className="nga-dash-perf-list">
              {highRows.map((p, i) => (
                <div key={p.fro_id} className="nga-dash-perf-item">
                  <div className="nga-dash-perf-left">
                    <span className="nga-dash-rank-badge is-green">{p.rank ?? (i + 1)}</span>
                    <div className="nga-dash-perf-body">
                      <div className="nga-dash-perf-title">{p.fro_name}</div>
                      <div className="nga-dash-perf-desc">
                        {p.worked_days}/{p.working_days} worked · Today {fmtMoney(p.period_collection ?? p.today_collection ?? 0)}
                      </div>
                    </div>
                  </div>
                  <div className="nga-dash-perf-right">
                    <span className="nga-dash-perf-amount">{fmtMoney(p.collection_amount || 0)}</span>
                    <span className="nga-dash-perf-perfpct is-green">{Number(p.performance_pct || 0).toFixed(1)}%</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </article>

        <article className="nga-dash-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="nga-dash-card-head" style={{ alignItems: 'center' }}>
            <div className="nga-dash-title-row">
              <TriangleAlert size={18} color="#dc2626" />
              <h2 className="nga-dash-card-title">Low Performance</h2>
              <span className="nga-dash-perf-badge is-red">
                {(tlLoading || perfLoading) ? <Sk w={108} h={12} /> : `${lowAll.length} FROs · ${lowCounts.present} Present`}
              </span>
            </div>
            <input type="search" className="nga-dash-input nga-dash-input-sm nga-dash-search-sm"
              placeholder="Search FRO name..." aria-label="Search low performance FRO"
              value={lowSearch} onChange={(e) => setLowSearch(e.target.value)} />
          </div>
          {(tlLoading || perfLoading) ? (
            <div className="nga-dash-perf-list" aria-hidden="true">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="nga-dash-perf-item">
                  <div className="nga-dash-perf-left">
                    <Sk w={28} h={28} r={999} />
                    <div className="nga-dash-perf-body" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <Sk w={i % 2 ? 112 : 138} h={13} />
                      <Sk w={i % 2 ? 148 : 172} h={10} />
                    </div>
                  </div>
                  <div className="nga-dash-perf-right">
                    <Sk w={54} h={14} />
                    <Sk w={54} h={20} r={999} />
                  </div>
                </div>
              ))}
            </div>
          ) : lowRows.length === 0 ? (
            <div className="nga-dash-empty">No FROs in this list.</div>
          ) : (
            <div className="nga-dash-perf-list">
              {lowRows.slice(0, lowSearch.trim() ? 7 : 4).map((p) => {
                const noTarget = !(Number(p.monthly_target) > 0);
                const absent = p.punched_in !== true;
                return (
                  <div key={p.fro_id} className="nga-dash-perf-item">
                    <div className="nga-dash-perf-left">
                      {p.rank != null
                        ? <span className="nga-dash-rank-badge is-red">{p.rank}</span>
                        : <span className="nga-dash-rank-badge is-muted" title="Not ranked — no monthly target set">—</span>}
                      <div className="nga-dash-perf-body">
                        <div className="nga-dash-perf-title">
                          {p.fro_name}
                          {absent && <span className="nga-dash-flag is-absent" style={{ marginLeft: 6 }}>Absent</span>}
                          {noTarget && <span className="nga-dash-flag is-notarget" style={{ marginLeft: 6 }}>No target</span>}
                        </div>
                        <div className="nga-dash-perf-desc">
                          {p.worked_days}/{p.working_days} worked · Target {noTarget ? '—' : fmtMoney(p.monthly_target)}
                        </div>
                      </div>
                    </div>
                    <div className="nga-dash-perf-right">
                      <span className="nga-dash-perf-amount">{fmtMoney(p.collection_amount || 0)}</span>
                      {noTarget
                        ? <span className="nga-dash-perf-perfpct is-muted">No target</span>
                        : <span className="nga-dash-perf-perfpct is-red">{Number(p.performance_pct || 0).toFixed(1)}%</span>}
                    </div>
                  </div>
                );
              })}
              {lowRows.length > (lowSearch.trim() ? 7 : 4) && (
                <div className="nga-dash-perf-note">
                  Showing {lowSearch.trim() ? 7 : 4} of {lowRows.length} — search a name to find others.
                </div>
              )}
            </div>
          )}
        </article>
      </section>

      {/* Row 6: Hourly performance + FRO status */}
      <section className="nga-dash-row-2-eq">
        <article className="nga-dash-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="nga-dash-card-head" style={{ alignItems: 'center' }}>
            <div className="nga-dash-title-row">
              <Phone size={18} color="#1d4ed8" />
              <h2 className="nga-dash-card-title">Hourly Performance</h2>
              <span className="nga-dash-badge">Target: {connTarget}</span>
            </div>
            <input type="search" className="nga-dash-input nga-dash-input-sm nga-dash-search-sm"
              placeholder="Search FRO name..." aria-label="Search hourly FRO"
              value={hourlySearch} onChange={(e) => setHourlySearch(e.target.value)} />
          </div>
          {hourlyLoading ? (
            <div className="nga-dash-perf-list is-scroll" aria-hidden="true">
              {[0, 1, 2, 3, 4, 5].map((i) => (
                <div key={i} className="nga-dash-perf-item">
                  <div className="nga-dash-perf-left">
                    <Sk w={28} h={28} r={999} />
                    <div className="nga-dash-perf-body" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <Sk w={i % 2 ? 124 : 148} h={13} />
                      <Sk w={i % 2 ? 132 : 160} h={10} />
                    </div>
                  </div>
                  <div className="nga-dash-perf-right">
                    <Sk w={52} h={20} r={999} />
                  </div>
                </div>
              ))}
            </div>
          ) : hourlyDisplay.length === 0 ? (
            <div className="nga-dash-empty">
              {(() => {
                const { elapsedIdx, isToday, groups } = hourlyGroups;
                return groups.length === 0
                  ? (isToday && elapsedIdx < 0 ? "Working window hasn't started yet — alerts begin from 09:00 IST" : 'No calls recorded on this date')
                  : 'All FROs are at or above the target pace.';
              })()}
            </div>
          ) : (
            <div className="nga-dash-perf-list is-scroll">
              {hourlyDisplay.map((g) => {
                const perf = g.perf;
                const tone = perf >= 70 ? 'green' : perf >= 35 ? 'amber' : 'red';
                return (
                  <div key={g.id} className="nga-dash-perf-item">
                    <div className="nga-dash-perf-left">
                      <span className={`nga-dash-rank-badge ${g.connected > 0 ? 'is-blue' : 'is-muted'}`} title={`Connected calls: ${g.connected}`}>
                        {g.connected}
                      </span>
                      <div className="nga-dash-perf-body">
                        <div className="nga-dash-perf-title">{g.name}</div>
                        <div className="nga-dash-perf-desc">
                          Tgt pace {g.targetPace} · Tgt left {g.left > 0 ? g.left : 'Done'}
                        </div>
                      </div>
                    </div>
                    <div className="nga-dash-perf-right">
                      <span className={`nga-dash-perf-perfpct is-${tone}`}>{perf == null ? '—' : `${perf}%`}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </article>

        <article className="nga-dash-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="nga-dash-card-head" style={{ alignItems: 'center' }}>
            <div className="nga-dash-title-row">
              <span style={{ width: 10, height: 10, borderRadius: '50%', background: '#059669' }} />
              <h2 className="nga-dash-card-title">FRO Status</h2>
              <span className="nga-dash-badge" style={{ minWidth: 64, display: 'inline-flex', justifyContent: 'center' }}>
                {tlLoading ? <Sk w={34} h={11} /> : `${presentFros.length} present`}
              </span>
            </div>
            <input type="search" className="nga-dash-input nga-dash-input-sm nga-dash-search-sm"
              placeholder="Search FRO name..." aria-label="Search FRO status"
              value={froStatusSearch} onChange={(e) => setFroStatusSearch(e.target.value)} />
          </div>
          {tlLoading ? (
            <div className="nga-dash-perf-list is-scroll" aria-hidden="true">
              {[0, 1, 2, 3, 4, 5].map((i) => (
                <div key={i} className="nga-dash-perf-item">
                  <div className="nga-dash-perf-left">
                    <Sk w={28} h={28} r={999} />
                    <div className="nga-dash-perf-body" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <Sk w={i % 2 ? 112 : 146} h={13} />
                      <Sk w={i % 2 ? 64 : 86} h={10} />
                    </div>
                  </div>
                  <div className="nga-dash-perf-right">
                    <Sk w={58} h={28} r={8} />
                  </div>
                </div>
              ))}
            </div>
          ) : presentFros.length === 0 ? (
            <div className="nga-dash-empty">No FROs present right now.</div>
          ) : (
            <div className="nga-dash-perf-list is-scroll">
              {presentFros.map((p) => {
                const st = statusOf(p);
                const label = p.is_paused ? 'Paused' : st === 'online' ? 'Online' : st === 'idle' ? 'Idle' : st === 'meeting' ? 'Meeting' : 'Online';
                const sub = p.is_paused
                  ? `Paused${p.paused_by ? ` by ${p.paused_by}` : ''}`
                  : st === 'idle'
                    ? `Idle ${p.idleMinutes > 0 ? `${p.idleMinutes}m` : 'now'}`
                    : p.work_as_operator_name ? `Work as ${p.work_as_operator_name}` : '';
                const toneKey = p.is_paused ? 'paused' : st;
                return (
                  <div key={p.fro_id} className="nga-dash-perf-item">
                    <div className="nga-dash-perf-left">
                      <span className={`nga-dash-rank-badge is-status-${toneKey}`}>{initialsOf(p.fro_name)}</span>
                      <div className="nga-dash-perf-body">
                        <div className="nga-dash-perf-title">
                          {p.fro_name}
                          <span className={`nga-dash-status-pill is-${toneKey}`} style={{ marginLeft: 6 }}>{label}</span>
                        </div>
                        {sub && <div className="nga-dash-perf-desc">{sub}</div>}
                      </div>
                    </div>
                    <div className="nga-dash-perf-right">
                      <button type="button" className={`nga-dash-pause-btn${p.is_paused ? ' is-resume' : ''}`}
                        disabled={pausingFroId === p.fro_id}
                        title={p.is_paused ? `Resume ${p.fro_name}` : `Pause ${p.fro_name}`}
                        onClick={() => handleTogglePause(p)}>
                        {pausingFroId === p.fro_id ? '...' : p.is_paused ? 'Resume' : 'Pause'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </article>
      </section>

      {/* Row 7: Station-wise collection */}
      <section className="nga-dash-card" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div className="nga-dash-card-head" style={{ alignItems: 'center' }}>
          <div className="nga-dash-title-row">
            <span style={{ width: 10, height: 10, borderRadius: '50%', background: 'var(--ufs-primary)' }} />
            <h2 className="nga-dash-card-title">Station-wise Collection</h2>
            <span className="nga-dash-badge">{fmtCompact(stationSectionsTotal)}</span>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
            <div className="nga-dash-seg" role="group" aria-label="Station collection period">
              {[['monthly', 'Monthly'], ['yearly', 'Yearly'], ['lifetime', 'Lifetime']].map(([key, label]) => (
                <button key={key} type="button" className={`nga-dash-seg-btn${stationPeriodMode === key ? ' is-active' : ''}`}
                  onClick={() => setStationPeriodMode(key)}>{label}</button>
              ))}
            </div>
            <div className="nga-dash-seg" role="group" aria-label="Station collection mode">
              {[['total', 'Total'], ['avg', 'Avg']].map(([key, label]) => (
                <button key={key} type="button" className={`nga-dash-seg-btn${stationMode === key ? ' is-active' : ''}`}
                  onClick={() => setStationMode(key)}>{label}</button>
              ))}
            </div>
            {stationPeriodMode === 'monthly' && (
              <label className="nga-dash-datepill" title="Pick month">
                <span>{monthLabelOf(stationMonth)}</span>
                <input type="month" value={stationMonth} aria-label="Station collection month"
                  onChange={(e) => { stationAutoApplied.current = true; if (e.target.value) setStationMonth(e.target.value); }} />
              </label>
            )}
            {stationPeriodMode === 'yearly' && (
              <label className="nga-dash-datepill" title="Pick year">
                <span>{stationYear}</span>
                <select value={stationYear} aria-label="Station collection year"
                  onChange={(e) => setStationYear(e.target.value)}>
                  {Array.from({ length: 8 }, (_, i) => String(Number(currentIstYear()) - 5 + i)).map((y) => (
                    <option key={y} value={y}>{y}</option>
                  ))}
                </select>
              </label>
            )}
            {stationPeriodMode === 'lifetime' && <span className="nga-dash-datepill" style={{ cursor: 'default' }}>All time</span>}
          </div>
        </div>

        <div className="nga-dash-station-grid">
          {stationLoading && !stationFigures ? (
            [0, 1].map((col) => (
              <div key={col} className="nga-dash-station-block" aria-hidden="true">
                <div className="nga-dash-station-head">
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <Sk w={col === 0 ? 96 : 100} h={14} />
                    <Sk w={col === 0 ? 108 : 86} h={10} />
                  </div>
                  <Sk w={54} h={18} r={999} />
                </div>
                <div className="nga-dash-station-cols">
                  <div className="is-bsct">BSCT</div>
                  <div className="is-aflf">AFLF</div>
                  <div className="is-mann">MANN</div>
                  <div className="is-total">TOTAL</div>
                </div>
                <div className="nga-dash-station-sums">
                  {[64, 64, 64, 52].map((w, i) => <Sk key={i} w={w} h={11} />)}
                </div>
                <div className="nga-dash-station-rows">
                  {Array.from({ length: 7 }).map((_, r) => (
                    <div key={r} className="nga-dash-station-row">
                      {[0, 1, 2].map((c) => (
                        <div key={c} className={`nga-dash-station-cell cell-${c === 0 ? 'bsct' : c === 1 ? 'aflf' : 'mann'}`}>
                          <Sk w={44} h={11} />
                          <Sk w={34} h={11} />
                        </div>
                      ))}
                      <div className="nga-dash-station-cell cell-total">
                        <Sk w={42} h={11} />
                      </div>
                    </div>
                  ))}
                </div>
                <div className="nga-dash-station-foot">
                  {[54, 54, 54, 46].map((w, i) => <Sk key={i} w={w} h={10} />)}
                </div>
              </div>
            ))
          ) : !hasStationData ? (
            <div className="nga-dash-empty">No station receipts found for this period.</div>
          ) : stationSections.map((sec) => (
            <div key={sec.key} className="nga-dash-station-block">
              <div className="nga-dash-station-head">
                <div>
                  <div className="nga-dash-station-title">{sec.title}</div>
                  <div className="nga-dash-station-sub">{sec.sub}</div>
                </div>
                <span className="nga-dash-station-total">{fmtCompact(sec.sums.total)}</span>
              </div>
              <div className="nga-dash-station-cols">
                <div className="is-bsct">BSCT</div>
                <div className="is-aflf">AFLF</div>
                <div className="is-mann">MANN</div>
                <div className="is-total">TOTAL</div>
              </div>
              <div className="nga-dash-station-sums">
                <span className="is-bsct" title={`${fmtMoney(sec.sums.bsct)} (${sec.sums.bsctCount})`}>{fmtCompact(sec.sums.bsct)} ({sec.sums.bsctCount})</span>
                <span className="is-aflf" title={`${fmtMoney(sec.sums.aflf)} (${sec.sums.aflfCount})`}>{fmtCompact(sec.sums.aflf)} ({sec.sums.aflfCount})</span>
                <span className="is-mann" title={`${fmtMoney(sec.sums.mann)} (${sec.sums.mannCount})`}>{fmtCompact(sec.sums.mann)} ({sec.sums.mannCount})</span>
                <span className="is-total">ALL ({sec.sums.totalCount})</span>
              </div>
              {sec.rows.length === 0 ? (
                <div className="nga-dash-empty">No stations in this cohort.</div>
              ) : (
                <div className="nga-dash-station-rows">
                  {sec.rows.map((row, idx) => (
                    <div key={idx} className="nga-dash-station-row">
                      <div className="nga-dash-station-cell cell-bsct">
                        <span className="nga-dash-station-code">{row.bsct.code}</span>
                        <span className="nga-dash-station-amt">{fmtCompact(row.bsct.amount)}</span>
                      </div>
                      <div className="nga-dash-station-cell cell-aflf">
                        <span className="nga-dash-station-code">{row.aflf.code}</span>
                        <span className="nga-dash-station-amt">{fmtCompact(row.aflf.amount)}</span>
                      </div>
                      <div className="nga-dash-station-cell cell-mann">
                        <span className="nga-dash-station-code">{row.mann.code}</span>
                        <span className="nga-dash-station-amt">{fmtCompact(row.mann.amount)}</span>
                      </div>
                      <div className="nga-dash-station-cell cell-total">
                        <span className="nga-dash-station-amt">{fmtCompact(row.total)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
              <div className="nga-dash-station-foot">
                <span className="is-bsct" title={`BSCT total: ${fmtMoney(sec.sums.bsct)} (${sec.sums.bsctCount} receipts)`}>
                  {fmtCompact(sec.sums.bsct)} <em>({sec.sums.bsctCount})</em>
                </span>
                <span className="is-aflf" title={`AFLF total: ${fmtMoney(sec.sums.aflf)} (${sec.sums.aflfCount} receipts)`}>
                  {fmtCompact(sec.sums.aflf)} <em>({sec.sums.aflfCount})</em>
                </span>
                <span className="is-mann" title={`MANN total: ${fmtMoney(sec.sums.mann)} (${sec.sums.mannCount} receipts)`}>
                  {fmtCompact(sec.sums.mann)} <em>({sec.sums.mannCount})</em>
                </span>
                <span className="is-total" title={`All stations total: ${fmtMoney(sec.sums.total)} (${sec.sums.totalCount} receipts)`}>
                  {fmtCompact(sec.sums.total)} <em>({sec.sums.totalCount})</em>
                </span>
              </div>
            </div>
          ))}
        </div>

      </section>
    </div>
  );
}
