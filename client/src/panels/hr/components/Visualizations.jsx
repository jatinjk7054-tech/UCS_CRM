import { useEffect, useState, useRef, useMemo, useCallback } from 'react';
import { fetchWorkers, fetchLeaves, fetchHolidays, fetchNgoSummaryList } from '../store';
import api from '../api/auth';
import { uploadImage } from '../../../components/NoticePopup';
import { API_BASE } from '../../../lib/apiBase';
import { deptLabel } from '../../../lib/labels';
import HrRecruiterSection from './HrRecruiterSection';
import './hrOverview.css';

const MONTHS_SHORT = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const MONTHS_FULL = ['January','February','March','April','May','June','July','August','September','October','November','December'];
const DAY_SHORT = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
const pad2 = (n) => String(n).padStart(2, '0');
const fmtInt = (n) => Number(n || 0).toLocaleString('en-IN');
const fmtLakh = (v) => `₹${(Number(v || 0) / 100000).toFixed(1)}L`;
const initialsOf = (name) => String(name || '').trim().split(/\s+/).filter(Boolean).slice(0, 2).map(x => x[0]).join('').toUpperCase();

function Sk({ w = '100%', h = 12, r = 6, style }) {
  return <span className="hro-sk" style={{ width: w, height: h, borderRadius: r, ...style }} />;
}

const NOTICE_ROLES = [
  { key: 'all', label: 'All' },
  { key: 'fro', label: 'FRO' },
  { key: 'recruiter', label: 'Recruiters' },
  { key: 'hr', label: 'HR' },
  { key: 'accounts', label: 'Accounts' },
  { key: 'admin', label: 'Admin' },
  { key: 'event_head', label: 'Event Head' },
  { key: 'ngo', label: 'Ngo Admin' },
];

const ngoBarColor = (name) => {
  const n = String(name || '').toLowerCase();
  if (n.includes('bsct') || n.includes('sevak')) return '#1d4ed8';
  if (n.includes('aflf') || n.includes('ashray')) return '#0284c7';
  if (n.includes('other')) return '#b45309';
  if (n.includes('mann') || n.startsWith('man')) return '#64748b';
  return '#7c3aed';
};
const ngoTextColor = (name) => {
  const n = String(name || '').toLowerCase();
  if (n.includes('bsct') || n.includes('sevak')) return '#1d4ed8';
  if (n.includes('aflf') || n.includes('ashray')) return '#075985';
  if (n.includes('other')) return '#78350f';
  return '#475569';
};

