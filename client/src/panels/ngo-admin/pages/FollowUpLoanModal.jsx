import { useEffect, useMemo, useState } from 'react';
import { X, ArrowRightLeft, AlertTriangle, CheckCircle2, Check, Download } from 'lucide-react';
import {
  createFollowUpLoan,
  previewFollowUpLoan,
  listFollowUpLoanFroCandidates,
} from '../api/auth';
import Time12Control from '../components/Time12Control';
import FroSelect from '../components/FroSelect';
import { exportLoanLeadsXlsx } from '../utils/leadLoanExport';

// ─── Lend follow-ups / callbacks (station → station) ─────────────────────────
// A loan only grants a time-boxed visibility window. No donor row, station or
// owner is moved, so the permanent FRO and the donor's history stay untouched.

// One chip per work category. "Overdue" is a lens over the other three: it
// matches past-due leads from whichever buckets are ticked, so ticking only
// Overdue lends the whole overdue set.
const BUCKET_CHIPS = [
  { key: 'follow_up', label: 'Follow up', countKey: 'follow_up' },
  { key: 'promise', label: 'Promise', countKey: 'promise' },
  { key: 'callback', label: 'Callback', countKey: 'callback' },
  { key: 'overdue', label: 'Overdue', countKey: 'overdue' },
];

const labelStyle = {
  display: 'block', margin: 0,
  fontFamily: 'var(--ufs-mono, "DM Mono", monospace)',
  fontSize: 11, lineHeight: '16px', fontWeight: 500,
  letterSpacing: '0.04em', textTransform: 'uppercase',
  color: 'var(--ufs-soft, #475569)',
};

const ngoBadgeStyle = {
  display: 'inline-flex', alignItems: 'center',
  padding: '2px 8px', borderRadius: 999,
  background: '#eff6ff', color: '#1d4ed8',
  fontFamily: 'var(--ufs-mono, "DM Mono", monospace)',
  fontSize: 11, lineHeight: '16px', fontWeight: 500,
  whiteSpace: 'nowrap',
};

function istOffsetMs() {
  const now = new Date();
  const utc = new Date(now.getTime() + now.getTimezoneOffset() * 60000);
  return new Date(utc.getTime() + 5.5 * 3600000) - now;
}
function toLocalInputValue(d) {
  const ist = new Date(d.getTime() + istOffsetMs());
  const p = (n) => String(n).padStart(2, '0');
  return `${ist.getFullYear()}-${p(ist.getMonth() + 1)}-${p(ist.getDate())}T${p(ist.getHours())}:${p(ist.getMinutes())}`;
}
function toIso(localValue) {
  if (!localValue) return null;
  const d = new Date(localValue);
  return isNaN(d.getTime()) ? null : d.toISOString();
}
function defaultStart() { return toLocalInputValue(new Date()); }
function defaultExpiry() {
  const d = new Date();
  d.setHours(d.getHours() + 10);
  return toLocalInputValue(d);
}
function fmt(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit',
  });
}

