import { useEffect, useRef, useState } from 'react';
import { Check } from 'lucide-react';

// ─── FroSelect ───────────────────────────────────────────────────────────────
// Shared FRO picker for the lead-loan modals. Same interaction as the
// station-management assignment picker: a trigger plus a searchable,
// height-capped list. A native <select> opened the OS list all the way down the
// screen, which is what the admin asked to avoid.

const triggerStyle = {
  width: '100%', height: 40, padding: '0 32px 0 12px',
  fontSize: 12, lineHeight: '18px', fontWeight: 400,
  border: '1px solid var(--ufs-line, #e2e8f0)', borderRadius: 12,
  fontFamily: 'var(--ufs-font, "Plus Jakarta Sans", sans-serif)',
  background: 'var(--ufs-low, #f8fafc)', outline: 'none',
  position: 'relative', boxSizing: 'border-box',
};

export default function FroSelect({ options = [], value, onChange, placeholder, disabled }) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [dropUp, setDropUp] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) { setSearch(''); return; }
    if (ref.current) {
      const rect = ref.current.getBoundingClientRect();
      setDropUp(window.innerHeight - rect.bottom < 280);
    }
    const handler = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);

  const selected = options.find(w => String(w.id) === String(value));
  const filtered = options.filter(w => {
    if (!search) return true;
    const needle = search.toLowerCase();
    return String(w.name || '').toLowerCase().includes(needle)
      || String(w.login_id || '').toLowerCase().includes(needle);
  });

  return (
    <div ref={ref} style={{ position: 'relative', minWidth: 0 }}>
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen(v => !v)}
        style={{
          ...triggerStyle, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6,
          cursor: disabled ? 'not-allowed' : 'pointer', textAlign: 'left',
          color: selected ? 'var(--ufs-ink, #0f172a)' : 'var(--ufs-soft, #475569)', opacity: disabled ? 0.6 : 1,
        }}
      >
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {selected ? selected.name : (placeholder || 'Select...')}
        </span>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
          aria-hidden="true"
          style={{
            position: 'absolute', right: 10, top: '50%',
            transform: `translateY(-50%)${open ? ' rotate(180deg)' : ''}`,
            transition: 'transform .15s', flexShrink: 0, color: 'var(--ufs-soft, #475569)', pointerEvents: 'none',
          }}>
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </button>

      {open && !disabled && (
        <div style={{
          position: 'absolute', left: 0, right: 0, background: '#ffffff', borderRadius: 12,
          border: '1px solid var(--ufs-line, #e2e8f0)',
          boxShadow: '0 10px 15px -3px rgba(0,0,0,.1), 0 4px 6px -4px rgba(0,0,0,.1)',
          zIndex: 300, overflow: 'hidden',
          ...(dropUp ? { bottom: '100%', marginBottom: 4 } : { top: '100%', marginTop: 4 }),
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '8px 12px', borderBottom: '1px solid var(--ufs-line, #e2e8f0)' }}>
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="var(--ufs-soft, #475569)" strokeWidth="2">
              <circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
            <input
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search FRO..."
              autoFocus
              style={{
                flex: 1, border: 'none', outline: 'none', fontSize: 12, lineHeight: '18px',
                fontFamily: 'var(--ufs-font, inherit)', background: 'transparent',
                color: 'var(--ufs-ink, #0f172a)',
              }}
            />
          </div>
          <div style={{ maxHeight: 190, overflowY: 'auto', overscrollBehavior: 'contain' }}>
            <div
              onClick={() => { onChange(''); setOpen(false); }}
              style={{ padding: '8px 12px', fontSize: 12, cursor: 'pointer', color: 'var(--ufs-soft, #475569)', borderBottom: '1px solid var(--ufs-line, #e2e8f0)' }}
            >
              — Select an FRO —
            </div>
            {filtered.map(w => {
              const active = String(w.id) === String(value);
              return (
                <div
                  key={w.id}
                  onClick={() => { onChange(w.id); setOpen(false); }}
                  style={{
                    padding: '8px 12px', fontSize: 12, lineHeight: '18px', cursor: 'pointer',
                    display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6,
                    background: active ? '#eff6ff' : 'transparent',
                    color: active ? '#1d4ed8' : 'var(--ufs-ink, #0f172a)',
                    fontWeight: active ? 600 : 500,
                  }}
                  onMouseEnter={e => { e.currentTarget.style.background = active ? '#eff6ff' : '#f8fafc'; }}
                  onMouseLeave={e => { e.currentTarget.style.background = active ? '#eff6ff' : 'transparent'; }}
                >
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{w.name}</span>
                  {active && <Check size={13} strokeWidth={3} />}
                </div>
              );
            })}
            {filtered.length === 0 && (
              <div style={{ padding: 10, fontSize: 12, color: 'var(--ufs-soft, #475569)', textAlign: 'center' }}>No FROs match</div>
            )}
          </div>
          <div style={{
            padding: '6px 12px', borderTop: '1px solid var(--ufs-line, #e2e8f0)',
            fontFamily: 'var(--ufs-mono, monospace)', fontSize: 10, color: 'var(--ufs-soft, #475569)', textAlign: 'right',
          }}>
            {filtered.length} of {options.length}
          </div>
        </div>
      )}
    </div>
  );
}
