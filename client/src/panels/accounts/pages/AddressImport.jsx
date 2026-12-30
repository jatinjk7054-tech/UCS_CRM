import { useState, useRef, useEffect, useMemo, useCallback } from 'react'
import * as XLSX from 'xlsx'
import { X, Pencil, Check, Search, ReceiptText, User } from 'lucide-react'
import { apiGet, apiPost, apiPatch } from '../api/auth'
import DonorTabs from '../components/DonorTabs'
import ReceiptEditModal from '../components/ReceiptEditModal'

const COLUMNS = [
  { key: 'mobile_number', label: 'Mobile No.', required: true, aliases: ['mobile no', 'mobileno', 'mobile number', 'mobile', 'phone no', 'phone', 'contact no', 'contact number', 'contact', 'mob no', 'mo no'] },
  { key: 'name', label: 'Donor Name', required: false, aliases: ['donor name', 'donorname', 'name of donor', 'name', 'donor'] },
  { key: 'address_1', label: 'Address-1', required: false, aliases: ['address 1', 'address1', 'address-1', 'add 1', 'add1', 'add-1', 'address line 1', 'address'] },
  { key: 'address_2', label: 'Address-2', required: false, aliases: ['address 2', 'address2', 'address-2', 'add 2', 'add2', 'add-2', 'address line 2'] },
  { key: 'pan_number', label: 'PAN No.', required: false, aliases: ['pan no', 'panno', 'pan number', 'pancard no', 'pan card', 'pan'] },
  { key: 'email', label: 'Mail Id', required: false, aliases: ['mail id', 'mailid', 'email id', 'emailid', 'e mail', 'e-mail', 'email', 'mail'] },
]

const normHeader = (h) => String(h).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

const matchColumns = (headers) => {
  const map = {}
  const normalized = headers.map(h => ({ raw: h, n: normHeader(h) }))
  for (const col of COLUMNS) {
    let hit = normalized.find(h => col.aliases.includes(h.n))
    if (!hit) {
      const sorted = [...col.aliases].sort((a, b) => b.length - a.length)
      for (const alias of sorted) {
        hit = normalized.find(h => h.n.includes(alias))
        if (hit) break
      }
    }
    if (hit) map[col.key] = hit.raw
  }
  return map
}

const STATUS_LABELS = {
  updated: 'Updated',
  complete: 'Already Complete',
  created: 'New Donor Created',
  created_no_data: 'Created (Mobile Only)',
  not_found: 'Not Found in DB',
  no_mobile: 'Skipped - No Mobile',
  duplicate: 'Duplicate in File',
}

const STATUS_STYLES = {
  updated: { background: '#dcfce7', color: '#15803d' },
  complete: { background: '#e5e7eb', color: '#374151' },
  created: { background: '#dbeafe', color: '#1d4ed8' },
  created_no_data: { background: '#dbeafe', color: '#1d4ed8' },
  not_found: { background: '#fef3c7', color: '#b45309' },
  no_mobile: { background: '#fee2e2', color: '#b91c1c' },
  duplicate: { background: '#fee2e2', color: '#b91c1c' },
}

const Chip = ({ value, label, color }) => (
  <div className="stat-card" style={{ padding: '10px 14px' }}>
    <div className="stat-info">
      <div className="stat-num" style={{ color, fontSize: 20 }}>{value}</div>
      <div className="stat-lbl">{label}</div>
    </div>
  </div>
)

const na = (v) => {
  const s = String(v ?? '').trim()
  return (!s || s === '-' || s === '—') ? 'NA' : s
}

const PAN_JUNK_RE = /^(na|n\/a|n\.a\.?|null|none|nil|not\s*available|-+|—|\?|0)$/i
const panDisplay = (v) => {
  const s = String(v ?? '').trim()
  return (!s || PAN_JUNK_RE.test(s)) ? '' : s
}

const currency = (n) => {
  if (n == null || isNaN(n)) return '\u20B90'
  return '\u20B9' + Number(n).toLocaleString('en-IN', { maximumFractionDigits: 0 })
}

const fmtDate = (d) => d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : 'NA'

const NGO_TONES = [
  { bg: '#eff6ff', fg: '#1e40af', dot: '#1d4ed8' },
  { bg: '#F6EAD0', fg: '#7a5a17', dot: '#C08A2E' },
  { bg: '#F4E4DA', fg: '#8a4626', dot: '#B5603A' },
  { bg: '#E3ECF3', fg: '#33566e', dot: '#48789b' },
  { bg: '#EDE7F1', fg: '#5d4370', dot: '#825aa0' },
]
const ngoTone = (id) => {
  let h = 0
  const s = String(id ?? '')
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0
  return NGO_TONES[h % NGO_TONES.length]
}

const NGO_CODE_KEYS = new Set(['bsct', 'aflf', 'mann', 'manncare', 'ashray', 'beingsevak'])
const ngoLabel = (v) => {
  const s = String(v ?? '').trim()
  if (!s) return ''
  return NGO_CODE_KEYS.has(s.toLowerCase()) ? s.toUpperCase() : s
}

const NgoBadge = ({ name }) => {
  if (!name) return <span style={{ color: 'var(--ink-soft)' }}>NA</span>
  const tone = ngoTone(name)
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, background: tone.bg, color: tone.fg, borderRadius: 999, padding: '3px 9px', fontSize: 11, fontWeight: 700, whiteSpace: 'nowrap' }}>
      <span style={{ width: 6, height: 6, borderRadius: '50%', background: tone.dot }} />
      {ngoLabel(name)}
    </span>
  )
}

const fieldStyle = {
  width: '100%', boxSizing: 'border-box', padding: '9px 10px', borderRadius: 9,
  border: '1px solid var(--line, #d1d5db)', fontSize: 12.5, fontFamily: 'inherit',
  background: '#fff', outline: 'none', color: 'var(--ink)',
}

const DONOR_EDIT_FIELDS = [
  { key: 'name', label: 'Donor Name', span: 2 },
  { key: 'address_1', label: 'Address-1', span: 2, textarea: true },
  { key: 'address_2', label: 'Address-2', span: 2, textarea: true },
  { key: 'pan_number', label: 'PAN No.' },
  { key: 'email', label: 'Mail Id' },
]