export default function FollowUpLoanModal({ source, stations = [], onClose, onCreated }) {
  const [targetStation, setTargetStation] = useState('');
  const [buckets, setBuckets] = useState(['follow_up', 'promise', 'callback']);
  const [includeOverdue, setIncludeOverdue] = useState(true);
  const [startsLocal, setStartsLocal] = useState(defaultStart);
  const [expiresLocal, setExpiresLocal] = useState(defaultExpiry);
  const [froId, setFroId] = useState('');
  const [candidates, setCandidates] = useState(null);
  const [preview, setPreview] = useState(null);
  const [previewError, setPreviewError] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState(null);
  const [result, setResult] = useState(null);

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, []);

  useEffect(() => {
    let alive = true;
    listFollowUpLoanFroCandidates(source.ngoId)
      .then(rows => { if (alive) setCandidates(Array.isArray(rows) ? rows : []); })
      .catch(() => { if (alive) setCandidates([]); });
    return () => { alive = false; };
  }, [source.ngoId]);

  const activeFros = useMemo(() => (candidates || []).filter(w => {
    const dept = String(w.department || '').toLowerCase().trim();
    return (dept === 'fro' || dept === 'telecaller' || dept === '')
      && w.is_active !== false
      && w.employment_status !== 'terminated';
  }), [candidates]);

  // Every receiving FRO is shown with the station they own — picking the FRO is
  // the only choice the admin makes, and its station becomes the target.
  const froOptions = useMemo(() => {
    return activeFros
      .map(w => {
        const st = (stations || []).find(s =>
          String(s.fro_worker_id) === String(w.id)
          && String(s.station || '').trim()
          && String(s.station).trim() !== source.station
          && (s.ngos || []).some(n => String(n.ngo_id) === String(source.ngoId))
        );
        return { ...w, station: st ? String(st.station).trim() : '' };
      })
      .filter(w => w.station)
      .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
  }, [activeFros, stations, source.station, source.ngoId]);

  useEffect(() => {
    const picked = froOptions.find(w => String(w.id) === String(froId));
    if (picked?.station) setTargetStation(picked.station);
    else if (!froId) setTargetStation('');
  }, [froId, froOptions]);

  // Preview runs as soon as the source station is known so every chip can show
  // its own count before the admin picks a receiver. The count is debounced.
  useEffect(() => {
    let alive = true;
    const timer = setTimeout(() => {
      setPreviewLoading(true);
      setPreviewError(null);
      previewFollowUpLoan({
        ngo_id: source.ngoId,
        source_station: source.station,
        target_station: targetStation || '',
        target_fro_worker_id: froId || '',
        scope: 'BOTH',
        buckets: buckets.join(','),
        overdue: includeOverdue ? '1' : '0',
        selection: 'ALL_OPEN',
        count: '',
      })
        .then(p => { if (alive) setPreview(p); })
        .catch(e => { if (alive) { setPreview(null); setPreviewError(e?.message || 'Preview failed'); } })
        .finally(() => { if (alive) setPreviewLoading(false); });
    }, 350);
    return () => { alive = false; clearTimeout(timer); };
  }, [source.ngoId, source.station, targetStation, froId, buckets, includeOverdue]);

  function toggleChip(key) {
    if (key === 'overdue') {
      setIncludeOverdue(v => !v);
      return;
    }
    setBuckets(prev => (prev.includes(key) ? prev.filter(b => b !== key) : [...prev, key]));
  }

  const windowError = (() => {
    if (!startsLocal || !expiresLocal) return 'Start and expiry are both required';
    const startIso = toIso(startsLocal);
    const expiryIso = toIso(expiresLocal);
    if (!startIso || !expiryIso) return 'Invalid date';
    if (new Date(expiryIso) <= new Date(startIso)) return 'Expiry must be after the start time';
    if (new Date(expiryIso).getTime() <= Date.now()) return 'Expiry must be in the future';
    if (new Date(expiryIso).getTime() - new Date(startIso).getTime() > 30 * 24 * 3600000) {
      return 'A loan window cannot exceed 30 days';
    }
    return null;
  })();

  const blockers = (preview?.conflicts || []).filter(c => c.severity !== 'warning');
  const warnings = (preview?.conflicts || []).filter(c => c.severity === 'warning');
  const selectedCount = preview?.selected_count || 0;
  const nothingPicked = buckets.length === 0 && !includeOverdue;
  const canSubmit = !!targetStation && !!froId && !windowError && !blockers.length
    && selectedCount > 0 && !submitting;

  const selectedFro = froOptions.find(w => String(w.id) === String(froId)) || null;

  async function downloadExcel() {
    setError(null);
    if (nothingPicked) return setError('Pick what to lend first');
    setExporting(true);
    try {
      const p = await previewFollowUpLoan({
        ngo_id: source.ngoId,
        source_station: source.station,
        target_station: targetStation || '',
        target_fro_worker_id: froId || '',
        scope: 'BOTH',
        buckets: buckets.join(','),
        overdue: includeOverdue ? '1' : '0',
        selection: 'ALL_OPEN',
        count: '',
        include_items: '1',
      });
      const rows = (p.items || []).map(r => ({ ...r, station: source.station }));
      if (rows.length === 0) return setError('Nothing to export for this selection');
      exportLoanLeadsXlsx(rows, `followups-${source.station}-${new Date().toISOString().slice(0, 10)}.xlsx`);
    } catch (e) {
      setError(e?.message || 'Could not build the Excel file');
    } finally {
      setExporting(false);
    }
  }

  async function submit() {
    setError(null);
    if (!froId || !targetStation) return setError('Select the receiving FRO');
    if (nothingPicked) return setError('Pick what to lend — follow up, promise, callback or overdue');
    if (windowError) return setError(windowError);
    if (!selectedCount) return setError('No open follow-up, promise or callback leads match this selection');

    setSubmitting(true);
    try {
      const payload = await createFollowUpLoan({
        ngo_id: source.ngoId,
        source_station: source.station,
        target_station: targetStation,
        target_fro_worker_id: froId,
        scope: 'BOTH',
        buckets: buckets.join(','),
        overdue: includeOverdue ? '1' : '0',
        selection: 'ALL_OPEN',
        count: null,
        starts_at: toIso(startsLocal),
        expires_at: toIso(expiresLocal),
        reason_code: 'WORKLOAD_SUPPORT',
        reason_note: null,
      });
      setResult(payload);
      onCreated?.(payload);
    } catch (e) {
      setError(e?.message || 'Could not create the loan');
    } finally {
      setSubmitting(false);
    }
  }

  if (result) {
    const loan = result.loan || {};
    const froName = selectedFro?.name || 'the receiving FRO';
    return (
      <div className="modal-overlay" onClick={onClose}>
        <div className="modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 520, width: '100%', borderRadius: 16, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
          <div className="modal-head" style={{ padding: '16px 20px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
              <span style={{ width: 36, height: 36, borderRadius: '50%', background: 'var(--ufs-variant, #eff6ff)', color: 'var(--ufs-primary, #1d4ed8)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <CheckCircle2 size={18} />
              </span>
              <div style={{ minWidth: 0 }}>
                <h3 style={{ margin: 0 }}>Leads lent</h3>
                <div className="nga-modal-sub">
                  The receiving FRO can work these leads until the window ends.
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="nga-modal-close"
            ><X size={18} /></button>
          </div>

          <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div style={{ border: '1px solid #bbf7d0', background: '#ecfdf5', borderRadius: 12, padding: '10px 12px', minWidth: 0 }}>
                <div style={{ fontSize: 9.5, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '.06em', color: '#047857' }}>Leads lent</div>
                <div style={{ fontSize: 24, fontWeight: 800, color: '#065f46', lineHeight: 1.1, fontVariantNumeric: 'tabular-nums' }}>
                  {Number(result.lent || 0).toLocaleString('en-IN')}
                </div>
                <div style={{ fontSize: 10.5, color: '#047857', marginTop: 2 }}>follow-up / promise / callback</div>
              </div>
              <div style={{ border: '1px solid var(--line, #e5e7eb)', background: '#fff', borderRadius: 12, padding: '10px 12px', minWidth: 0 }}>
                <div style={{ fontSize: 9.5, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '.06em', color: 'var(--ink-soft)' }}>Visible until</div>
                <div style={{ fontSize: 13.5, fontWeight: 800, color: 'var(--ink)', marginTop: 4, lineHeight: 1.3 }}>
                  {fmt(loan.expires_at)}
                </div>
                <div style={{ fontSize: 10.5, color: 'var(--ink-soft)', marginTop: 2 }}>IST · then it returns automatically</div>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 10, border: '1px solid var(--line, #e5e7eb)', borderRadius: 12, padding: '10px 12px', background: '#f8fafc', minWidth: 0 }}>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontSize: 9.5, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '.06em', color: 'var(--ink-soft)' }}>From</div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginTop: 2 }}>
                  <span style={{ fontSize: 13.5, fontWeight: 800 }}>{source.station}</span>
                  {source.ngoName && (
                    <span style={ngoBadgeStyle}>{source.ngoName}</span>
                  )}
                </div>
                <div style={{ fontSize: 10.5, color: 'var(--ink-soft)', marginTop: 1 }}>Owner: {source.permanentFroName || 'source FRO'}</div>
              </div>
              <ArrowRightLeft size={15} color="#0284c7" style={{ flexShrink: 0 }} />
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontSize: 9.5, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '.06em', color: 'var(--ink-soft)' }}>To</div>
                <div style={{ fontSize: 13.5, fontWeight: 800, marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{froName}</div>
                <div style={{ fontSize: 10.5, color: 'var(--ink-soft)', marginTop: 1 }}>Station {targetStation}</div>
              </div>
            </div>

            <div style={{ fontSize: 11.5, color: 'var(--ink-soft)', lineHeight: 1.5 }}>
              Ownership did not change — {source.permanentFroName || 'the source FRO'} still owns these leads.
              Calls made during the window are credited to the receiving FRO.
            </div>
          </div>

          <div className="modal-foot" style={{ flexShrink: 0, display: 'flex', justifyContent: 'flex-end', gap: 8, padding: '14px 20px', borderTop: '1px solid var(--ufs-line, #e2e8f0)', background: '#fff' }}>
            <button type="button" className="nga-btn nga-btn-primary" onClick={onClose}>Done</button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 672, width: '100%', maxHeight: 'calc(100dvh - 40px)', display: 'flex', flexDirection: 'column', overflow: 'hidden', borderRadius: 16 }}>
        <div className="modal-head" style={{ padding: '16px 20px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
            <span style={{ width: 36, height: 36, borderRadius: '50%', background: 'var(--ufs-variant, #eff6ff)', color: 'var(--ufs-primary, #1d4ed8)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <ArrowRightLeft size={18} />
            </span>
            <div style={{ minWidth: 0 }}>
              <h3 style={{ margin: 0 }}>Lend Followups</h3>
              <div className="nga-modal-sub">
                Move the work window to another FRO — ownership never changes.
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="nga-modal-close"
          ><X size={18} /></button>
        </div>

        {/* Source banner — a slim strip under the header so the admin always
            sees which station's follow-ups are being lent out. */}
        <div style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', flexShrink: 0,
          padding: '10px 20px', background: 'var(--ufs-low, #f8fafc)', borderBottom: '1px solid var(--ufs-line, #e2e8f0)',
          fontSize: 12, lineHeight: '18px',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', minWidth: 0 }}>
            <span style={{ ...labelStyle }}>
              Source Station
            </span>
            <span style={{ fontSize: 13, lineHeight: '18px', fontWeight: 600, color: 'var(--ufs-ink, #0f172a)' }}>{source.station}</span>
            {source.ngoName && (
              <span style={ngoBadgeStyle}>
                {source.ngoName}
              </span>
            )}
          </div>
          {source.permanentFroName && (
            <span style={{ fontSize: 12, lineHeight: '18px', color: 'var(--ufs-soft, #475569)' }}>
              Owner: <strong style={{ color: 'var(--ufs-ink, #0f172a)', fontWeight: 700 }}>{source.permanentFroName}</strong>
            </span>
          )}
        </div>

        <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 16, overflowY: 'auto', flex: 1, minHeight: 0 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 16 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <label style={labelStyle}>
                What to Lend
                {previewLoading && !preview && <span style={{ textTransform: 'none', letterSpacing: 0 }}> · counting...</span>}
              </label>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                {BUCKET_CHIPS.map(c => {
                  const on = c.key === 'overdue' ? includeOverdue : buckets.includes(c.key);
                  const count = preview ? preview[c.countKey] : null;
                  return (
                    <button
                      key={c.key}
                      type="button"
                      onClick={() => toggleChip(c.key)}
                      aria-pressed={on}
                      style={{
                        display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, minWidth: 0,
                        padding: '8px 12px', borderRadius: 12, cursor: 'pointer',
                        fontFamily: 'var(--ufs-font, "Plus Jakarta Sans", sans-serif)',
                        border: `1px solid ${on ? 'rgba(29, 78, 216, 0.4)' : 'var(--ufs-line, #e2e8f0)'}`,
                        background: on ? 'rgba(239, 246, 255, 0.6)' : '#ffffff',
                        color: on ? 'var(--ufs-primary, #1d4ed8)' : 'var(--ufs-ink, #0f172a)', textAlign: 'left',
                      }}
                    >
                      <span style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                        <span style={{
                          width: 15, height: 15, borderRadius: 4, flexShrink: 0,
                          border: `1.5px solid ${on ? '#1d4ed8' : '#cbd5e1'}`,
                          background: on ? '#1d4ed8' : '#ffffff', color: '#ffffff',
                          display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                        }}>
                          {on && <Check size={10} strokeWidth={3.5} />}
                        </span>
                        <span style={{ fontSize: 13, lineHeight: '18px', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.label}</span>
                      </span>
                      {count !== null && (
                        <span style={{
                          fontFamily: 'var(--ufs-mono, "DM Mono", monospace)', fontSize: 11, lineHeight: '16px', fontWeight: 500,
                          color: on ? '#1d4ed8' : '#475569', fontVariantNumeric: 'tabular-nums', flexShrink: 0,
                        }}>{count}</span>
                      )}
                    </button>
                  );
                })}
              </div>
              {nothingPicked && (
                <div style={{ fontSize: 11.5, color: '#b45309' }}>Pick at least one category.</div>
              )}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <label style={labelStyle}>Receiving FRO</label>
              <FroSelect
                options={froOptions}
                value={froId}
                onChange={setFroId}
                placeholder={froOptions.length === 0 ? 'No FRO with a station...' : 'Select an FRO...'}
                disabled={froOptions.length === 0}
              />
              {froOptions.length > 0 && (
                <span style={{ fontSize: 12, lineHeight: '18px', color: 'var(--ufs-soft, #475569)' }}>
                  Target station is taken from the FRO.
                </span>
              )}
            </div>
          </div>

          {froOptions.length === 0 && (
            <div style={{ fontSize: 12, lineHeight: '18px', color: '#991b1b', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 12, padding: '8px 12px' }}>
              No other FRO with a station exists under <b>{source.ngoName || 'this NGO'}</b>. Assign another FRO to a station first, then lend again.
            </div>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <span style={labelStyle}>Loan Window</span>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 12 }}>
              <Time12Control compact label="Starts" value={startsLocal} onChange={setStartsLocal} />
              <Time12Control compact label="Expires (Required)" value={expiresLocal} onChange={setExpiresLocal} />
            </div>
          </div>

          {windowError && startsLocal && expiresLocal && (
            <div style={{ fontSize: 12, lineHeight: '18px', color: '#dc2626' }}>{windowError}</div>
          )}

          {preview?.already_loaned > 0 && !blockers.length && !warnings.length && (
            <div style={{ fontSize: 11.5, color: 'var(--ufs-soft, #475569)' }}>
              {preview.already_loaned} lead(s) from this station are already on loan and are skipped.
            </div>
          )}

          {previewError && (
            <div style={{ fontSize: 12, lineHeight: '18px', color: '#dc2626' }}>{previewError}</div>
          )}

          {blockers.map((c, i) => (
            <div key={`b-${i}`} style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 12, lineHeight: '18px', color: '#dc2626' }}>
              <AlertTriangle size={13} /> {c.message}
            </div>
          ))}
          {warnings.map((c, i) => (
            <div key={`w-${i}`} style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 12, lineHeight: '18px', color: '#92400e' }}>
              <AlertTriangle size={13} /> {c.message}
            </div>
          ))}

          {error && (
            <div style={{ fontSize: 12, lineHeight: '18px', color: '#991b1b', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 12, padding: '8px 12px' }}>
              {error}
            </div>
          )}
        </div>

        <div className="modal-foot" style={{ flexShrink: 0, display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '14px 20px', borderTop: '1px solid var(--ufs-line, #e2e8f0)', background: '#fff' }}>
          <button
            type="button"
            className="nga-btn"
            onClick={downloadExcel}
            disabled={exporting || nothingPicked}
            title="Download the donors, mobile numbers and stations that will be lent"
            style={{ padding: '0 14px' }}
          >
            <Download size={16} /> {exporting ? 'Preparing...' : 'Download Excel'}
          </button>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginLeft: 'auto' }}>
            <button type="button" className="nga-btn" onClick={onClose} disabled={submitting}>Cancel</button>
            <button type="button" className="nga-btn nga-btn-primary" onClick={submit} disabled={!canSubmit}>
              {submitting ? 'Lending...' : (selectedCount ? `Lend ${selectedCount} lead${selectedCount === 1 ? '' : 's'}` : 'Lend')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
