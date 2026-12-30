import { useEffect, useMemo, useState } from 'react';
import { X, Clock, CheckCircle2, ShieldCheck, User, MapPin, CalendarClock } from 'lucide-react';
import { validateTemporaryAccess, createTemporaryAccess, extendTemporaryAccess, revokeTemporaryAccess, listTemporaryAccessFroCandidates } from '../api/auth';
import Time12Control from '../components/Time12Control';

// ─── Grant Temporary Access modal ────────────────────────────────────────────
const REASONS = [
  { value: 'STAFF_ABSENCE', label: 'Staff absence' },
  { value: 'WORKLOAD_SUPPORT', label: 'Temporary workload support' },
  { value: 'SPECIAL_ASSIGNMENT', label: 'Special assignment' },
  { value: 'OTHER', label: 'Other (explanation required)' },
];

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

function defaultStart() {
  return toLocalInputValue(new Date());
}

function defaultExpiry() {
  const d = new Date();
  d.setHours(18, 0, 0, 0);
  if (d.getTime() <= Date.now()) d.setDate(d.getDate() + 1);
  return toLocalInputValue(d);
}

function toIso(localValue) {
  if (!localValue) return null;
  const d = new Date(localValue);
  return isNaN(d.getTime()) ? null : d.toISOString();
}

const labelStyle = {
  display: 'block', margin: 0,
  fontFamily: 'var(--ufs-mono, "DM Mono", monospace)',
  fontSize: 11, lineHeight: '16px', fontWeight: 500,
  letterSpacing: '0.04em', textTransform: 'uppercase',
  color: 'var(--ufs-soft, #475569)',
};
const inputStyle = {
  width: '100%', height: 40, padding: '0 12px',
  fontSize: 12, lineHeight: '18px', fontWeight: 400,
  border: '1px solid var(--ufs-line, #e2e8f0)', borderRadius: 12,
  fontFamily: 'var(--ufs-font, "Plus Jakarta Sans", sans-serif)',
  background: 'var(--ufs-low, #f8fafc)', color: 'var(--ufs-ink, #0f172a)',
  outline: 'none', boxSizing: 'border-box',
};