// ─── Donor details + receipts modal ────────────────────────────────────────
function DonorDataModal({ row, onClose, onChanged }) {
  const [detail, setDetail] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState(false)
  const [form, setForm] = useState({})
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [editReceipt, setEditReceipt] = useState(null)
  const [flash, setFlash] = useState('')
  // Changes held while the user picks which identity they belong to.
  const [pendingChanges, setPendingChanges] = useState(null)
  const [activeIdentityKey, setActiveIdentityKey] = useState('')
  // This row's NGO or every NGO the donor has given in.
  const [scope, setScope] = useState(row.ngo ? 'ngo' : 'all')
  const loadSeq = useRef(0)

  const load = useCallback(() => {
    const seq = ++loadSeq.current
    setLoading(true)
    setError('')
    const params = new URLSearchParams()
    if (scope === 'ngo' && row.ngo) params.set('ngo', row.ngo)
    apiGet(`/accounts/donor-data/${encodeURIComponent(row.mobile)}?${params.toString()}`)
      .then(res => { if (seq === loadSeq.current) setDetail(res) })
      .catch(err => { if (seq === loadSeq.current) setError(err.message || 'Could not load donor') })
      .finally(() => { if (seq === loadSeq.current) setLoading(false) })
  }, [row.mobile, row.ngo, scope])

  useEffect(() => { load() }, [load])

  useEffect(() => {
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = '' }
  }, [])

  useEffect(() => {
    if (!flash) return
    const t = setTimeout(() => setFlash(''), 2500)
    return () => clearTimeout(t)
  }, [flash])

  const profile = detail?.profile || null
  const receipts = detail?.receipts || []
  const summary = detail?.summary || {}
  const identities = detail?.identities || []
  const addresses = detail?.addresses || []
  // "This NGO" also scopes the profile list and the save target: editing from a
  // BSCT row must not touch AFLF/MANN receipts. "All NGOs" is the explicit
  // opt-in for a cross-NGO change.
  const scopedIdentities = (row.ngo && scope === 'ngo')
    ? identities.filter(i => Array.isArray(i.ngos)
      && i.ngos.some(n => String(n).toLowerCase() === String(row.ngo).toLowerCase()))
    : identities
  const displayIdentities = scopedIdentities.length > 0 ? scopedIdentities : identities
  const activeIdentity = displayIdentities.find(i => i.key === activeIdentityKey)
    || displayIdentities.find(i => i.is_primary)
    || displayIdentities[0]
    || null

  // A secondary identity must never inherit the primary donor's PAN/address as
  // a starting value, otherwise saving it would copy the husband's PAN onto the
  // wife's receipt.
  const secondaryIdentity = !!activeIdentity && !activeIdentity.is_primary
  const display = {
    name: secondaryIdentity ? (activeIdentity.name || '') : (activeIdentity?.name || profile?.name || row.name || ''),
    mobile: profile?.mobile_number || row.mobile || '',
    address_1: secondaryIdentity
      ? (activeIdentity.address_1 || '')
      : (profile?.address_1 || activeIdentity?.address_1 || row.address_1 || ''),
    address_2: secondaryIdentity
      ? (activeIdentity.address_2 || '')
      : (profile?.address_2 || activeIdentity?.address_2 || row.address_2 || ''),
    pan_number: secondaryIdentity
      ? panDisplay(activeIdentity.pan_number)
      : panDisplay(profile?.pan_number || activeIdentity?.pan_number || row.pan_number || ''),
    email: secondaryIdentity
      ? (activeIdentity.email || '')
      : (profile?.email || activeIdentity?.email || row.email || ''),
  }

  const startEdit = () => {
    setForm({
      name: display.name || '',
      address_1: display.address_1 || '',
      address_2: display.address_2 || '',
      pan_number: display.pan_number || '',
      email: display.email || '',
    })
    setSaveError('')
    setPendingChanges(null)
    setEditing(true)
  }

  const applyChanges = async (changes, identity) => {
    if (saving) return
    // Save can be pressed without touching a field. The profile prompt still
    // appears (that is the point of the flow), but there is nothing to write.
    if (Object.keys(changes || {}).length === 0) {
      setEditing(false)
      setPendingChanges(null)
      setSaveError('')
      setFlash('No changes to save')
      return
    }
    setSaving(true)
    setSaveError('')
    try {
      const body = {
        changes,
        apply_to: identity ? 'identity' : 'all',
        // Default saves are scoped to the NGO this row was opened from. Only
        // the explicit "All NGOs" view opts into a cross-NGO write.
        ngo: scope === 'ngo' ? (row.ngo || '') : '',
      }
      if (identity) body.match = { name: identity.name || '', pan_number: identity.pan_number || '' }
      const res = await apiPatch(`/accounts/donor-data/${encodeURIComponent(row.mobile)}/identity`, body)
      const count = Number(res?.updated_receipts) || 0
      setEditing(false)
      setPendingChanges(null)
      setFlash(`${count} receipt${count === 1 ? '' : 's'} updated`)
      load()
      onChanged?.()
    } catch (err) {
      setSaveError(err.message || 'Unable to update donor')
    } finally {
      setSaving(false)
    }
  }

  const saveEdit = async (e) => {
    e?.preventDefault?.()
    if (saving) return
    const changes = {}
    for (const { key } of DONOR_EDIT_FIELDS) {
      if (String(form[key] ?? '').trim() !== String(display[key] ?? '').trim()) changes[key] = form[key]
    }
    if (displayIdentities.length >= 1) {
      // Always ask which profile these details belong to — even when only one
      // profile exists and even when no field was changed. "Save" is the
      // profile-confirmation step, not an implicit write.
      setSaveError('')
      setPendingChanges(changes)
      return
    }
    await applyChanges(changes, null)
  }

  const initial = (display.name || display.mobile || '?').trim().charAt(0).toUpperCase()
  const receiptTotal = Number(summary.total_amount ?? row.total_amount ?? 0)
  const receiptCount = Number(summary.receipt_count ?? row.receipt_count ?? 0)
  const identityReceiptTotal = displayIdentities.reduce((sum, i) => sum + Number(i.receipt_count || 0), 0)
  const saveNgoLabel = row.ngo && scope === 'ngo' ? ngoLabel(row.ngo) : ''
  const saveScopeText = scope === 'all'
    ? 'Saare NGOs ke receipts update honge.'
    : saveNgoLabel ? `Sirf ${saveNgoLabel} ke receipts update honge.` : ''

  return (
    <div
      className="modal-overlay"
      onClick={onClose}
      style={{ position: 'fixed', inset: 0, zIndex: 300, background: 'rgba(15,23,42,.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}
    >
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={`Donor details ${display.name || display.mobile}`}
        onClick={e => e.stopPropagation()}
        style={{ background: '#fff', borderRadius: 16, width: '100%', maxWidth: 820, maxHeight: '90vh', display: 'flex', flexDirection: 'column', overflow: 'hidden', boxShadow: '0 24px 60px rgba(15,23,42,.25)' }}
      >
        <div style={{ padding: '16px 20px', borderBottom: '1px solid var(--line)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexShrink: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
            <div style={{ width: 42, height: 42, borderRadius: '50%', background: 'var(--sage, #1d4ed8)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 15, fontWeight: 700, flexShrink: 0 }}>
              {initial}
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--ink)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {display.name || 'Donor'}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 3, flexWrap: 'wrap', fontSize: 11.5, color: 'var(--ink-soft)' }}>
                <span style={{ fontFamily: 'monospace' }}>{na(display.mobile)}</span>
                <NgoBadge name={row.ngo} />
                {profile?.mobile_2 && <span style={{ fontFamily: 'monospace' }}>· {profile.mobile_2}</span>}
                {displayIdentities.length > 1 && (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, background: '#eef2ff', color: '#3730a3', border: '1px solid #c7d2fe', borderRadius: 999, padding: '2px 8px', fontSize: 10, fontWeight: 700 }}>
                    {displayIdentities.length} profiles
                  </span>
                )}
              </div>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
            {!editing && (profile?.id || displayIdentities.length > 0) && (
              <button className="btn btn-sm btn-primary" onClick={startEdit}>Edit donor</button>
            )}
            <button onClick={onClose} title="Close" aria-label="Close" style={{ border: 'none', background: 'transparent', color: 'var(--ink-soft)', borderRadius: 8, width: 32, height: 32, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <X size={16} />
            </button>
          </div>
        </div>

        <div style={{ padding: 20, overflowY: 'auto', flex: 1, minHeight: 0 }}>
          {flash && (
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11.5, fontWeight: 700, color: '#15803d', background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: 999, padding: '4px 11px', marginBottom: 12 }}>
              <Check size={12} strokeWidth={3} /> {flash}
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 10, background: 'var(--bg, #f8fafc)', borderRadius: 12, padding: '12px 14px', marginBottom: 16 }}>
            <div>
              <div style={{ fontSize: 10, color: 'var(--ink-soft)', textTransform: 'uppercase', letterSpacing: .4 }}>Donations</div>
              <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--ink)' }}>{receiptCount}</div>
            </div>
            <div>
              <div style={{ fontSize: 10, color: 'var(--ink-soft)', textTransform: 'uppercase', letterSpacing: .4 }}>Total Given</div>
              <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--sage, #1d4ed8)' }}>{currency(receiptTotal)}</div>
            </div>
            <div>
              <div style={{ fontSize: 10, color: 'var(--ink-soft)', textTransform: 'uppercase', letterSpacing: .4 }}>First Donation</div>
              <div style={{ fontSize: 12.5, color: 'var(--ink)' }}>{fmtDate(summary.first_receipt_date || row.first_receipt_date)}</div>
            </div>
            <div>
              <div style={{ fontSize: 10, color: 'var(--ink-soft)', textTransform: 'uppercase', letterSpacing: .4 }}>Last Donation</div>
              <div style={{ fontSize: 12.5, color: 'var(--ink)' }}>{fmtDate(summary.last_receipt_date || row.last_receipt_date)}</div>
            </div>
          </div>

          {displayIdentities.length > 1 && !editing && (
            <div style={{ marginBottom: 16 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 10.5, fontWeight: 800, letterSpacing: '.05em', textTransform: 'uppercase', color: 'var(--ink-soft)', marginBottom: 7 }}>
                Profiles {saveNgoLabel ? `in ${saveNgoLabel}` : 'on this number'} · <span style={{ fontFamily: 'monospace' }}>{display.mobile}</span>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {displayIdentities.map(idn => {
                  const active = activeIdentity?.key === idn.key
                  return (
                    <button
                      key={idn.key}
                      type="button"
                      onClick={() => setActiveIdentityKey(idn.key)}
                      title={idn.ngos?.length ? `NGOs: ${idn.ngos.map(ngoLabel).join(', ')}` : undefined}
                      style={{
                        textAlign: 'left',
                        fontFamily: 'inherit',
                        cursor: 'pointer',
                        minWidth: 190,
                        flex: '1 1 190px',
                        border: `1px solid ${active ? 'var(--sage, #1d4ed8)' : 'var(--line)'}`,
                        background: active ? 'var(--sage-soft, #eff6ff)' : '#fff',
                        borderRadius: 10,
                        padding: '9px 11px',
                        boxShadow: active ? '0 0 0 1px var(--sage, #1d4ed8)' : 'none',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                        <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--ink)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {idn.name || 'No name'}
                        </span>
                        {idn.is_primary && (
                          <span style={{ fontSize: 9, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '.04em', color: '#15803d', background: '#dcfce7', borderRadius: 999, padding: '2px 6px', flexShrink: 0 }}>
                            Primary
                          </span>
                        )}
                      </div>
                      <div style={{ fontSize: 11, fontFamily: 'monospace', color: 'var(--ink-soft)', marginTop: 3, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {panDisplay(idn.pan_number) || 'No PAN'}
                      </div>
                      <div style={{ fontSize: 10.5, color: 'var(--ink-soft)', marginTop: 3 }}>
                        {idn.receipt_count} receipt{idn.receipt_count === 1 ? '' : 's'}
                        {idn.ngos?.length ? ` · ${idn.ngos.map(ngoLabel).join(', ')}` : ''}
                      </div>
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          {!editing ? (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '9px 16px', marginBottom: 4 }}>
                {[
                  ['Donor Name', display.name],
                  ['Mobile', display.mobile],
                  ['Address-1', display.address_1],
                  ['Address-2', display.address_2],
                  ['PAN No.', display.pan_number],
                  ['Mail Id', display.email],
                  ...(profile?.city && !secondaryIdentity ? [['City', profile.city]] : []),
                  ...(profile?.pin_code && !secondaryIdentity ? [['PIN Code', profile.pin_code]] : []),
                ].map(([label, value]) => (
                  <div key={label} style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 10, color: 'var(--ink-soft)', textTransform: 'uppercase', letterSpacing: .4 }}>{label}</div>
                    <div style={{ fontSize: 13, color: value ? 'var(--ink)' : 'var(--ink-soft)', fontFamily: label === 'PAN No.' || label === 'Mobile' ? 'monospace' : undefined, wordBreak: 'break-word' }}>
                      {value || '\u2014'}
                    </div>
                  </div>
                ))}
              </div>

              {addresses.length > 1 && (
                <div style={{ marginTop: 12, border: '1px solid #fde68a', background: '#fffbeb', borderRadius: 8, padding: '9px 12px' }}>
                  <div style={{ fontSize: 12, fontWeight: 700, color: '#b45309' }}>
                    This number has {addresses.length} addresses
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginTop: 6 }}>
                    {addresses.map(a => (
                      <div key={a.key} style={{ fontSize: 11.5, color: '#92400e', wordBreak: 'break-word' }}>
                        {[a.address_1, a.address_2].filter(Boolean).join(', ')}
                        <span style={{ color: '#b45309' }}>
                          {' '}· {a.receipt_count} receipt{a.receipt_count === 1 ? '' : 's'}{a.is_primary ? ' · Primary' : ''}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          ) : (
            <form onSubmit={saveEdit} style={{ marginBottom: 8 }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                {DONOR_EDIT_FIELDS.map(({ key, label, span, textarea }) => (
                  <label key={key} style={{ gridColumn: span === 2 ? '1 / -1' : undefined, display: 'flex', flexDirection: 'column', gap: 4, fontSize: 10, color: 'var(--ink-soft)', fontWeight: 700, letterSpacing: '.04em', textTransform: 'uppercase' }}>
                    {label}
                    {textarea ? (
                      <textarea
                        rows={2}
                        value={form[key] ?? ''}
                        onChange={e => setForm(p => ({ ...p, [key]: e.target.value }))}
                        style={{ ...fieldStyle, resize: 'vertical', minHeight: 58 }}
                      />
                    ) : (
                      <input
                        value={form[key] ?? ''}
                        onChange={e => setForm(p => ({ ...p, [key]: e.target.value }))}
                        style={{ ...fieldStyle, fontFamily: key === 'pan_number' ? 'monospace' : undefined }}
                      />
                    )}
                  </label>
                ))}
              </div>

              {addresses.length > 1 && (
                <div style={{ marginTop: 10, border: '1px solid #fde68a', background: '#fffbeb', borderRadius: 8, padding: '9px 11px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                    <div style={{ fontSize: 12, fontWeight: 700, color: '#b45309' }}>
                      This number has {addresses.length} addresses
                    </div>
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={saving}
                      onClick={() => {
                        const fullOf = (a) => [a?.address_1, a?.address_2].filter(Boolean).join(', ')
                        setForm(p => ({ ...p, address_1: fullOf(addresses[0]), address_2: fullOf(addresses[1]) }))
                      }}
                    >
                      Use first two (A-1, A-2)
                    </button>
                  </div>
                  <div style={{ fontSize: 11, color: '#92400e', marginTop: 2 }}>
                    Neeche se koi address Address-1 ya Address-2 me daal sakte ho.
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 7, marginTop: 8 }}>
                    {addresses.map(a => {
                      const full = [a.address_1, a.address_2].filter(Boolean).join(', ')
                      return (
                        <div key={a.key} style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <span style={{ flex: '1 1 230px', minWidth: 0, fontSize: 11.5, color: '#92400e', wordBreak: 'break-word' }}>
                            {full}
                            {a.is_primary && <span style={{ color: '#15803d', fontWeight: 700 }}> · Primary</span>}
                          </span>
                          <button type="button" className="btn btn-sm" onClick={() => setForm(p => ({ ...p, address_1: full }))} disabled={saving}>
                            → Address-1
                          </button>
                          <button type="button" className="btn btn-sm" onClick={() => setForm(p => ({ ...p, address_2: full }))} disabled={saving}>
                            → Address-2
                          </button>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}

              {displayIdentities.length > 0 && (
                <div style={{ marginTop: 10, fontSize: 11.5, color: '#3730a3', background: '#eef2ff', border: '1px solid #c7d2fe', borderRadius: 8, padding: '8px 11px' }}>
                  Is number par <strong>{displayIdentities.length} profile{displayIdentities.length === 1 ? '' : 's'}</strong> hain
                  {activeIdentity?.name ? ` — abhi "${activeIdentity.name}" ki details edit ho rahi hain` : ''}.
                  Save dabane ke baad poocha jayega kis profile par apply karna hai.
                  {saveScopeText ? ` ${saveScopeText}` : ''}
                </div>
              )}
              {saveError && <div style={{ fontSize: 12, color: '#b91c1c', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 8, padding: '8px 11px', marginTop: 10 }}>{saveError}</div>}
              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 12 }}>
                <button type="button" className="btn btn-sm" onClick={() => { setEditing(false); setSaveError(''); setPendingChanges(null) }} disabled={saving}>Cancel</button>
                <button type="submit" className="btn btn-sm btn-primary" disabled={saving}>
                  {saving ? 'Saving…' : displayIdentities.length > 0 ? 'Save & choose profile' : 'Save changes'}
                </button>
              </div>
            </form>
          )}

          {!profile && !loading && (
            <div style={{ fontSize: 12, color: '#b45309', background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 8, padding: '9px 12px', marginTop: 10 }}>
              No donor profile exists for this number yet — the details above come from the receipts. Upload an address sheet or edit a receipt to complete it.
            </div>
          )}

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, margin: '18px 0 8px', borderTop: '1px solid var(--line)', paddingTop: 14, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12, fontWeight: 700, color: 'var(--ink-soft)', textTransform: 'uppercase', letterSpacing: .5 }}>
              <ReceiptText size={14} /> Receipts
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              {row.ngo && (
                <div style={{ display: 'inline-flex', background: '#f1f5f9', borderRadius: 999, padding: 2 }}>
                  <button
                    type="button"
                    onClick={() => setScope('ngo')}
                    style={{ border: 'none', borderRadius: 999, padding: '4px 10px', fontSize: 11, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', background: scope === 'ngo' ? '#fff' : 'transparent', color: scope === 'ngo' ? 'var(--ink)' : 'var(--ink-soft)', boxShadow: scope === 'ngo' ? '0 1px 2px rgba(15,23,42,.12)' : 'none' }}
                  >
                    This NGO
                  </button>
                  <button
                    type="button"
                    onClick={() => setScope('all')}
                    style={{ border: 'none', borderRadius: 999, padding: '4px 10px', fontSize: 11, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', background: scope === 'all' ? '#fff' : 'transparent', color: scope === 'all' ? 'var(--ink)' : 'var(--ink-soft)', boxShadow: scope === 'all' ? '0 1px 2px rgba(15,23,42,.12)' : 'none' }}
                  >
                    All NGOs
                  </button>
                </div>
              )}
              <span style={{ fontSize: 11.5, color: 'var(--ink-soft)' }}>{receiptCount} receipt{receiptCount !== 1 ? 's' : ''}</span>
            </div>
          </div>

          {loading ? (
            <div style={{ fontSize: 12.5, color: 'var(--ink-soft)', padding: '20px 0', textAlign: 'center' }}>Loading receipts…</div>
          ) : error ? (
            <div style={{ fontSize: 12.5, color: '#b91c1c', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 8, padding: '9px 12px' }}>{error}</div>
          ) : receipts.length === 0 ? (
            <div style={{ fontSize: 12.5, color: 'var(--ink-soft)', padding: '20px 0', textAlign: 'center' }}>No receipts found{scope === 'ngo' && row.ngo ? ` for ${ngoLabel(row.ngo)}` : ''}.</div>
          ) : (
            <div className="table-wrap" style={{ border: '1px solid var(--line)', borderRadius: 10, overflowX: 'auto' }}>
              <table className="donors-table" style={{ width: '100%', minWidth: 720, borderCollapse: 'collapse' }}>
                <thead>
                  <tr>
                    <th style={{ textAlign: 'left' }}>Receipt No.</th>
                    <th style={{ textAlign: 'left' }}>Date</th>
                    {scope === 'all' && <th style={{ textAlign: 'left' }}>NGO</th>}
                    <th style={{ textAlign: 'left' }}>Identity</th>
                    <th style={{ textAlign: 'right' }}>Amount</th>
                    <th style={{ textAlign: 'left' }}>Mode</th>
                    <th style={{ textAlign: 'left' }}>FRO / Agent</th>
                    <th style={{ textAlign: 'right' }}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {receipts.map(r => (
                    <tr key={r.id}>
                      <td style={{ fontFamily: 'monospace', fontWeight: 600, whiteSpace: 'nowrap' }}>{r.receipt_no || 'NA'}</td>
                      <td style={{ whiteSpace: 'nowrap' }}>{fmtDate(r.receipt_date)}</td>
                      {scope === 'all' && <td><NgoBadge name={r.project_id} /></td>}
                      <td style={{ minWidth: 150 }}>
                        <div style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--ink)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 190 }}>
                          {na(r.donor_name)}
                        </div>
                        <div style={{ fontSize: 10, fontFamily: 'monospace', color: 'var(--ink-soft)' }}>
                          {panDisplay(r.pan_number) || 'No PAN'}
                        </div>
                      </td>
                      <td style={{ textAlign: 'right', fontWeight: 700, color: 'var(--sage, #1d4ed8)', whiteSpace: 'nowrap' }}>{currency(r.amount)}</td>
                      <td>{na(r.mode)}</td>
                      <td>{na(r.agent_name)}</td>
                      <td style={{ textAlign: 'right' }}>
                        <button
                          type="button"
                          className="rc-row-edit"
                          onClick={() => setEditReceipt(r)}
                          title="Edit receipt"
                          aria-label={`Edit receipt ${r.receipt_no || ''}`}
                        >
                          <Pencil size={12} strokeWidth={2.2} /> Edit
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div style={{ padding: '12px 20px', borderTop: '1px solid var(--line)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexShrink: 0, background: '#fafbf8' }}>
          <span style={{ fontSize: 11.5, color: 'var(--ink-soft)' }}>
            Total {scope === 'all' ? '(all NGOs)' : `in ${ngoLabel(row.ngo) || 'this NGO'}`}
          </span>
          <span style={{ fontSize: 15, fontWeight: 700, color: 'var(--sage, #1d4ed8)' }}>
            {currency(receiptTotal)} <span style={{ fontSize: 11, fontWeight: 400, color: 'var(--ink-soft)' }}>({receiptCount})</span>
          </span>
        </div>
      </div>

      {pendingChanges && (
        <div
          style={{ position: 'fixed', inset: 0, zIndex: 350, background: 'rgba(15,23,42,.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}
          onClick={e => { e.stopPropagation(); if (!saving) setPendingChanges(null) }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Choose donor profile"
            onClick={e => e.stopPropagation()}
            style={{ background: '#fff', borderRadius: 14, width: '100%', maxWidth: 540, maxHeight: '88vh', display: 'flex', flexDirection: 'column', overflow: 'hidden', boxShadow: '0 24px 60px rgba(15,23,42,.25)' }}
          >
            <div style={{ padding: '16px 20px', borderBottom: '1px solid var(--line)' }}>
              <div style={{ fontSize: 15.5, fontWeight: 700, color: 'var(--ink)' }}>Ye details kis profile par save karni hain?</div>
              <div style={{ fontSize: 12, color: 'var(--ink-soft)', marginTop: 3 }}>
                {displayIdentities.length === 1
                  ? `Is number (${display.mobile}) ka ek hi profile hai. Confirm karke save karo.`
                  : `Is number (${display.mobile}) par ${displayIdentities.length} profiles hain.`}
                {saveScopeText ? ` ${saveScopeText}` : ' Sirf selected profile ke receipts update honge.'}
              </div>
              {Object.keys(pendingChanges).length === 0 ? (
                <div style={{ marginTop: 8, fontSize: 11.5, color: '#92400e', background: '#fff7ed', border: '1px solid #fed7aa', borderRadius: 6, padding: '6px 9px', display: 'inline-block' }}>
                  No fields changed — bas profile confirm karna hai.
                </div>
              ) : (
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8, fontSize: 11, color: 'var(--ink)' }}>
                  <span style={{ fontWeight: 700 }}>Changes:</span>
                  {DONOR_EDIT_FIELDS.filter(f => f.key in pendingChanges).map(f => (
                    <span key={f.key} style={{ background: '#f1f5f9', borderRadius: 6, padding: '2px 7px' }}>
                      {f.label}: {String(pendingChanges[f.key] ?? '').trim() || '—'}
                    </span>
                  ))}
                </div>
              )}
            </div>
            <div style={{ padding: 16, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
              {displayIdentities.map(idn => {
                const active = activeIdentity?.key === idn.key
                return (
                  <button
                    key={idn.key}
                    type="button"
                    onClick={() => applyChanges(pendingChanges, idn)}
                    disabled={saving}
                    style={{
                      textAlign: 'left',
                      fontFamily: 'inherit',
                      cursor: saving ? 'wait' : 'pointer',
                      border: `1px solid ${active ? 'var(--sage, #1d4ed8)' : 'var(--line)'}`,
                      background: active ? 'var(--sage-soft, #eff6ff)' : '#fff',
                      borderRadius: 10,
                      padding: '11px 13px',
                      opacity: saving ? .65 : 1,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                      <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--ink)' }}>{idn.name || 'No name'}</span>
                      {idn.is_primary && (
                        <span style={{ fontSize: 9, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '.04em', color: '#15803d', background: '#dcfce7', borderRadius: 999, padding: '2px 6px' }}>
                          Primary
                        </span>
                      )}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 4 }}>
                      <span style={{ fontSize: 11, fontFamily: 'monospace', color: 'var(--ink-soft)' }}>{panDisplay(idn.pan_number) || 'No PAN'}</span>
                      <span style={{ fontSize: 11, color: 'var(--ink-soft)' }}>· {idn.receipt_count} receipt{idn.receipt_count === 1 ? '' : 's'}</span>
                      {idn.ngos?.length > 0 && <span style={{ fontSize: 11, color: 'var(--ink-soft)' }}>· {idn.ngos.map(ngoLabel).join(', ')}</span>}
                    </div>
                    {(idn.address_1 || idn.address_2) && (
                      <div style={{ fontSize: 10.5, color: 'var(--ink-soft)', marginTop: 3, wordBreak: 'break-word' }}>
                        {[idn.address_1, idn.address_2].filter(Boolean).join(', ')}
                      </div>
                    )}
                  </button>
                )
              })}

              {displayIdentities.length > 1 && (
                <button
                  type="button"
                  onClick={() => applyChanges(pendingChanges, null)}
                  disabled={saving}
                  style={{
                    textAlign: 'left',
                    fontFamily: 'inherit',
                    cursor: saving ? 'wait' : 'pointer',
                    border: '1px dashed #fdba74',
                    background: '#fff7ed',
                    borderRadius: 10,
                    padding: '11px 13px',
                    opacity: saving ? .65 : 1,
                  }}
                >
                  <div style={{ fontSize: 13, fontWeight: 700, color: '#9a3412' }}>
                    {saveNgoLabel
                      ? `All receipts in ${saveNgoLabel} (${Number(row.receipt_count) || 0})`
                      : `All receipts of this number (${identityReceiptTotal})`}
                  </div>
                  <div style={{ fontSize: 11, color: '#9a3412', marginTop: 3 }}>
                    Warning: {saveNgoLabel ? `${saveNgoLabel} ke` : 'is number ke'} saare receipts ka name/PAN same ho jayega.
                  </div>
                </button>
              )}

              {saveError && (
                <div style={{ fontSize: 12, color: '#b91c1c', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 8, padding: '8px 11px' }}>
                  {saveError}
                </div>
              )}
            </div>
            <div style={{ padding: '12px 20px', borderTop: '1px solid var(--line)', display: 'flex', justifyContent: 'flex-end', background: '#fafbf8' }}>
              <button type="button" className="btn btn-sm" onClick={() => { setPendingChanges(null); setSaveError('') }} disabled={saving}>
                Back to editing
              </button>
            </div>
          </div>
        </div>
      )}

      {editReceipt && (
        <ReceiptEditModal
          receipt={editReceipt}
          onClose={() => setEditReceipt(null)}
          onSaved={() => {
            setFlash(`Receipt ${editReceipt.receipt_no || ''} updated`.replace(/\s+/g, ' ').trim())
            setEditReceipt(null)
            load()
            onChanged?.()
          }}
        />
      )}
    </div>
  )
}

export default function AddressImport() {
  const [fileName, setFileName] = useState('')
  const [rows, setRows] = useState([])
  const [colMap, setColMap] = useState({})
  const [error, setError] = useState(null)
  const [parsing, setParsing] = useState(false)
  const [importing, setImporting] = useState(false)
  const [result, setResult] = useState(null)
  const [dragOver, setDragOver] = useState(false)
  const [uploadModal, setUploadModal] = useState(false)
  const fileRef = useRef(null)
  const resultRef = useRef(null)

  const openUploadModal = () => {
    setFileName(''); setRows([]); setColMap({}); setError(null); setResult(null); setParsing(false)
    setUploadModal(true)
  }

  useEffect(() => {
    const handler = () => openUploadModal()
    window.addEventListener('open-upload-sheet-modal', handler)
    return () => window.removeEventListener('open-upload-sheet-modal', handler)
  }, [])

  // ── Donor list (one row per donor × NGO) ──
  const LIST_LIMIT = 20
  const [donorRows, setDonorRows] = useState([])
  const [donorTotal, setDonorTotal] = useState(0)
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [fromDate, setFromDate] = useState('')
  const [toDate, setToDate] = useState('')
  const [filterProject, setFilterProject] = useState('')
  const [projectOptions, setProjectOptions] = useState([])
  const [listLoading, setListLoading] = useState(true)
  const [listError, setListError] = useState('')
  const [listReload, setListReload] = useState(0)
  const [page, setPage] = useState(1)
  const [loadingMore, setLoadingMore] = useState(false)
  const [selected, setSelected] = useState(null)
  const [actionsOpen, setActionsOpen] = useState(false)
  const loadSeq = useRef(0)

  useEffect(() => {
    const t = setTimeout(() => { setSearch(searchInput.trim()) }, 350)
    return () => clearTimeout(t)
  }, [searchInput])

  const fetchDonorRows = useCallback(async (pg, append) => {
    const seq = ++loadSeq.current
    if (!append) { setListLoading(true); setLoadingMore(false) }
    else setLoadingMore(true)
    try {
      const params = new URLSearchParams({ page: String(pg), limit: String(LIST_LIMIT) })
      if (search) params.set('search', search)
      if (filterProject) params.set('ngo', filterProject)
      if (fromDate) params.set('from_date', fromDate)
      if (toDate) params.set('to_date', toDate)
      const res = await apiGet(`/accounts/donor-data?${params.toString()}`)
      if (seq !== loadSeq.current) return
      const data = Array.isArray(res?.data) ? res.data : []
      setDonorRows(prev => (append ? [...prev, ...data] : data))
      setDonorTotal(Number(res?.total) || 0)
      setListError('')
      setPage(pg)
      if (Array.isArray(res?.projects)) setProjectOptions(res.projects)
    } catch (err) {
      if (seq !== loadSeq.current) return
      console.error('Could not load donor data:', err)
      if (!append) { setDonorRows([]); setDonorTotal(0) }
      setListError(err?.message || 'Could not load donors')
    } finally {
      if (seq === loadSeq.current) { setListLoading(false); setLoadingMore(false) }
    }
  }, [search, filterProject, fromDate, toDate])

  useEffect(() => { fetchDonorRows(1, false) }, [fetchDonorRows, listReload])

  useEffect(() => {
    if (result && resultRef.current) resultRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }, [result])

  const loadMore = () => {
    if (loadingMore || donorRows.length >= donorTotal) return
    fetchDonorRows(page + 1, true)
  }

  const hasMore = donorRows.length < donorTotal

  const statusMap = useMemo(() => {
    const m = new Map()
    for (const r of (result?.results || [])) m.set(r.row, r.status)
    return m
  }, [result])

  const processFile = (file) => {
    setError(null); setResult(null); setRows([]); setFileName(''); setParsing(true)
    const name = file.name.toLowerCase()
    if (!name.endsWith('.xlsx') && !name.endsWith('.xls') && !name.endsWith('.csv')) {
      setError('Please upload a valid file (.xlsx, .xls, or .csv)'); setParsing(false); return
    }
    const reader = new FileReader()
    reader.onload = (e) => {
      try {
        const data = new Uint8Array(e.target.result)
        const workbook = XLSX.read(data, { type: 'array' })
        const jsonData = XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]], { defval: '' })
        if (!jsonData || jsonData.length === 0) { setError('File is empty'); setParsing(false); return }
        const headers = Object.keys(jsonData[0])
        const cm = matchColumns(headers)
        if (!cm.mobile_number) {
          setError(`Could not find a "Mobile No." column. Detected headers: ${headers.join(', ')}`)
          setParsing(false); return
        }
        const parsed = jsonData.map((r, i) => {
          const row = { _row: i + 2 }
          for (const col of COLUMNS) row[col.key] = String(cm[col.key] ? (r[cm[col.key]] ?? '') : '').trim()
          const digits = row.mobile_number.replace(/\D/g, '')
          row._valid = digits.length >= 10
          return row
        })
        setRows(parsed)
        setColMap(cm)
        setFileName(file.name)
      } catch { setError('Failed to parse file') }
      setParsing(false)
    }
    reader.onerror = () => { setError('Failed to read file'); setParsing(false) }
    reader.readAsArrayBuffer(file)
  }

  const handleImport = async () => {
    if (rows.length === 0 || importing) return
    setImporting(true); setError(null); setResult(null)
    try {
      const payload = rows.map(r => ({
        name: r.name, mobile_number: r.mobile_number,
        address_1: r.address_1, address_2: r.address_2,
        pan_number: r.pan_number, email: r.email,
      }))
      const res = await apiPost('/accounts/donors/address-import', { rows: payload })
      setResult({ ...res, fileName })
      setListReload(c => c + 1)
    } catch (err) {
      setError('Import failed: ' + err.message)
    } finally {
      setImporting(false)
    }
  }

  const downloadReport = () => {
    if (!result?.results) return
    const report = result.results.map(r => ({
      'Excel Row': r.row,
      'Mobile': r.mobile,
      'Status': STATUS_LABELS[r.status] || r.status,
      ...(r.status === 'not_found' ? { Action: 'No matching donor — skipped' } : {}),
      ...(r.status === 'created' ? { Action: 'New donor profile created' } : {}),
      ...(r.status === 'created_no_data' ? { Action: 'New donor created — mobile only, no other details in file' } : {}),
    }))
    const ws = XLSX.utils.json_to_sheet(report)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Import Report')
    XLSX.writeFile(wb, `address_import_report_${new Date().toISOString().slice(0, 10)}.xlsx`)
  }

  const validCount = rows.filter(r => r._valid).length
  const invalidCount = rows.length - validCount
  const s = result?.summary

  const inputStyle = { height: 38, border: '1px solid #DCE6F1', borderRadius: 9, background: '#fff', padding: '0 10px', fontSize: 12.5, fontFamily: 'inherit', outline: 'none', color: 'var(--ink)', boxSizing: 'border-box' }

  return (
    <div>
      <DonorTabs>
        {(() => {
          return (
            <>
              <div style={{ position: 'relative' }}>
                <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--ink-soft)', pointerEvents: 'none' }} />
                <input
                  type="text"
                  placeholder="Search mobile / name / address / PAN..."
                  aria-label="Search donors by mobile, name, address or PAN"
                  value={searchInput}
                  onChange={e => setSearchInput(e.target.value)}
                  style={{ ...inputStyle, width: 280, maxWidth: '100%', paddingLeft: 32 }}
                />
              </div>
              <select
                value={filterProject}
                onChange={e => setFilterProject(e.target.value)}
                title="Filter by NGO"
                style={{ ...inputStyle, minWidth: 130, color: '#475569' }}
              >
                <option value="">All NGOs</option>
                {projectOptions.map(p => <option key={p} value={p}>{ngoLabel(p)}</option>)}
              </select>
              <input
                type="date"
                value={fromDate}
                onChange={e => setFromDate(e.target.value)}
                title="From date"
                style={{ ...inputStyle, color: '#475569' }}
              />
              <input
                type="date"
                value={toDate}
                onChange={e => setToDate(e.target.value)}
                title="To date"
                style={{ ...inputStyle, color: '#475569' }}
              />
              <div style={{ position: 'relative' }}>
                <button
                  type="button"
                  onClick={() => setActionsOpen(v => !v)}
                  title="More actions"
                  aria-label="More actions"
                  aria-haspopup="menu"
                  aria-expanded={actionsOpen}
                  style={{ width: 38, height: 38, borderRadius: 9, border: '1px solid #DCE6F1', background: '#fff', color: '#475569', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 18, lineHeight: 1 }}
                >
                  ⋮
                </button>
                {actionsOpen && (
                  <>
                    <div style={{ position: 'fixed', inset: 0, zIndex: 40 }} onClick={() => setActionsOpen(false)} />
                    <div role="menu" style={{ position: 'absolute', right: 0, top: 'calc(100% + 8px)', zIndex: 50, width: 210, background: '#fff', border: '1px solid #DCE6F1', borderRadius: 12, boxShadow: '0 16px 40px rgba(15,23,42,.16)', padding: 5 }}>
                      <button
                        role="menuitem"
                        onClick={() => { setActionsOpen(false); window.dispatchEvent(new CustomEvent('open-upload-sheet-modal')) }}
                        style={{ display: 'flex', alignItems: 'center', gap: 9, width: '100%', padding: '9px 10px', border: 'none', borderRadius: 8, background: 'transparent', fontFamily: 'inherit', fontSize: 12.5, fontWeight: 600, textAlign: 'left', cursor: 'pointer', color: '#2563eb' }}
                      >
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="17 8 12 3 7 8" /><line x1="12" y1="3" x2="12" y2="15" />
                        </svg>
                        Upload Sheet
                      </button>
                    </div>
                  </>
                )}
              </div>
            </>
          )
        })()}
      </DonorTabs>

      {uploadModal && (
        <div className="modal-overlay" onClick={() => setUploadModal(false)} style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,.45)', zIndex: 200, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
          <div
            className="modal"
            onClick={e => e.stopPropagation()}
            style={{ background: '#fff', borderRadius: 14, width: '100%', maxWidth: 760, maxHeight: '88vh', display: 'flex', flexDirection: 'column', boxShadow: '0 24px 60px rgba(15,23,42,.25)' }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 20px', borderBottom: '1px solid var(--line)' }}>
              <div>
                <div style={{ fontSize: 15, fontWeight: 700 }}>Upload Address Sheet</div>
                <div style={{ fontSize: 12, color: 'var(--ink-soft)', marginTop: 2 }}>
                  Matched by Mobile No. — only blank donor fields are filled; existing values are never overwritten.
                </div>
              </div>
              <button className="btn btn-sm" onClick={() => setUploadModal(false)} title="Close" style={{ padding: '6px 8px' }}>
                <X size={16} />
              </button>
            </div>

            <div style={{ overflowY: 'auto', padding: 16 }}>
              <div
                onDragOver={e => { e.preventDefault(); setDragOver(true) }}
                onDragLeave={() => setDragOver(false)}
                onDrop={e => { e.preventDefault(); setDragOver(false); const f = e.dataTransfer.files[0]; if (f) processFile(f) }}
                onClick={() => fileRef.current?.click()}
                style={{
                  border: `2px dashed ${dragOver ? 'var(--sage)' : 'var(--line)'}`, borderRadius: 'var(--radius)',
                  padding: 36, textAlign: 'center', cursor: 'pointer', background: dragOver ? 'rgba(29, 78, 216,.06)' : 'transparent',
                  transition: 'all .15s ease',
                }}
              >
                <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" style={{ color: 'var(--ink-soft)', marginBottom: 8 }}><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
                <div style={{ fontSize: 13, fontWeight: 600 }}>{parsing ? 'Parsing...' : fileName || 'Drop Excel file here or click to browse'}</div>
                <div style={{ fontSize: 11, color: 'var(--ink-soft)', marginTop: 4 }}>Supported columns: Mobile No. (required), Donor Name, Address-1, Address-2, PAN No., Mail Id &nbsp;&middot;&nbsp; .xlsx / .xls / .csv</div>
                <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" onChange={e => { const f = e.target.files[0]; if (f) processFile(f); e.target.value = '' }} style={{ display: 'none' }} />
              </div>

              {error && <div style={{ margin: '14px 0 0', padding: '10px 14px', borderRadius: 8, background: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c', fontSize: 13 }}>{error}</div>}

              {rows.length > 0 && (
                <>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 10, margin: '14px 0' }}>
                    <Chip value={rows.length} label="Total Rows" color="var(--ink)" />
                    <Chip value={validCount} label="Valid Mobiles" color="#16a34a" />
                    <Chip value={invalidCount} label="Missing / Bad Mobile" color="#dc2626" />
                  </div>

                  <div style={{ margin: '0 0 6px', fontSize: 11, color: 'var(--ink-soft)' }}>
                    Mapped columns: {COLUMNS.filter(c => colMap[c.key]).map(c => `${c.label} \u2190 "${colMap[c.key]}"`).join(' · ') || 'none'}
                  </div>

                  <div className="table-wrap" style={{ maxHeight: 320, overflowY: 'auto' }}>
                    <table className="donors-table">
                      <thead><tr><th>Row</th>{COLUMNS.map(c => <th key={c.key}>{c.label}</th>)}<th>Status</th></tr></thead>
                      <tbody>
                        {rows.slice(0, 50).map(r => {
                          const st = statusMap.get(r._row)
                          return (
                            <tr key={r._row} style={!r._valid ? { background: '#fef2f2' } : undefined}>
                              <td style={{ fontSize: 11, color: 'var(--ink-soft)' }}>{r._row}</td>
                              {COLUMNS.map(c => <td key={c.key} style={{ fontFamily: c.key === 'mobile_number' || c.key === 'pan_number' ? 'monospace' : undefined }}>{r[c.key] || '\u2014'}{!r._valid && c.key === 'mobile_number' ? ' ⚠' : ''}</td>)}
                              <td>
                                {st ? (
                                  <span style={{ fontSize: 10, fontWeight: 700, padding: '3px 8px', borderRadius: 999, whiteSpace: 'nowrap', ...(STATUS_STYLES[st] || {}) }}>
                                    {(STATUS_LABELS[st] || st).toUpperCase()}
                                  </span>
                                ) : <span style={{ fontSize: 11, color: 'var(--ink-soft)' }}>—</span>}
                              </td>
                            </tr>
                          )
                        })}
                        {rows.length > 50 && <tr><td colSpan={COLUMNS.length + 2} style={{ textAlign: 'center', fontSize: 11, color: 'var(--ink-soft)' }}>…and {rows.length - 50} more rows (see full report below)</td></tr>}
                      </tbody>
                    </table>
                  </div>
                </>
              )}

              {result && (
                <div ref={resultRef} style={{ marginTop: 16 }}>
                  <div style={{
                    padding: '14px 18px', borderRadius: 10, marginBottom: 14,
                    background: ((s.updated ?? 0) + (s.created ?? 0)) > 0 ? '#f0fdf4' : '#fffbeb',
                    border: `1px solid ${((s.updated ?? 0) + (s.created ?? 0)) > 0 ? '#bbf7d0' : '#fde68a'}`,
                  }}>
                    <div style={{ fontSize: 14, fontWeight: 700, color: ((s.updated ?? 0) + (s.created ?? 0)) > 0 ? '#15803d' : '#b45309' }}>
                      {((s.updated ?? 0) + (s.created ?? 0)) > 0
                        ? `\u2713 Import finished — ${s.updated ?? 0} donor${s.updated !== 1 ? 's' : ''} updated, ${s.created ?? 0} new donor${s.created !== 1 ? 's' : ''} created`
                        : 'Import finished — no donors needed changes'}
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--ink-soft)', marginTop: 4 }}>
                      {s.matchedNoChange ?? 0} already had all details &middot; {(s.skippedNoMobile ?? 0) + (s.duplicatesInFile ?? 0)} invalid/duplicate row{(s.skippedNoMobile ?? 0) + (s.duplicatesInFile ?? 0) !== 1 ? 's' : ''} &middot; file: {result.fileName}
                    </div>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 10, marginBottom: 14 }}>
                    <Chip value={s.updated ?? 0} label="Donors Updated" color="#16a34a" />
                    <Chip value={s.created ?? 0} label="New Donors Created" color="#1d4ed8" />
                    <Chip value={s.matchedNoChange ?? 0} label="Already Complete" color="var(--ink)" />
                    <Chip value={(s.skippedNoMobile ?? 0) + (s.duplicatesInFile ?? 0)} label="Invalid / Duplicate" color="#dc2626" />
                  </div>
                  <button className="btn btn-sm" onClick={downloadReport}>Download Full Report (all rows)</button>
                </div>
              )}
            </div>

            <div style={{ padding: '12px 20px', borderTop: '1px solid var(--line)', display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              {rows.length > 0 && !importing && (
                <button className="btn btn-primary" onClick={handleImport} disabled={importing}>
                  {importing ? 'Importing...' : `Import ${validCount} Rows`}
                </button>
              )}
              <button className="btn" onClick={() => setUploadModal(false)}>Close</button>
            </div>
          </div>
        </div>
      )}

      <div className="card">
        <div style={{ padding: '14px 16px', borderBottom: '1px solid var(--line)', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--ink)' }}>Donors</div>
          <span style={{ fontSize: 11.5, color: 'var(--ink-soft)' }}>
            One row per donor per NGO — click a row to see all details and receipts
          </span>
        </div>

        <div className="table-wrap">
          <table className="donors-table donor-data-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
            <colgroup>
              <col style={{ width: 190 }} />
              <col style={{ width: 120 }} />
              <col style={{ width: 110 }} />
              <col style={{ width: 230 }} />
              <col style={{ width: 170 }} />
              <col style={{ width: 120 }} />
              <col style={{ width: 180 }} />
              <col style={{ width: 110 }} />
              <col style={{ width: 120 }} />
            </colgroup>
            <thead style={{ position: 'sticky', top: 0, background: '#fff', zIndex: 1 }}>
              <tr>
                <th>Donor Name</th>
                <th>Mobile</th>
                <th>NGO</th>
                <th>Address-1</th>
                <th>Address-2</th>
                <th>PAN No.</th>
                <th>Mail Id</th>
                <th style={{ textAlign: 'right' }}>Total Given</th>
                <th>Last Donation</th>
              </tr>
            </thead>
            <tbody>
              {listLoading ? (
                Array.from({ length: 8 }).map((_, i) => (
                  <tr key={`sk-${i}`}>
                    {[150, 100, 80, 190, 140, 90, 150, 70, 90].map((w, j) => (
                      <td key={j} style={{ padding: '12px 16px' }}>
                        <span style={{ display: 'inline-block', width: w, height: 14, borderRadius: 4, background: 'linear-gradient(90deg, #eef2f7 25%, #f8fafc 50%, #eef2f7 75%)', backgroundSize: '200% 100%', animation: 'sk-shimmer 1.4s infinite' }} />
                      </td>
                    ))}
                  </tr>
                ))
              ) : donorRows.length === 0 ? (
                <tr><td colSpan={9} style={{ textAlign: 'center', fontSize: 12, color: 'var(--ink-soft)', padding: 24 }}>
                  {listError ? (
                    <div style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
                      <span style={{ color: '#b91c1c' }}>Donors load nahi ho paaye: {listError}</span>
                      <button className="btn btn-sm" onClick={() => setListReload(c => c + 1)}>Retry</button>
                    </div>
                  ) : search || filterProject || fromDate || toDate
                    ? 'No donors match your search / filters.'
                    : 'No donors found.'}
                </td></tr>
              ) : donorRows.map(d => (
                <tr
                  key={d.id}
                  className="clickable-row"
                  onClick={() => setSelected(d)}
                  title="Click to view donor details and receipts"
                >
                  <td style={{ fontWeight: 600, color: '#102544' }}>{na(d.name)}</td>
                  <td style={{ fontFamily: 'monospace', whiteSpace: 'nowrap' }}>{na(d.mobile)}</td>
                  <td><NgoBadge name={d.ngo} /></td>
                  <td style={{ wordBreak: 'break-word' }}>{na(d.address_1)}</td>
                  <td style={{ wordBreak: 'break-word' }}>{na(d.address_2)}</td>
                  <td style={{ fontFamily: 'monospace', whiteSpace: 'nowrap' }}>{na(d.pan_number)}</td>
                  <td style={{ wordBreak: 'break-word' }}>{na(d.email)}</td>
                  <td style={{ textAlign: 'right', fontWeight: 700, color: 'var(--sage, #1d4ed8)', whiteSpace: 'nowrap' }}>{currency(d.total_amount)}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>{d.last_receipt_date ? fmtDate(d.last_receipt_date) : 'NA'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 16px 6px', fontSize: 12, color: 'var(--ink-soft)' }}>
          <span>
            {listLoading
              ? 'Loading donors…'
              : `Showing 1–${donorRows.length.toLocaleString('en-IN')} of ${donorTotal.toLocaleString('en-IN')}`}
          </span>
          {donorRows.length > 0 && (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <User size={12} /> one row per donor per NGO
            </span>
          )}
        </div>
        {!listLoading && hasMore && (
          <div style={{ textAlign: 'center', paddingBottom: 10 }}>
            <button
              className="btn btn-outline"
              style={{ borderRadius: 8, padding: '9px 24px' }}
              onClick={loadMore}
              disabled={loadingMore}
            >
              {loadingMore ? 'Loading…' : `Load More (${(donorTotal - donorRows.length).toLocaleString('en-IN')} more)`}
            </button>
          </div>
        )}
      </div>

      {selected && (
        <DonorDataModal
          row={selected}
          onClose={() => setSelected(null)}
          onChanged={() => setListReload(c => c + 1)}
        />
      )}

      <style>{`
        .donors-table th, .donors-table td { border-right: 1px solid var(--line); }
        .donors-table th:last-child, .donors-table td:last-child { border-right: none; }
        .donor-data-table { min-width: 1200px; }
        .donor-data-table td { padding: 10px 16px; line-height: 18px; vertical-align: top; }
        .donor-data-table th { padding: 11px 16px; font-size: 10px; font-weight: 800; letter-spacing: .6px; text-transform: uppercase; color: #7c8aa0; background: #f8fafc; border-bottom: 1px solid #e6ecf4; text-align: left; white-space: nowrap; }
        .donor-data-table tbody tr.clickable-row { cursor: pointer; }
        .donor-data-table tbody tr.clickable-row:hover td { background: #f8fafc; }
        .rc-row-edit {
          display: inline-flex; align-items: center; gap: 4px;
          height: 26px; padding: 0 9px; border-radius: 7px;
          border: 1px solid var(--line); background: #fff; color: #475569;
          font-family: inherit; font-size: 11px; font-weight: 700; cursor: pointer;
        }
        .rc-row-edit:hover { background: #eff6ff; border-color: #bfdbfe; color: #2563eb; }
        .rc-row-edit:focus-visible { outline: 2px solid var(--sage); outline-offset: 1px; }
      `}</style>
    </div>
  )
}