export default function Visualizations() {
  const [workers, setWorkers] = useState([]);
  const [attendance, setAttendance] = useState([]);
  const [leaves, setLeaves] = useState([]);
  const [holidays, setHolidays] = useState([]);
  const [salSum, setSalSum] = useState([]);
  const [ngoSummary, setNgoSummary] = useState([]);
  const [notices, setNotices] = useState([]);
  const [noticeForm, setNoticeForm] = useState({ title: '', content: '', target_roles: ['all'], popup: true, media_url: '', media_type: '', media_name: '' });
  const [noticeSaving, setNoticeSaving] = useState(false);
  const [noticeUploading, setNoticeUploading] = useState(false);
  const [noticeErr, setNoticeErr] = useState('');
  const [noticeRefresh, setNoticeRefresh] = useState(0);
  const [noticeSuccess, setNoticeSuccess] = useState(false);
  const noticeFileRef = useRef(null);
  const noticeTitleRef = useRef(null);
  const [loading, setLoading] = useState(true);
  const [jump, setJump] = useState('workforce');

  const publishNotice = useCallback(async () => {
    if (!noticeForm.title.trim()) { setNoticeErr('Please enter a title for the notice'); return; }
    if (!noticeForm.content.trim()) { setNoticeErr('Please enter content for the notice'); return; }
    setNoticeSaving(true); setNoticeErr(''); setNoticeSuccess(false);
    try {
      await api('/notices', {
        method: 'POST',
        body: JSON.stringify({
          ...noticeForm,
          media_url: noticeForm.media_url || null,
          media_type: noticeForm.media_type || null,
          media_name: noticeForm.media_name || null,
        }),
        _prefix: 'ucs',
      });
      setNoticeForm({ title: '', content: '', target_roles: ['all'], popup: true, media_url: '', media_type: '', media_name: '' });
      setNoticeRefresh(k => k + 1);
      setNoticeSuccess(true);
    } catch (e) { setNoticeErr(e.message); } finally { setNoticeSaving(false); }
  }, [noticeForm]);

  const noticeToggleRole = (role) => {
    setNoticeForm(prev => {
      if (role === 'all') return { ...prev, target_roles: ['all'] };
      let next = prev.target_roles.includes(role)
        ? prev.target_roles.filter(r => r !== role)
        : [...prev.target_roles.filter(r => r !== 'all'), role];
      if (next.length === 0) next = ['all'];
      return { ...prev, target_roles: next };
    });
  };

  const handleNoticeFile = async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (!String(file.type || '').startsWith('image/')) { setNoticeErr('Only image files are allowed'); return; }
    if (file.size > 50 * 1024 * 1024) { setNoticeErr('Image must be under 50 MB'); return; }
    setNoticeUploading(true); setNoticeErr('');
    try {
      const r = await uploadImage(file);
      if (!r || !r.url) throw new Error('Upload failed');
      setNoticeForm(prev => ({ ...prev, media_url: r.url, media_type: r.type || file.type, media_name: r.name || file.name }));
    } catch (e2) { setNoticeErr(e2.message || 'Upload failed'); } finally { setNoticeUploading(false); }
  };

  useEffect(() => {
    setLoading(true);
    const token = localStorage.getItem('ucs_token');
    const headers = token ? { Authorization: `Bearer ${token}` } : {};
    Promise.all([
      fetchWorkers().catch(() => []),
      api('/attendance/overview', { _prefix: 'ucs' }).catch(() => []),
      fetchLeaves().catch(() => []),
      fetchHolidays().catch(() => []),
      fetch(API_BASE + '/salary/workers-summary', { headers, cache: 'no-store' }).then(r => r.json()).catch(() => []),
      fetchNgoSummaryList().catch(() => []),
    ]).then(([w, a, l, h, s, ngos]) => {
      setWorkers((w || []).filter(x => !x.is_test));
      setAttendance(a || []);
      setLeaves(l || []);
      setHolidays(h || []);
      setSalSum((s || []).filter(x => !x.is_test));
      setNgoSummary(ngos || []);
    }).catch((err) => { console.error('API error:', err.message); }).finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    let alive = true;
    api('/notices?target_role=hr', { _prefix: 'ucs' })
      .then(d => { if (alive) setNotices(Array.isArray(d) ? d : d?.data || []) })
      .catch(() => { if (alive) setNotices([]) });
    return () => { alive = false };
  }, [noticeRefresh]);

  // IST "today" — attendance dates are stored as IST calendar dates.
  const now = new Date();
  const istNow = new Date(now.getTime() + 5.5 * 60 * 60 * 1000);
  const yr = istNow.getUTCFullYear();
  const mo = istNow.getUTCMonth();
  const dayNum = istNow.getUTCDate();
  const today = `${yr}-${pad2(mo + 1)}-${pad2(dayNum)}`;
  const todayLabel = `${MONTHS_FULL[mo].toUpperCase()} ${dayNum}, ${yr} · HR TELEMETRY`;
  const todayDdMmYyyy = `${pad2(dayNum)}/${pad2(mo + 1)}/${yr}`;
  const monthTitle = `${MONTHS_FULL[mo]} ${yr}`;
  const monthShort = `${MONTHS_SHORT[mo]} ${yr}`;

  const w = workers || [];
  const a = attendance || [];
  const l = leaves || [];

  const todayAtt = a.filter(x => x.date === today);
  const present = todayAtt.filter(x => x.status === 'present' || x.status === 'late').length;
  const onLeave = todayAtt.filter(x => x.status === 'leave').length;
  const pendingL = l.filter(x => x.status === 'pending').length;
  const total = w.length;
  const presentPct = total ? Math.round((present / total) * 100) : 0;

  const attRows = a.filter(x => ['present', 'late', 'absent'].includes(x.status));
  const attPct = attRows.length
    ? Math.round((attRows.filter(x => x.status === 'present' || x.status === 'late').length / attRows.length) * 100)
    : 0;

  const prevDate = new Date(Date.UTC(yr, mo - 1, 1));
  const prevMonthKey = `${prevDate.getUTCFullYear()}-${pad2(prevDate.getUTCMonth() + 1)}`;
  const prevMonthName = MONTHS_SHORT[prevDate.getUTCMonth()];
  const prevAttRows = a.filter(x => (x.date || '').startsWith(prevMonthKey) && ['present', 'late', 'absent'].includes(x.status));
  const prevAttPct = prevAttRows.length
    ? Math.round((prevAttRows.filter(x => x.status === 'present' || x.status === 'late').length / prevAttRows.length) * 100)
    : null;
  const attDelta = prevAttPct != null ? Math.round((attPct - prevAttPct) * 10) / 10 : null;

  const approved = l.filter(x => x.status === 'approved').length;
  const pendingAll = l.filter(x => x.status === 'pending').length;
  const rejected = l.filter(x => x.status === 'rejected').length;
  const leavesTotal = approved + pendingAll + rejected || l.length;

  const ngoRows = useMemo(() => (
    (ngoSummary || [])
      .map(n => ({ name: String(n.name || 'NGO').trim(), pct: Number(n.allocation_percentage) || 0 }))
      .filter(n => n.pct > 0 || true)
      .sort((a2, b2) => b2.pct - a2.pct)
  ), [ngoSummary]);

  const gender = useMemo(() => {
    let M = 0, F = 0, O = 0;
    w.forEach(x => { if (x.gender === 'Male') M++; else if (x.gender === 'Female') F++; else O++; });
    return { M, F, O, total: M + F + O };
  }, [w]);
  const gPct = (n) => (gender.total ? Math.round((n / gender.total) * 1000) / 10 : 0);

  const late7 = useMemo(() => {
    const days = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(Date.UTC(yr, mo, dayNum - i));
      const key = d.toISOString().slice(0, 10);
      days.push({
        key,
        lbl: DAY_SHORT[d.getUTCDay()],
        val: a.filter(x => x.date === key && x.status === 'late').length,
      });
    }
    return days;
  }, [a, yr, mo, dayNum]);
  const lateMax = Math.max(...late7.map(d => d.val), 1);
  const late7Total = late7.reduce((s, d) => s + d.val, 0);

  const heat = useMemo(() => {
    const dim = new Date(Date.UTC(yr, mo + 1, 0)).getUTCDate();
    const lead = (new Date(Date.UTC(yr, mo, 1)).getUTCDay() + 6) % 7; // Monday-first
    const holidaySet = new Set((holidays || []).map(hh => hh.date?.slice(0, 10)));
    const cells = [];
    for (let i = 0; i < lead; i++) cells.push({ empty: true });
    for (let d = 1; d <= dim; d++) {
      const key = `${yr}-${pad2(mo + 1)}-${pad2(d)}`;
      const rows = a.filter(x => x.date === key && ['present', 'late', 'absent'].includes(x.status));
      const t = rows.length;
      const p = rows.filter(x => x.status === 'present' || x.status === 'late').length;
      const pct = t ? Math.round((p / t) * 100) : 0;
      const upcoming = key > today;
      let tone = 'is-empty';
      if (!upcoming && t > 0) {
        if (pct >= 93) tone = 'is-high';
        else if (pct >= 88) tone = 'is-soft';
        else if (pct >= 70) tone = 'is-mid';
        else tone = 'is-low';
      }
      cells.push({ day: d, key, pct, t, upcoming, tone, holiday: holidaySet.has(key) });
    }
    return cells;
  }, [a, holidays, yr, mo, today]);

  const recentLeaves = useMemo(() => {
    const nameMap = {};
    w.forEach(x => { nameMap[x.id] = x.name; });
    const fmtD = (s) => {
      if (!s) return '';
      const d = new Date(String(s).slice(0, 10) + 'T00:00:00');
      return isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
    };
    return [...l]
      .filter(x => x.status && !['cancelled'].includes(String(x.status).toLowerCase()))
      .sort((x, y) => new Date(y.updated_at || y.created_at || y.start_date || y.leave_date || 0) - new Date(x.updated_at || x.created_at || x.start_date || x.leave_date || 0))
      .slice(0, 2)
      .map(x => {
        const name = x.workers?.name || nameMap[x.worker_id] || 'Volunteer';
        const start = x.leave_date || x.start_date || x.from_date || '';
        const end = x.end_date || x.leave_date || start;
        const range = start && end && start !== end ? `${fmtD(start)} – ${fmtD(end)}` : fmtD(start || end);
        const rawType = x.leave_type || x.type || 'Leave';
        const type = String(rawType).replace(/[_-]+/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
        return { id: x.id || name + start, name, type, range, status: String(x.status || '').toLowerCase() };
      });
  }, [l, w]);

  const anniversaries = useMemo(() => {
    const todayMD = `${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
    const list = [];
    w.forEach(x => {
      if (!x.created_at) return;
      const jd = new Date(x.created_at);
      if (isNaN(jd.getTime())) return;
      const years = now.getFullYear() - jd.getFullYear();
      if (years < 1) return;
      if (`${pad2(jd.getMonth() + 1)}-${pad2(jd.getDate())}` !== todayMD) return;
      list.push({ name: x.name || 'Unknown', years });
    });
    return list;
  }, [w]); // eslint-disable-line react-hooks/exhaustive-deps

  const birthdays = useMemo(() => {
    const todayMD = `${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
    const list = [];
    w.forEach(x => {
      if (!x.dob) return;
      const d = new Date(x.dob);
      if (isNaN(d.getTime())) return;
      if (`${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}` !== todayMD) return;
      list.push({ name: x.name || 'Unknown' });
    });
    return list;
  }, [w]); // eslint-disable-line react-hooks/exhaustive-deps

  const salaryDepts = useMemo(() => {
    const m = {};
    (salSum || []).forEach(x => {
      const d = x.department || 'NA';
      if (!m[d]) m[d] = { dept: d, count: 0, total: 0 };
      m[d].count++;
      m[d].total += parseFloat(x.current_salary) || 0;
    });
    return Object.values(m).sort((x, y) => y.total - x.total);
  }, [salSum]);
  const payrollTotal = salaryDepts.reduce((s, d) => s + d.total, 0);
  const primaryDept = salaryDepts[0] || null;
  const secondaryDepts = salaryDepts.slice(1, 5);
  const shareOf = (d) => (payrollTotal ? Math.round((d.total / payrollTotal) * 1000) / 10 : 0);

  const istDateKeyOf = (iso) => {
    if (!iso) return '';
    const t = new Date(iso);
    if (isNaN(t.getTime())) return '';
    return new Date(t.getTime() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
  };
  const todayNotices = (notices || []).filter(n => istDateKeyOf(n.created_at) === today).slice(0, 4);

  const scrollTo = (id, key) => {
    if (key) setJump(key);
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  if (loading) {
    return (
      <div className="hro-page" aria-busy="true" aria-label="Loading HR overview">
        {/* Header */}
        <div className="hro-head">
          <div className="hro-head-copy">
            <Sk w={230} h={24} r={999} />
            <Sk w={260} h={30} />
            <Sk w={460} h={12} style={{ maxWidth: '100%' }} />
          </div>
          <div className="hro-head-actions">
            <Sk w={290} h={34} r={12} />
            <Sk w={150} h={34} r={8} />
          </div>
        </div>

        {/* Workforce section */}
        <section className="hro-section">
          <div className="hro-kpis">
            {[0, 1, 2, 3].map(i => (
              <div key={i} className="hro-card hro-kpi">
                <div className="hro-kpi-top"><Sk w={96} h={10} /><Sk w={32} h={32} r={8} /></div>
                <div className="hro-kpi-row"><Sk w={72} h={26} /><Sk w={64} h={20} r={6} /></div>
              </div>
            ))}
          </div>

          <div className="hro-grid-12">
            {/* NGO Split */}
            <div className="hro-card hro-col-5">
              <div className="hro-card-head">
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <Sk w={110} h={16} /><Sk w={220} h={10} />
                </div>
                <Sk w={58} h={22} r={6} />
              </div>
              <div className="hro-ngo-bars">
                {[82, 52, 38, 28].map((w, i) => (
                  <div key={i} className="hro-ngo-row">
                    <div className="hro-ngo-row-head"><Sk w={56} h={10} /><Sk w={48} h={10} /></div>
                    <Sk w="100%" h={10} r={999} />
                  </div>
                ))}
              </div>
            </div>
            {/* Gender */}
            <div className="hro-card hro-col-3">
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <Sk w={64} h={16} /><Sk w={130} h={10} />
              </div>
              <div className="hro-gender">
                <Sk w="100%" h={12} r={999} />
                <div className="hro-gender-list" style={{ gap: 8 }}>
                  {[0, 1, 2].map(i => (
                    <div key={i} className="hro-gender-row">
                      <Sk w={64} h={10} /><Sk w={70} h={10} />
                    </div>
                  ))}
                </div>
              </div>
            </div>
            {/* Late 7d */}
            <div className="hro-card hro-col-4">
              <div className="hro-card-head">
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <Sk w={76} h={16} /><Sk w={70} h={10} />
                </div>
                <Sk w={58} h={22} r={6} />
              </div>
              <div className="hro-late7">
                {[60, 85, 45, 20, 70, 55, 40].map((h, i) => (
                  <div key={i} className="hro-late-col">
                    <Sk w={10} h={10} />
                    <Sk w="100%" h={`${h}%`} r="6px 6px 0 0" style={{ maxWidth: 28 }} />
                    <Sk w={22} h={10} />
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="hro-grid-12">
            {/* Heatmap */}
            <div className="hro-card hro-col-6">
              <div className="hro-card-head">
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <Sk w={150} h={16} /><Sk w={230} h={10} />
                </div>
                <Sk w={110} h={14} r={4} />
              </div>
              <div className="hro-heat">
                <div className="hro-heat-dow">
                  {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d, i) => <Sk key={i} w={24} h={10} style={{ margin: '4px auto' }} />)}
                </div>
                <div className="hro-heat-grid">
                  {Array.from({ length: 35 }).map((_, i) => <Sk key={i} w="100%" h={36} r={8} />)}
                </div>
              </div>
            </div>
            {/* Events & milestones */}
            <div className="hro-card hro-col-6 hro-events-card">
              <div>
                <div className="hro-card-head">
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <Sk w={150} h={16} /><Sk w={250} h={10} />
                  </div>
                  <Sk w={68} h={22} r={6} />
                </div>
                <div className="hro-leave-list">
                  {[0, 1].map(i => (
                    <div key={i} className="hro-leave-row">
                      <div className="hro-leave-left">
                        <Sk w={36} h={36} r={999} />
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                          <Sk w={110} h={12} /><Sk w={170} h={10} />
                        </div>
                      </div>
                      <Sk w={62} h={22} r={6} />
                    </div>
                  ))}
                </div>
              </div>
              <div className="hro-milestones">
                {[0, 1].map(i => (
                  <div key={i} className="hro-milestone">
                    <Sk w={32} h={32} r={8} />
                    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 5 }}>
                      <Sk w="62%" h={11} /><Sk w="46%" h={9} />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Recruiter section */}
        <section className="hro-section hro-divider">
          <div className="hro-section-head">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <Sk w={170} h={18} /><Sk w={330} h={10} />
            </div>
            <Sk w={210} h={32} r={12} />
          </div>
          <div className="hro-rec-kpis">
            {[0, 1, 2, 3, 4, 5].map(i => (
              <div key={i} className="hro-card hro-rec-kpi"><Sk w={80} h={10} /><Sk w={56} h={24} /></div>
            ))}
          </div>
          <div className="hro-grid-12">
            <div className="hro-card hro-col-5">
              <div className="hro-card-head"><Sk w={150} h={16} /><Sk w={44} h={22} r={6} /></div>
              <div className="hro-list">
                {[0, 1, 2, 3].map(i => (
                  <div key={i} className="hro-list-row">
                    <div className="hro-row-left">
                      <Sk w={28} h={28} r={999} />
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                        <Sk w={120} h={11} /><Sk w={130} h={9} />
                      </div>
                    </div>
                    <Sk w={60} h={10} />
                  </div>
                ))}
              </div>
            </div>
            <div className="hro-card hro-col-4">
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <Sk w={150} h={16} /><Sk w={140} h={10} />
              </div>
              <div className="hro-bars-6">
                {[48, 58, 68, 75, 82, 92].map((h, i) => (
                  <div key={i} className="hro-bar-col">
                    <Sk w={24} h={10} /><Sk w={28} h={`${h}%`} r="6px 6px 0 0" /><Sk w={22} h={10} />
                  </div>
                ))}
              </div>
            </div>
            <div className="hro-card hro-col-3">
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <Sk w={110} h={16} /><Sk w={72} h={10} />
              </div>
              <div className="hro-analytics">
                {[0, 1, 2, 3].map(i => (
                  <div key={i} className="hro-analytic-row"><Sk w={82} h={10} /><Sk w={46} h={10} /></div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Payroll section */}
        <section className="hro-section hro-divider">
          <div className="hro-grid-12">
            <div className="hro-card hro-col-7">
              <div className="hro-card-head">
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <Sk w={170} h={16} /><Sk w={260} h={10} />
                </div>
                <Sk w={86} h={22} r={6} />
              </div>
              <div className="hro-mosaic">
                <div className="hro-skel-mosaic-main">
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <Sk w={44} h={10} /><Sk w={76} h={18} r={6} />
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <Sk w={96} h={26} /><Sk w={140} h={10} />
                  </div>
                </div>
                <div className="hro-mosaic-side">
                  {[0, 1, 2, 3].map(i => <Sk key={i} w="100%" h={66} r={12} />)}
                </div>
              </div>
            </div>
            <div className="hro-col-5 hro-payroll-side">
              <div className="hro-card hro-leaves-card">
                <div className="hro-card-head"><Sk w={64} h={16} /><Sk w={62} h={10} /></div>
                <Sk w="100%" h={12} r={999} />
                <div className="hro-leave-legend" style={{ justifyContent: 'space-between' }}>
                  <Sk w={70} h={10} /><Sk w={62} h={10} /><Sk w={66} h={10} />
                </div>
              </div>
              <div className="hro-card hro-att-card">
                <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <Sk w={150} h={16} /><Sk w={190} h={10} /><Sk w={100} h={20} r={6} />
                </div>
                <Sk w={96} h={96} r={999} />
              </div>
            </div>
          </div>
          <div className="hro-card hro-scorecard">
            <div className="hro-score-head">
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <Sk w={170} h={16} /><Sk w={250} h={10} />
              </div>
              <Sk w={92} h={22} r={6} />
            </div>
            <div className="hro-skel-table">
              {[0, 1, 2, 3, 4].map(i => (
                <div key={i} className="hro-skel-table-row">
                  <Sk w={110} h={11} />
                  <Sk w={32} h={11} style={{ marginLeft: 'auto' }} />
                  <Sk w={46} h={11} style={{ marginLeft: 40 }} />
                  <Sk w={42} h={11} style={{ marginLeft: 40 }} />
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Notices section */}
        <section className="hro-section hro-divider hro-notices">
          <div className="hro-card hro-notice-form">
            <div className="hro-card-head">
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <Sk w={120} h={16} /><Sk w={250} h={10} />
              </div>
              <Sk w={60} h={16} r={4} />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <Sk w={40} h={10} /><Sk w="100%" h={36} r={8} />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <Sk w={72} h={10} /><Sk w="100%" h={76} r={8} />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <Sk w={54} h={10} />
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                {[46, 42, 64, 36, 52, 34, 54].map((w, i) => <Sk key={i} w={w} h={24} r={999} />)}
              </div>
            </div>
            <div className="hro-notice-foot" style={{ justifyContent: 'space-between' }}>
              <Sk w={120} h={30} r={8} /><Sk w={136} h={34} r={8} />
            </div>
          </div>
          <div className="hro-card hro-notices-list-card">
            <div className="hro-card-head">
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <Sk w={128} h={16} /><Sk w={120} h={10} />
              </div>
              <Sk w={76} h={22} r={6} />
            </div>
            <div className="hro-notice-empty">
              <Sk w={40} h={40} r={999} />
              <Sk w={170} h={12} />
              <Sk w={230} h={10} />
            </div>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="hro-page">
      {/* Header */}
      <header className="hro-head hro-rv">
        <div className="hro-head-copy">
          <span className="hro-eyebrow">
            <span className="material-symbols-outlined" aria-hidden="true">calendar_today</span>
            {todayLabel}
          </span>
          <h1>HR Panel Overview</h1>
          <p>Workforce attendance, NGO distribution, recruiter pipeline, payroll allocation, and team notices.</p>
        </div>
        <div className="hro-head-actions">
          <nav className="hro-jump" aria-label="Jump to section">
            {[
              { key: 'workforce', label: 'Workforce', id: 'hro-workforce' },
              { key: 'recruiters', label: 'Recruiters', id: 'hro-recruiter-overview' },
              { key: 'payroll', label: 'Payroll', id: 'hro-payroll-scorecard' },
              { key: 'notices', label: 'Notices', id: 'hro-notices-section' },
            ].map(item => (
              <button
                key={item.key}
                type="button"
                className={jump === item.key ? 'is-active' : ''}
                onClick={() => scrollTo(item.id, item.key)}
              >
                {item.label}
              </button>
            ))}
          </nav>
          <button type="button" className="hro-btn is-primary" onClick={() => { scrollTo('hro-notices-section', 'notices'); setTimeout(() => noticeTitleRef.current?.focus(), 350); }}>
            <span className="material-symbols-outlined" aria-hidden="true">campaign</span>
            <span>Create Notice</span>
          </button>
        </div>
      </header>

      {/* SECTION 1: Workforce */}
      <section id="hro-workforce" className="hro-section">
        <div className="hro-kpis">
          <div className="hro-card hro-kpi hro-rv" style={{ '--hro-d': '60ms' }}>
            <div className="hro-kpi-top">
              <span className="hro-lbl">TOTAL WORKERS</span>
              <span className="hro-ico is-soft"><span className="material-symbols-outlined" aria-hidden="true">groups</span></span>
            </div>
            <div className="hro-kpi-row">
              <span className="hro-kpi-val">{fmtInt(total)}</span>
              <span className="hro-pill is-neutral">Active Roster</span>
            </div>
          </div>
          <div className="hro-card hro-kpi hro-rv" style={{ '--hro-d': '110ms' }}>
            <div className="hro-kpi-top">
              <span className="hro-lbl">PRESENT TODAY</span>
              <span className="hro-ico is-sky"><span className="material-symbols-outlined" aria-hidden="true">how_to_reg</span></span>
            </div>
            <div className="hro-kpi-row">
              <span className="hro-kpi-val">{presentPct}%</span>
              <span className="hro-pill is-sky">{present} of {fmtInt(total)}</span>
            </div>
          </div>
          <div className="hro-card hro-kpi hro-rv" style={{ '--hro-d': '160ms' }}>
            <div className="hro-kpi-top">
              <span className="hro-lbl">ON LEAVE</span>
              <span className="hro-ico is-amber"><span className="material-symbols-outlined" aria-hidden="true">beach_access</span></span>
            </div>
            <div className="hro-kpi-row">
              <span className="hro-kpi-val">{fmtInt(onLeave)}</span>
              <span className="hro-pill is-neutral">Today</span>
            </div>
          </div>
          <div className="hro-card hro-kpi hro-rv" style={{ '--hro-d': '210ms' }}>
            <div className="hro-kpi-top">
              <span className="hro-lbl">PENDING LEAVES</span>
              <span className="hro-ico is-gray"><span className="material-symbols-outlined" aria-hidden="true">pending_actions</span></span>
            </div>
            <div className="hro-kpi-row">
              <span className="hro-kpi-val">{fmtInt(pendingL)}</span>
              <span className={`hro-pill ${pendingL > 0 ? 'is-amber' : 'is-soft'}`}>{pendingL > 0 ? 'Needs Action' : 'All Clear'}</span>
            </div>
          </div>
        </div>

        {/* Bento row 1 */}
        <div className="hro-grid-12">
          <div className="hro-card hro-col-5 hro-rv" style={{ '--hro-d': '260ms' }}>
            <div className="hro-card-head">
              <div>
                <h2>NGO Split</h2>
                <span className="hro-sub">Worker allocation across partner organizations</span>
              </div>
              <span className="hro-pill is-neutral">{ngoRows.length} Orgs</span>
            </div>
            <div className="hro-ngo-bars">
              {ngoRows.map((row, ri) => (
                <div key={row.name} className="hro-ngo-row hro-rv" style={{ '--hro-d': `${320 + ri * 45}ms` }}>
                  <div className="hro-ngo-row-head">
                    <span className="hro-ngo-row-name">{row.name}</span>
                    <span className="hro-mono" style={{ color: ngoTextColor(row.name) }}>{row.pct.toFixed(2)}%</span>
                  </div>
                  <div className="hro-track">
                    <div className="hro-track-fill" style={{ width: `${Math.min(100, row.pct)}%`, background: ngoBarColor(row.name) }} />
                  </div>
                </div>
              ))}
              {!ngoRows.length && <span className="hro-sub">No NGO allocation data yet.</span>}
            </div>
          </div>

          <div className="hro-card hro-col-3 hro-rv" style={{ '--hro-d': '310ms' }}>
            <div>
              <h2>Gender</h2>
              <span className="hro-sub">{fmtInt(total)} total active workers</span>
            </div>
            <div className="hro-gender">
              <div className="hro-gender-bar">
                {gender.M > 0 && <span style={{ width: `${gPct(gender.M)}%`, background: '#1d4ed8' }} title={`Male: ${gender.M}`} />}
                {gender.F > 0 && <span style={{ width: `${gPct(gender.F)}%`, background: '#0284c7' }} title={`Female: ${gender.F}`} />}
                {gender.O > 0 && <span style={{ width: `${gPct(gender.O)}%`, background: '#cbd5e1' }} title={`Other: ${gender.O}`} />}
              </div>
              <div className="hro-gender-list">
                {[
                  { label: 'Male', count: gender.M, color: '#1d4ed8' },
                  { label: 'Female', count: gender.F, color: '#0284c7' },
                  { label: 'Other', count: gender.O, color: '#cbd5e1' },
                ].map(g => (
                  <div key={g.label} className="hro-gender-row">
                    <span className="hro-gender-name"><i style={{ background: g.color }} />{g.label}</span>
                    <span className="hro-mono">{g.count} ({gPct(g.count)}%)</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="hro-card hro-col-4 hro-rv" style={{ '--hro-d': '360ms' }}>
            <div className="hro-card-head">
              <div>
                <h2>Late (7D)</h2>
                <span className="hro-sub">Past 7 days</span>
              </div>
              <span className="hro-pill is-amber">{late7Total} total</span>
            </div>
            <div className="hro-late7" role="img" aria-label="Late arrivals over the last 7 days">
              {late7.map((d, i) => {
                const h = d.val > 0 ? Math.max(12, Math.round((d.val / lateMax) * 75)) : 8;
                return (
                  <div key={d.key} className="hro-late-col hro-rv" style={{ '--hro-d': `${400 + i * 40}ms` }}>
                    <span className={`hro-late-num${d.val === 0 ? ' is-zero' : ''}`}>{d.val}</span>
                    <span
                      className={`hro-late-bar${d.val === 0 ? ' is-zero' : ''}`}
                      style={{ height: `${h}%`, opacity: d.val === 0 ? 1 : 0.35 + (d.val / lateMax) * 0.65 }}
                    />
                    <span className="hro-late-lbl">{d.lbl}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Bento row 2 */}
        <div className="hro-grid-12">
          <div className="hro-card hro-col-6 hro-rv" style={{ '--hro-d': '410ms' }}>
            <div className="hro-card-head">
              <div>
                <h2>{monthTitle}</h2>
                <span className="hro-sub">Daily attendance intensity across {fmtInt(total)} workers</span>
              </div>
              <div className="hro-heat-legend" aria-hidden="true">
                <span>Low</span>
                <i className="is-empty" /><i className="is-mid" /><i className="is-mid-high" /><i className="is-high" />
                <span>High</span>
              </div>
            </div>
            <div className="hro-heat">
              <div className="hro-heat-dow">
                {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => <span key={d}>{d}</span>)}
              </div>
              <div className="hro-heat-grid">
                {heat.map((c, i) => (
                  c.empty
                    ? <span key={`e${i}`} className="hro-heat-cell is-blank" aria-hidden="true" />
                    : (
                      <span
                        key={c.key}
                        className={`hro-heat-cell hro-rv ${c.tone}${c.key === today ? ' is-today' : ''}`}
                        style={{ '--hro-d': `${460 + i * 7}ms` }}
                        title={c.upcoming ? `${MONTHS_SHORT[mo]} ${c.day}, ${yr} — Upcoming` : c.t ? `${MONTHS_SHORT[mo]} ${c.day}, ${yr} — ${c.pct}% present` : `${MONTHS_SHORT[mo]} ${c.day}, ${yr} — no attendance`}
                      >
                        {c.day}
                      </span>
                    )
                ))}
              </div>
            </div>
          </div>

          <div className="hro-card hro-col-6 hro-events-card hro-rv" style={{ '--hro-d': '460ms' }}>
            <div>
              <div className="hro-card-head">
                <div>
                  <h2>Events &amp; Milestones</h2>
                  <span className="hro-sub">Recent leave actions, anniversaries, and birthdays</span>
                </div>
                <span className="hro-pill is-soft">{recentLeaves.length} Updates</span>
              </div>
              <div className="hro-leave-list">
                {recentLeaves.map((rl, rli) => (
                  <div key={rl.id} className="hro-leave-row hro-rv" style={{ '--hro-d': `${510 + rli * 60}ms` }}>
                    <div className="hro-leave-left">
                      <span className="hro-avatar-sm">{initialsOf(rl.name)}</span>
                      <div className="hro-row-copy">
                        <span className="hro-row-title">{rl.name}</span>
                        <span className="hro-row-sub">{rl.type} · {rl.range || '—'}</span>
                      </div>
                    </div>
                    <span className={`hro-pill ${rl.status === 'approved' ? 'is-soft' : rl.status === 'rejected' ? 'is-red' : 'is-amber'}`}>
                      {rl.status ? rl.status[0].toUpperCase() + rl.status.slice(1) : 'Pending'}
                    </span>
                  </div>
                ))}
                {!recentLeaves.length && <div className="hro-empty-line">No recent leave updates.</div>}
              </div>
            </div>

            <div className="hro-milestones">
              <div className="hro-milestone hro-rv" style={{ '--hro-d': '560ms' }}>
                <span className="hro-ico is-soft"><span className="material-symbols-outlined" aria-hidden="true">workspace_premium</span></span>
                <div>
                  <span className="hro-milestone-title">Work Anniversaries</span>
                  <span className="hro-sub">{anniversaries.length ? `${anniversaries[0].name}${anniversaries.length > 1 ? ` +${anniversaries.length - 1}` : ''} · ${anniversaries[0].years}y today` : 'None this week'}</span>
                </div>
              </div>
              <div className="hro-milestone hro-rv" style={{ '--hro-d': '620ms' }}>
                <span className="hro-ico is-amber"><span className="material-symbols-outlined" aria-hidden="true">cake</span></span>
                <div>
                  <span className="hro-milestone-title">Birthdays</span>
                  <span className="hro-sub">{birthdays.length ? `${birthdays[0].name}${birthdays.length > 1 ? ` +${birthdays.length - 1}` : ''} today` : 'None this week'}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 2: Recruiter Overview */}
      <HrRecruiterSection />

      {/* SECTION 3: Payroll, leaves & scorecard */}
      <section id="hro-payroll-scorecard" className="hro-section hro-divider">
        <div className="hro-grid-12">
          <div className="hro-card hro-col-7 hro-rv" style={{ '--hro-d': '980ms' }}>
            <div className="hro-card-head">
              <div>
                <h2>Salary by Department</h2>
                <span className="hro-sub">Monthly payroll distribution across {fmtInt(salSum.length)} tracked staff</span>
              </div>
              <span className="hro-pill is-soft">{fmtLakh(payrollTotal)} Total</span>
            </div>
            {primaryDept ? (
              <div className="hro-mosaic">
                <div className="hro-mosaic-main">
                  <div className="hro-mosaic-main-top">
                    <span className="hro-lbl">{(deptLabel(primaryDept.dept) || 'NA').toUpperCase()}</span>
                    <span className="hro-mosaic-count">{fmtInt(primaryDept.count)} workers</span>
                  </div>
                  <div>
                    <div className="hro-mosaic-total">{fmtLakh(primaryDept.total)}</div>
                    <div className="hro-mosaic-sub">{shareOf(primaryDept)}% of monthly payroll</div>
                  </div>
                </div>
                <div className="hro-mosaic-side">
                  {secondaryDepts.map((d, i) => (
                    <div key={d.dept} className={`hro-mosaic-tile tone-${i} hro-rv`} style={{ '--hro-d': `${1040 + i * 50}ms` }}>
                      <span className="hro-mosaic-tile-lbl">{deptLabel(d.dept) || 'NA'}</span>
                      <div>
                        <div className="hro-mosaic-tile-val">{fmtLakh(d.total)}</div>
                        <div className="hro-mosaic-tile-sub">{fmtInt(d.count)} workers</div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : <div className="hro-empty-line">No salary data available.</div>}
          </div>

          <div className="hro-col-5 hro-payroll-side">
            <div className="hro-card hro-leaves-card hro-rv" style={{ '--hro-d': '1060ms' }}>
              <div className="hro-card-head">
                <h3>Leaves</h3>
                <span className="hro-sub hro-mono">{leavesTotal} total</span>
              </div>
              <div className="hro-leave-bar">
                {approved > 0 && <span style={{ width: `${(approved / (leavesTotal || 1)) * 100}%`, background: '#1d4ed8' }} title={`Approved: ${approved}`} />}
                {pendingAll > 0 && <span style={{ width: `${(pendingAll / (leavesTotal || 1)) * 100}%`, background: '#b45309' }} title={`Pending: ${pendingAll}`} />}
                {rejected > 0 && <span style={{ width: `${(rejected / (leavesTotal || 1)) * 100}%`, background: '#dc2626' }} title={`Rejected: ${rejected}`} />}
              </div>
              <div className="hro-leave-legend">
                <span>Approved <b>{approved}</b></span>
                <span>Pending <b>{pendingAll}</b></span>
                <span className="is-red">Rejected <b>{rejected}</b></span>
              </div>
            </div>

            <div className="hro-card hro-att-card hro-rv" style={{ '--hro-d': '1120ms' }}>
              <div className="hro-att-copy">
                <h3>Overall Attendance</h3>
                <span className="hro-sub">Monthly compliance across departments</span>
                {attDelta != null && (
                  <span className={`hro-pill ${attDelta >= 0 ? 'is-sky' : 'is-red'} hro-att-delta`}>
                    {attDelta >= 0 ? '+' : ''}{attDelta}% vs {prevMonthName}
                  </span>
                )}
              </div>
              <div className="hro-donut" role="img" aria-label={`Overall attendance ${attPct}%`}>
                <svg viewBox="0 0 100 100" aria-hidden="true">
                  <circle cx="50" cy="50" r="40" fill="none" stroke="#E2E8F0" strokeWidth="10" />
                  <circle
                    cx="50" cy="50" r="40" fill="none" stroke="#1D4ED8" strokeWidth="10"
                    strokeLinecap="round" strokeDasharray="251.2"
                    strokeDashoffset={251.2 * (1 - Math.min(100, attPct) / 100)}
                    transform="rotate(-90 50 50)"
                  />
                </svg>
                <span>{attPct}%</span>
              </div>
            </div>
          </div>
        </div>

        <div className="hro-card hro-scorecard hro-rv" style={{ '--hro-d': '1180ms' }}>
          <div className="hro-score-head">
            <div>
              <h3>Department Scorecard</h3>
              <span className="hro-sub">Headcount and monthly salary breakdown by team</span>
            </div>
            <span className="hro-pill is-neutral">{salaryDepts.length} Departments</span>
          </div>
          <div className="hro-table-wrap">
            <table className="hro-table">
              <thead>
                <tr>
                  <th>Department</th>
                  <th className="is-right">Workers</th>
                  <th className="is-right">Payroll</th>
                  <th className="is-right">Share</th>
                </tr>
              </thead>
              <tbody>
                {salaryDepts.map((d, i) => (
                  <tr key={d.dept} className="hro-rv" style={{ '--hro-d': `${1230 + i * 35}ms` }}>
                    <td className={i === 0 ? 'is-strong' : ''}>{deptLabel(d.dept) || 'NA'}</td>
                    <td className="is-right">{fmtInt(d.count)}</td>
                    <td className="is-right hro-mono">{fmtLakh(d.total)}</td>
                    <td className={`is-right hro-mono${i === 0 ? ' is-primary' : ''}`}>{shareOf(d).toFixed(1)}%</td>
                  </tr>
                ))}
                {!salaryDepts.length && <tr><td colSpan={4}><div className="hro-empty-line">No department salary data.</div></td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* SECTION 4: Notices */}
      <section id="hro-notices-section" className="hro-section hro-divider hro-notices">
        <form
          className="hro-card hro-notice-form hro-rv"
          style={{ '--hro-d': '1320ms' }}
          onSubmit={(e) => { e.preventDefault(); publishNotice(); }}
        >
          <div className="hro-card-head">
            <div>
              <h2>Create Notice</h2>
              <span className="hro-sub">Broadcast announcements to selected teams or popups</span>
            </div>
            <label className="hro-check">
              <span>Popup</span>
              <input
                type="checkbox"
                checked={noticeForm.popup}
                onChange={e => setNoticeForm({ ...noticeForm, popup: e.target.checked })}
              />
            </label>
          </div>

          {noticeErr && <div className="hro-msg is-error">{noticeErr}</div>}
          {noticeSuccess && <div className="hro-msg is-success">Notice published successfully.</div>}

          <label className="hro-field">
            <span className="hro-lbl">Title</span>
            <input
              ref={noticeTitleRef}
              type="text"
              placeholder="e.g., Year-End Attendance Cutoff"
              value={noticeForm.title}
              onChange={e => setNoticeForm({ ...noticeForm, title: e.target.value })}
            />
          </label>

          <label className="hro-field">
            <span className="hro-lbl">Description</span>
            <textarea
              rows={3}
              placeholder="Write clear instructions or announcement details..."
              value={noticeForm.content}
              onChange={e => setNoticeForm({ ...noticeForm, content: e.target.value })}
            />
          </label>

          <div className="hro-field">
            <span className="hro-lbl">Send to</span>
            <div className="hro-role-pills">
              {NOTICE_ROLES.map(r => {
                const active = noticeForm.target_roles.includes(r.key);
                return (
                  <button
                    key={r.key}
                    type="button"
                    className={`hro-role-pill${active ? ' is-active' : ''}`}
                    aria-pressed={active}
                    onClick={() => noticeToggleRole(r.key)}
                  >
                    {r.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="hro-notice-foot">
            <input ref={noticeFileRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={handleNoticeFile} />
            <button
              type="button"
              className="hro-attach"
              onClick={() => noticeFileRef.current?.click()}
              disabled={noticeUploading}
            >
              <span className="material-symbols-outlined" aria-hidden="true">upload_file</span>
              <span>{noticeUploading ? 'Uploading…' : noticeForm.media_url ? (noticeForm.media_name || 'Image attached') : 'Attach Image'}</span>
            </button>
            <button type="submit" className="hro-btn is-primary" disabled={noticeSaving}>
              <span className="material-symbols-outlined" aria-hidden="true">send</span>
              <span>{noticeSaving ? 'Publishing…' : 'Publish Notice'}</span>
            </button>
          </div>
        </form>

        <div className="hro-card hro-notices-list-card hro-rv" style={{ '--hro-d': '1380ms' }}>
          <div className="hro-card-head">
            <div>
              <h2>Recent Notices</h2>
              <span className="hro-sub">Published broadcasts</span>
            </div>
            <span className="hro-pill is-neutral">{todayDdMmYyyy}</span>
          </div>

          {todayNotices.length ? (
            <div className="hro-notice-list">
              {todayNotices.map(n => (
                <div key={n.id} className="hro-notice-item">
                  <div className="hro-notice-item-top">
                    <span className="hro-notice-item-title">{n.title || 'Notice'}</span>
                    <span className="hro-mono hro-notice-time">
                      {n.created_at ? new Date(n.created_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true }) : ''}
                    </span>
                  </div>
                  <span className="hro-notice-item-body">{(n.content || n.description || '').slice(0, 140)}</span>
                  <div className="hro-notice-tags">
                    <span className="hro-pill is-soft">
                      {Array.isArray(n.target_roles) && n.target_roles.length
                        ? n.target_roles.map(r => (NOTICE_ROLES.find(x => x.key === r)?.label || r)).join(', ')
                        : 'All'}
                    </span>
                    {n.popup && <span className="hro-pill is-amber">Popup</span>}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="hro-notice-empty">
              <span className="hro-ico is-soft"><span className="material-symbols-outlined" aria-hidden="true">notifications_none</span></span>
              <span className="hro-notice-empty-title">No notices published today</span>
              <span className="hro-sub">Use the composer to publish an announcement to your teams.</span>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