function fmtWindow(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export default function TemporaryAccessModal({ target, existingGrants = [], onClose, onGranted }) {
  const [froId, setFroId] = useState('');
  const [froSearch, setFroSearch] = useState('');
  const [candidates, setCandidates] = useState(null);
  const [candidatesError, setCandidatesError] = useState(false);
  const [startsLocal, setStartsLocal] = useState(defaultStart);
  const [expiresLocal, setExpiresLocal] = useState(defaultExpiry);
  const [froPickerOpen, setFroPickerOpen] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [warnings, setWarnings] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);
  const [result, setResult] = useState(null);
  const [alsoRevoke, setAlsoRevoke] = useState(true);
  const liveExisting = existingGrants.filter(g => g.computed_status === 'ACTIVE' || g.computed_status === 'SCHEDULED');
  const selectedLiveGrant = liveExisting.find(g => g.working_fro_worker_id === froId) || null;
  const otherLiveGrants = liveExisting.filter(g => g.working_fro_worker_id !== froId);
  const isExtendMode = !!selectedLiveGrant;

  // Freeze body scroll.
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, []);

  // Fresh candidates on every open.
  useEffect(() => {
    let alive = true;
    setCandidates(null);
    setCandidatesError(false);
    listTemporaryAccessFroCandidates()
      .then(rows => { if (alive) setCandidates(Array.isArray(rows) ? rows : []); })
      .catch(e => {
        console.error('FRO candidates load failed:', e?.message || e);
        if (alive) { setCandidates([]); setCandidatesError(true); }
      });
    return () => { alive = false; };
  }, []);

  const eligibleFros = useMemo(
    () => (candidates || []).filter(w => {
      const dept = String(w.department || '').toLowerCase().trim();
      const deptOk = dept === 'fro' || dept === 'telecaller' || dept === '';
      const activeOk = w.is_active !== false && w.employment_status !== 'terminated';
      const notPermanent = w.id !== target.permanentFroId;
      return deptOk && activeOk && notPermanent;
    }),
    [candidates, target.permanentFroId],
  );

  const filteredFros = eligibleFros.filter(w =>
    !froSearch
    || String(w.name || '').toLowerCase().includes(froSearch.toLowerCase())
    || String(w.login_id || '').toLowerCase().includes(froSearch.toLowerCase()));

  const selectedFro = eligibleFros.find(w => w.id === froId) || null;

  const startIso = toIso(startsLocal);
  const expiryIso = toIso(expiresLocal);

  const windowError = (() => {
    if (!startsLocal || !expiresLocal) return 'Start and expiry are both required';
    if (!startIso || !expiryIso) return 'Invalid date';
    if (new Date(expiryIso) <= new Date(startIso)) return 'Expiry must be after the start time';
    if (new Date(expiryIso).getTime() <= Date.now()) return 'Expiry must be in the future';
    return null;
  })();

  async function checkConflicts(workerId) {
    if (!workerId) { setWarnings(null); return; }
    try {
      const w = await validateTemporaryAccess({ station: target.station, working_fro_worker_id: workerId, ngo_id: target.ngoId });
      setWarnings(w);
      setAlsoRevoke(true);
    } catch {
      setWarnings(null);
    }
  }

  async function submit() {
    setError(null);
    if (!froId) return setError('Select the FRO who will get temporary access');
    if (windowError) return setError(windowError);
    setSubmitting(true);
    try {
      if (isExtendMode) {
        const payload = await extendTemporaryAccess(selectedLiveGrant.id, {
          expires_at: expiryIso,
          reason: `Extended from grant modal (was ${selectedLiveGrant.expires_at})`,
        });
        setResult({ ...payload, mode: 'extended' });
        onGranted?.(payload);
        return;
      }

      const payload = await createTemporaryAccess({
        ngo_id: target.ngoId,
        station: target.station,
        working_fro_worker_id: froId,
        starts_at: startIso,
        expires_at: expiryIso,
        scope_type: 'STATION_ALL',
        reason_code: 'STAFF_ABSENCE',
        reason_note: null,
        allowed_count: null,
      });
      let revokeFailures = [];
      if (alsoRevoke && otherLiveGrants.length > 0) {
        for (const g of otherLiveGrants) {
          try {
            await revokeTemporaryAccess(g.id, {
              reason: `Reassigned: temporary access to ${target.station} granted to ${selectedFro?.name || 'another FRO'}`,
            });
          } catch (e) {
            revokeFailures.push({ name: g.working_fro_name || 'FRO', error: e?.message || 'failed' });
          }
        }
      }
      setResult({ ...payload, mode: 'created', revoked: alsoRevoke ? otherLiveGrants : [], revokeFailures });
      onGranted?.(payload);
    } catch (e) {
      const body = e?.data || {};
      if (body.code === 'DUPLICATE_GRANT') {
        setError('An active temporary grant already exists for this FRO and station. Re-select the FRO to extend their existing grant instead.');
      } else if (body.code === 'SCOPE_CONFLICT') {
        setError(e?.message || body.message || 'Scope conflict — revoke existing grants first.');
      } else {
        setError(e?.message || body.message || 'Failed to create grant');
      }
    } finally {
      setSubmitting(false);
    }
  }

  if (result) {
    const a = result.assignment || {};
    const extended = result.mode === 'extended';
    const revokedList = result.revoked || [];
    const revokeFailures = result.revokeFailures || [];
    // Readable IST timestamp ("11 Nov 2026, 7:00 pm") instead of the browser's
    // default "11/11/2026, 7:00:00 pm" that was hard to scan.
    const expiresLabel = a.expires_at
      ? new Date(a.expires_at).toLocaleString('en-IN', {
        timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric',
        hour: 'numeric', minute: '2-digit', hour12: true,
      })
      : '—';
    const detailRows = [
      { Icon: User, label: 'Temporary FRO', value: selectedFro?.name || '—' },
      { Icon: MapPin, label: 'Station', value: target.station },
      { Icon: CalendarClock, label: 'Valid until', value: expiresLabel === '—' ? '—' : `${expiresLabel} IST` },
    ];

    return (
      <div className="modal-overlay" onClick={onClose}>
        <div
          className="modal"
          onClick={e => e.stopPropagation()}
          style={{ maxWidth: 460, width: '100%', maxHeight: '90vh', overflowY: 'auto', borderRadius: 16 }}
        >
          <div className="modal-head" style={{ padding: '16px 20px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <span style={{ width: 36, height: 36, borderRadius: '50%', background: 'var(--ufs-variant, #eff6ff)', color: 'var(--ufs-primary, #1d4ed8)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <CheckCircle2 size={18} />
              </span>
              <div>
                <h3 style={{ margin: 0 }}>{extended ? 'Access extended' : 'Temporary access granted'}</h3>
                <div className="nga-modal-sub">Temporary access updates take effect right away.</div>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="nga-modal-close"
            >
              <X size={18} />
            </button>
          </div>

          <div style={{ padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: 14 }}>
            {/* Summary */}
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10, background: '#ecfdf5', border: '1px solid #a7f3d0', borderRadius: 10, padding: '12px 14px' }}>
              <span style={{ width: 32, height: 32, borderRadius: '50%', background: '#d1fae5', color: '#047857', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <CheckCircle2 size={18} />
              </span>
              <div style={{ flex: 1, minWidth: 0, fontSize: 13, color: '#065f46', lineHeight: 1.5 }}>
                <b>{selectedFro?.name || 'The FRO'}</b> can now work on <b>{target.station}</b> donors.
                <div style={{ fontSize: 11.5, marginTop: 2, color: '#047857' }}>
                  {extended ? 'Existing grant extended — no new grant was created.' : 'Temporary access is active.'}
                </div>
              </div>
              <span style={{ flexShrink: 0, fontSize: 9.5, fontWeight: 800, letterSpacing: '.06em', textTransform: 'uppercase', padding: '3px 8px', borderRadius: 999, background: '#d1fae5', color: '#047857', border: '1px solid #6ee7b7', marginTop: 2 }}>
                Active
              </span>
            </div>

            {/* Grant details */}
            <div style={{ border: '1px solid var(--line, #e5e7eb)', borderRadius: 10, overflow: 'hidden' }}>
              <div style={{ padding: '9px 14px', background: '#f8fafc', fontSize: 10, fontWeight: 700, letterSpacing: '.06em', textTransform: 'uppercase', color: 'var(--ink-soft)' }}>
                Grant details
              </div>
              {detailRows.map(({ Icon, label, value }, i) => (
                <div key={label} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', borderTop: `1px solid ${i === 0 ? 'var(--line, #e5e7eb)' : '#f1f5f9'}` }}>
                  <span style={{ display: 'inline-flex', color: 'var(--ink-soft)' }}><Icon size={14} /></span>
                  <span style={{ fontSize: 11.5, color: 'var(--ink-soft)', minWidth: 96 }}>{label}</span>
                  <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--ink)', marginLeft: 'auto', textAlign: 'right', wordBreak: 'break-word' }}>{value}</span>
                </div>
              ))}
            </div>

            {/* Ownership note */}
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 9, background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 9, padding: '11px 12px' }}>
              <ShieldCheck size={16} style={{ color: '#475569', flexShrink: 0, marginTop: 1 }} />
              <div style={{ fontSize: 12, color: '#334155', lineHeight: 1.55 }}>
                <b>Ownership unchanged.</b> {target.permanentFroName || 'The permanent FRO'} remains the permanent FRO of {target.station}. Donor records, receipts and history were not moved or copied.
              </div>
            </div>

            {revokedList.length > 0 && (
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: 9, background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 9, padding: '11px 12px', fontSize: 12, color: '#92400e', lineHeight: 1.5 }}>
                <Clock size={15} style={{ flexShrink: 0, marginTop: 1 }} />
                <div>
                  Revoked in the same step: <b>{revokedList.map(g => g.working_fro_name || 'FRO').join(', ')}</b>.
                  They lose {target.station} on their next request; completed work stays untouched.
                </div>
              </div>
            )}

            {revokeFailures.length > 0 && (
              <div style={{ background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 9, padding: '11px 12px', fontSize: 12, color: '#991b1b', lineHeight: 1.5 }}>
                Could not auto-revoke: <b>{revokeFailures.map(f => f.name).join(', ')}</b> — revoke them from the station row's ✕ button or the Temporary Access page.
              </div>
            )}
          </div>

          <div className="modal-foot" style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, padding: '14px 20px', borderTop: '1px solid var(--ufs-line, #e2e8f0)', background: '#fff' }}>
            <button type="button" className="nga-btn nga-btn-primary" onClick={onClose}>Done</button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal"
        onClick={e => e.stopPropagation()}
        style={{ maxWidth: 672, width: '100%', maxHeight: '90vh', display: 'flex', flexDirection: 'column', overflow: 'hidden', borderRadius: 16 }}
      >
        <div className="modal-head" style={{ padding: '16px 20px', flexShrink: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
            <span style={{ width: 36, height: 36, borderRadius: '50%', background: 'var(--ufs-variant, #eff6ff)', color: 'var(--ufs-primary, #1d4ed8)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <Clock size={18} />
            </span>
            <div style={{ minWidth: 0 }}>
              <h3 style={{ margin: 0 }}>Grant temporary access</h3>
              <div className="nga-modal-sub">
                Give another FRO this station — ownership stays with the permanent FRO.
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="nga-modal-close"
          >
            <X size={18} />
          </button>
        </div>

        <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 16, overflowY: 'auto', flex: 1, minHeight: 0 }}>
          {/* ── Working FRO picker ── */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <label style={labelStyle}>Working FRO</label>
            <div style={{ position: 'relative' }}>
              <input
                style={inputStyle}
                value={froSearch || (selectedFro ? selectedFro.name : '')}
                onChange={e => { setFroSearch(e.target.value); setFroPickerOpen(true); setFroId(''); setWarnings(null); }}
                onFocus={() => setFroPickerOpen(true)}
                onBlur={() => { setTimeout(() => setFroPickerOpen(false), 150); if (froId) checkConflicts(froId); }}
                placeholder="Search FRO by name or login id..."
              />
              {froPickerOpen && (
                <div style={{ position: 'absolute', top: '100%', left: 0, right: 0, background: '#fff', border: '1px solid var(--ufs-line, #e2e8f0)', borderRadius: 12, boxShadow: '0 10px 15px -3px rgba(0,0,0,.1), 0 4px 6px -4px rgba(0,0,0,.1)', zIndex: 320, marginTop: 4, maxHeight: 200, overflowY: 'auto' }}>
                  {candidates === null && (
                    <div style={{ padding: 10, fontSize: 12, color: 'var(--ufs-soft, #475569)', textAlign: 'center' }}>
                      Loading FROs...
                    </div>
                  )}
                  {candidates !== null && candidatesError && (
                    <div style={{ padding: 10, fontSize: 12, color: '#991b1b', textAlign: 'center' }}>
                      Couldn&apos;t load the FRO list — close and reopen to retry.
                    </div>
                  )}
                  {candidates !== null && !candidatesError && filteredFros.map(w => (
                    <div
                      key={w.id}
                      onMouseDown={() => {
                        setFroId(w.id); setFroSearch(''); setFroPickerOpen(false);
                        setConfirmed(false); checkConflicts(w.id);
                      }}
                      style={{ padding: '8px 12px', fontSize: 12, lineHeight: '18px', cursor: 'pointer', display: 'flex', justifyContent: 'space-between', gap: 8, color: 'var(--ufs-ink, #0f172a)' }}
                      onMouseEnter={e => e.currentTarget.style.background = 'var(--ufs-low, #f8fafc)'}
                      onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                    >
                      <span>{w.name}</span>
                      <span style={{ color: 'var(--ufs-soft, #475569)', fontSize: 11, fontFamily: 'var(--ufs-mono, monospace)' }}>{w.login_id || ''}</span>
                    </div>
                  ))}
                  {candidates !== null && !candidatesError && filteredFros.length === 0 && (
                    <div style={{ padding: 10, fontSize: 12, lineHeight: '18px', color: 'var(--ufs-soft, #475569)', textAlign: 'center' }}>
                      No eligible FROs match — workers must be active, non-test FROs of your NGO(s); terminated workers and the permanent FRO are excluded
                    </div>
                  )}
                </div>
              )}
            </div>
            <div style={{ border: '1px solid var(--ufs-line, #e2e8f0)', borderRadius: 12, background: 'rgba(248, 250, 252, 0.7)', padding: '8px 12px', fontSize: 12, lineHeight: '18px', color: 'var(--ufs-soft, #475569)' }}>
              Full station access — normal donors and the station&apos;s monthly allocation queue.
            </div>
          </div>

          {/* ── Duplicate / overlap warnings ── */}
          {warnings?.duplicate && !isExtendMode && (
            <div style={{ fontSize: 12, lineHeight: '18px', color: '#991b1b', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 12, padding: '8px 12px' }}>
              This FRO already has an active grant for {target.station} (expires{' '}
              {new Date(warnings.duplicate.expires_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST).
              Saving will extend that grant instead of creating a new one.
            </div>
          )}
          {isExtendMode && (
            <div style={{ fontSize: 12, lineHeight: '18px', color: '#1e40af', background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: 12, padding: '8px 12px' }}>
              <b>Extending existing grant:</b> {selectedLiveGrant.working_fro_name || 'This FRO'} already has temporary access
              to {target.station} until {new Date(selectedLiveGrant.expires_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST —
              saving pushes the expiry to the time below. No new grant is created.
            </div>
          )}
          {warnings?.conflicts?.length > 0 && !isExtendMode && (
            <div style={{ fontSize: 12, lineHeight: '18px', color: '#92400e', background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 12, padding: '8px 12px' }}>
              {warnings.conflicts.length} other FRO(s) already hold temporary access to this station — overlapping access can duplicate work.
            </div>
          )}

          {/* ── Reassignment: revoke the other FROs' grants in the same step ── */}
          {!isExtendMode && otherLiveGrants.length > 0 && (
            <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 12, lineHeight: '18px', background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 12, padding: '10px 12px', cursor: 'pointer' }}>
              <input type="checkbox" checked={alsoRevoke} onChange={e => setAlsoRevoke(e.target.checked)} style={{ marginTop: 2 }} />
              <span>
                Also revoke the current temporary access of{' '}
                <b>{otherLiveGrants.map(g => g.working_fro_name || 'FRO').join(', ')}</b> on {target.station} —
                reassigning the station's temporary work to <b>{selectedFro?.name || 'the newly selected FRO'}</b>.
                <br />
                <span style={{ color: 'var(--ufs-soft, #475569)', fontSize: 11.5 }}>Completed work (calls, donations, receipts) stays untouched.</span>
              </span>
            </label>
          )}

          {/* Duration — the two clocks sit in equal cards so the dates, dials
              and time controls line up instead of floating at different heights. */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <span style={labelStyle}>Duration</span>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 12 }}>
              {!isExtendMode && <Time12Control label="Starts" value={startsLocal} onChange={setStartsLocal} />}
              <Time12Control label={isExtendMode ? 'New expiry (required)' : 'Expires (Required)'} value={expiresLocal} onChange={setExpiresLocal} />
            </div>
          </div>
          {windowError && startsLocal && expiresLocal && (
            <div style={{ fontSize: 12, lineHeight: '18px', color: '#dc2626' }}>{windowError}</div>
          )}

          {error && (
            <div style={{ fontSize: 12, lineHeight: '18px', color: '#991b1b', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 12, padding: '8px 12px' }}>
              {error}
            </div>
          )}
        </div>

        <div className="modal-foot" style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', padding: '14px 20px', borderTop: '1px solid var(--ufs-line, #e2e8f0)', background: '#fff', flexShrink: 0 }}>
          <button type="button" className="nga-btn" onClick={onClose}>Cancel</button>
          <button
            type="button"
            className="nga-btn nga-btn-primary"
            disabled={submitting || !!windowError}
            onClick={submit}
          >
            {submitting ? (isExtendMode ? 'Extending...' : 'Granting...') : (isExtendMode ? 'Extend access' : 'Grant temporary access')}
          </button>
        </div>
      </div>
    </div>
  );
}