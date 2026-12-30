import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ArrowDownLeft,
  ArrowUpRight,
  BedDouble,
  CheckCircle2,
  Inbox,
  IndianRupee,
  Loader2,
  LogOut,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  UploadCloud,
  Users,
  Wallet,
  X,
} from 'lucide-react'
import { useToast } from './toast.jsx'
import { formatDate, formatINR, todayISO } from './formUtils.js'
import PgImportModal from './PgImportModal.jsx'
import {
  checkoutPgRenter,
  collectPgRent,
  createPgRenter,
  deletePgRenter,
  getPgRenter,
  listPgRenters,
  updatePgRenter,
} from './api.js'

// PG (paying guest) tab. The money rules, spelled out once here because they
// drive every screen below:
//   • Joining  -> deposit + first month rent, both incoming.
//   • Monthly  -> rent only. Deposit is never collected twice.
//   • Leaving  -> deposit refunded, recorded as outgoing.

const STATUS_FILTERS = [
  { key: 'active', label: 'Active' },
  { key: 'left', label: 'Left' },
  { key: 'all', label: 'All' },
]

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const thisMonth = () => todayISO().slice(0, 7)

function formatMonth(value) {
  if (!value) return '—'
  const [y, m] = String(value).slice(0, 10).split('-').map(Number)
  if (!y || !m) return '—'
  return `${MONTH_NAMES[m - 1] || m} ${y}`
}

function formatMoney(value) {
  return formatINR(Number(value) || 0)
}

function StatCard({ icon, label, value, sub, color }) {
  return (
    <div className="stat-card">
      <div className="stat-icon" style={{ background: `${color}18`, color }}>{icon}</div>
      <div className="stat-body">
        <span className="stat-label">{label}</span>
        <strong className="stat-value" style={{ fontSize: 20 }}>{value}</strong>
        {sub && <span className="stat-sub">{sub}</span>}
      </div>
    </div>
  )
}

function StatusBadge({ status }) {
  const active = status === 'active'
  return (
    <span className={`admin-badge ${active ? 'st-active' : 'st-left'}`}>
      {active ? 'Active' : 'Left'}
    </span>
  )
}

function RenterFormModal({ renter, onClose, onSaved }) {
  const toast = useToast()
  const editing = !!renter
  const [form, setForm] = useState(() => ({
    name: renter?.name || '',
    phone: renter?.phone || '',
    room: renter?.room || '',
    monthlyRent: renter ? String(renter.monthly_rent) : '',
    deposit: renter ? String(renter.deposit_amount) : '',
    joinDate: renter?.join_date ? String(renter.join_date).slice(0, 10) : todayISO(),
    notes: renter?.notes || '',
    collectNow: true,
  }))
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }))

  const submit = async (e) => {
    e.preventDefault()
    setError('')
    if (!form.name.trim()) {
      setError('Renter name is required.')
      return
    }
    const rent = Number(form.monthlyRent || 0)
    const deposit = Number(form.deposit || 0)
    if (!Number.isFinite(rent) || rent < 0) {
      setError('Monthly rent must be a non-negative number.')
      return
    }
    if (!Number.isFinite(deposit) || deposit < 0) {
      setError('Deposit must be a non-negative number.')
      return
    }

    setSaving(true)
    try {
      const payload = {
        name: form.name.trim(),
        phone: form.phone.trim(),
        room: form.room.trim(),
        monthlyRent: rent,
        deposit,
        joinDate: form.joinDate || todayISO(),
        notes: form.notes.trim(),
        ...(editing ? {} : { collectNow: form.collectNow }),
      }
      const saved = editing
        ? await updatePgRenter(renter.id, payload)
        : await createPgRenter(payload)
      toast(
        editing
          ? 'Renter details saved'
          : form.collectNow
            ? 'Renter added — deposit + first month rent recorded'
            : 'Renter added (no joining payment recorded)',
        'success',
      )
      onSaved(saved)
      onClose()
    } catch (err) {
      setError(err.message || 'Could not save renter')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="modal-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <form className="modal-card" style={{ maxWidth: 560 }} onSubmit={submit}>
        <div className="modal-head">
          <h3>{editing ? 'Edit renter' : 'Add PG renter'}</h3>
          <button type="button" className="drawer-close" onClick={onClose} aria-label="Close"><X size={16} /></button>
        </div>
        <div className="modal-body">
          {!editing && (
            <p className="edit-hint">
              A guest pays the deposit and the first month rent only once, on joining.
              After that, every month is rent only.
            </p>
          )}
          {editing && (
            <p className="edit-hint">
              Rent changes apply to future collections. Existing payments in the ledger are kept.
            </p>
          )}
          <div className="edit-grid">
            <div className="edit-field edit-wide">
              <label className="edit-label" htmlFor="pg-name">Renter name *</label>
              <input id="pg-name" value={form.name} onChange={(e) => set('name', e.target.value)} placeholder="Full name" autoFocus />
            </div>
            <div className="edit-field">
              <label className="edit-label" htmlFor="pg-phone">Phone</label>
              <input id="pg-phone" value={form.phone} onChange={(e) => set('phone', e.target.value)} placeholder="Mobile number" inputMode="tel" />
            </div>
            <div className="edit-field">
              <label className="edit-label" htmlFor="pg-room">Room / bed</label>
              <input id="pg-room" value={form.room} onChange={(e) => set('room', e.target.value)} placeholder="e.g. Room 2 / Bed A" />
            </div>
            <div className="edit-field">
              <label className="edit-label" htmlFor="pg-rent">Monthly rent (₹)</label>
              <input id="pg-rent" type="number" min="0" step="0.01" value={form.monthlyRent} onChange={(e) => set('monthlyRent', e.target.value)} placeholder="0" />
            </div>
            <div className="edit-field">
              <label className="edit-label" htmlFor="pg-deposit">Security deposit (₹)</label>
              <input id="pg-deposit" type="number" min="0" step="0.01" value={form.deposit} onChange={(e) => set('deposit', e.target.value)} placeholder="0" />
            </div>
            <div className="edit-field">
              <label className="edit-label" htmlFor="pg-join">Joining date</label>
              <input id="pg-join" type="date" value={form.joinDate} onChange={(e) => set('joinDate', e.target.value)} />
            </div>
            <div className="edit-field edit-wide">
              <label className="edit-label" htmlFor="pg-notes">Notes</label>
              <textarea id="pg-notes" value={form.notes} onChange={(e) => set('notes', e.target.value)} placeholder="ID proof, emergency contact, anything useful" />
            </div>
          </div>

          {!editing && (
            <label className="pg-check" style={{ marginTop: 14 }}>
              <input
                type="checkbox"
                checked={form.collectNow}
                onChange={(e) => set('collectNow', e.target.checked)}
              />
              <span>
                Collect <b>deposit + first month rent</b> now (record as incoming)
              </span>
            </label>
          )}

          {!editing && form.collectNow && (
            <div className="pg-note" style={{ marginTop: 12 }}>
              <IndianRupee size={15} />
              <span>
                Ledger on saving: deposit <b>{formatMoney(form.deposit)}</b> + rent{' '}
                <b>{formatMoney(form.monthlyRent)}</b> for <b>{formatMonth(form.joinDate)}</b>.
              </span>
            </div>
          )}

          {error && <p className="edit-error" style={{ marginTop: 12 }}>{error}</p>}
        </div>
        <div className="modal-foot">
          <button type="button" className="btn-act" onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" className="btn-export" disabled={saving}>
            {saving ? <Loader2 size={14} className="spin" /> : <CheckCircle2 size={14} />}
            {editing ? 'Save changes' : 'Add renter'}
          </button>
        </div>
      </form>
    </div>
  )
}

function CollectRentModal({ renter, onClose, onSaved }) {
  const toast = useToast()
  const [form, setForm] = useState({
    periodMonth: thisMonth(),
    amount: String(renter.monthly_rent || ''),
    paidOn: todayISO(),
    note: '',
  })
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }))

  const submit = async (e) => {
    e.preventDefault()
    setError('')
    const amount = Number(form.amount || 0)
    if (!Number.isFinite(amount) || amount <= 0) {
      setError('Rent amount must be greater than zero.')
      return
    }
    setSaving(true)
    try {
      const saved = await collectPgRent(renter.id, {
        periodMonth: form.periodMonth,
        amount,
        paidOn: form.paidOn,
        note: form.note.trim(),
      })
      toast(`Rent collected for ${formatMonth(form.periodMonth)}`, 'success')
      onSaved(saved)
      onClose()
    } catch (err) {
      setError(err.message || 'Could not collect rent')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="modal-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <form className="modal-card" style={{ maxWidth: 480 }} onSubmit={submit}>
        <div className="modal-head">
          <h3>Collect rent — {renter.name}</h3>
          <button type="button" className="drawer-close" onClick={onClose} aria-label="Close"><X size={16} /></button>
        </div>
        <div className="modal-body">
          <p className="edit-hint">
            Rent only. The deposit was collected once when {renter.name.split(' ')[0]} joined
            ({formatMoney(renter.deposit_held)} still held).
          </p>
          <div className="edit-grid">
            <div className="edit-field">
              <label className="edit-label" htmlFor="pg-rent-month">Rent month</label>
              <input id="pg-rent-month" type="month" value={form.periodMonth} onChange={(e) => set('periodMonth', e.target.value)} />
            </div>
            <div className="edit-field">
              <label className="edit-label" htmlFor="pg-rent-amount">Amount (₹)</label>
              <input id="pg-rent-amount" type="number" min="0" step="0.01" value={form.amount} onChange={(e) => set('amount', e.target.value)} />
            </div>
            <div className="edit-field">
              <label className="edit-label" htmlFor="pg-rent-date">Received on</label>
              <input id="pg-rent-date" type="date" value={form.paidOn} onChange={(e) => set('paidOn', e.target.value)} />
            </div>
            <div className="edit-field">
              <label className="edit-label" htmlFor="pg-rent-note">Note</label>
              <input id="pg-rent-note" value={form.note} onChange={(e) => set('note', e.target.value)} placeholder="UPI / cash reference" />
            </div>
          </div>
          <div className="pg-note" style={{ marginTop: 14 }}>
            <ArrowDownLeft size={15} />
            <span>This is recorded as <b>incoming</b> rent.</span>
          </div>
          {error && <p className="edit-error" style={{ marginTop: 12 }}>{error}</p>}
        </div>
        <div className="modal-foot">
          <button type="button" className="btn-act" onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" className="btn-export" disabled={saving}>
            {saving ? <Loader2 size={14} className="spin" /> : <CheckCircle2 size={14} />} Collect rent
          </button>
        </div>
      </form>
    </div>
  )
}

function CheckoutModal({ renter, onClose, onSaved }) {
  const toast = useToast()
  const [form, setForm] = useState({
    leftOn: todayISO(),
    refundAmount: String(renter.deposit_held || 0),
    note: '',
  })
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }))

  const submit = async (e) => {
    e.preventDefault()
    setError('')
    const refund = Number(form.refundAmount || 0)
    if (!Number.isFinite(refund) || refund < 0) {
      setError('Deposit refund must be a non-negative number.')
      return
    }
    if (refund > renter.deposit_held + 0.005) {
      setError(`Refund cannot be more than the deposit held (${formatMoney(renter.deposit_held)}).`)
      return
    }
    setSaving(true)
    try {
      const saved = await checkoutPgRenter(renter.id, {
        leftOn: form.leftOn,
        refundAmount: refund,
        note: form.note.trim(),
      })
      toast(
        refund > 0
          ? `${renter.name} checked out — deposit ${formatMoney(refund)} refunded`
          : `${renter.name} checked out (no deposit refund)`,
        'success',
      )
      onSaved(saved)
      onClose()
    } catch (err) {
      setError(err.message || 'Could not check out renter')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="modal-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <form className="modal-card" style={{ maxWidth: 480 }} onSubmit={submit}>
        <div className="modal-head">
          <h3>Checkout — {renter.name}</h3>
          <button type="button" className="drawer-close" onClick={onClose} aria-label="Close"><X size={16} /></button>
        </div>
        <div className="modal-body">
          <p className="edit-hint">
            Marking this renter as left closes the tenancy and returns the security deposit.
          </p>
          <div className="edit-grid">
            <div className="edit-field">
              <label className="edit-label" htmlFor="pg-left-on">Leaving date</label>
              <input id="pg-left-on" type="date" value={form.leftOn} onChange={(e) => set('leftOn', e.target.value)} />
            </div>
            <div className="edit-field">
              <label className="edit-label" htmlFor="pg-refund">Deposit refund (₹)</label>
              <input id="pg-refund" type="number" min="0" step="0.01" value={form.refundAmount} onChange={(e) => set('refundAmount', e.target.value)} />
            </div>
            <div className="edit-field edit-wide">
              <label className="edit-label" htmlFor="pg-left-note">Note</label>
              <input id="pg-left-note" value={form.note} onChange={(e) => set('note', e.target.value)} placeholder="Any deduction or handover note" />
            </div>
          </div>
          <div className="pg-note out" style={{ marginTop: 14 }}>
            <ArrowUpRight size={15} />
            <span>
              Deposit held: <b>{formatMoney(renter.deposit_held)}</b>. The refund is recorded as
              <b> outgoing</b> and the renter is marked as left.
            </span>
          </div>
          {error && <p className="edit-error" style={{ marginTop: 12 }}>{error}</p>}
        </div>
        <div className="modal-foot">
          <button type="button" className="btn-act" onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" className="btn-export" disabled={saving}>
            {saving ? <Loader2 size={14} className="spin" /> : <LogOut size={14} />} Checkout &amp; refund
          </button>
        </div>
      </form>
    </div>
  )
}

function DeleteModal({ renter, onClose, onDeleted }) {
  const toast = useToast()
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const submit = async () => {
    setSaving(true)
    try {
      await deletePgRenter(renter.id)
      toast('Renter and their payment history deleted', 'success')
      onDeleted()
      onClose()
    } catch (err) {
      setError(err.message || 'Could not delete renter')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="modal-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="modal-card" style={{ maxWidth: 420 }}>
        <div className="modal-head">
          <h3>Delete renter?</h3>
          <button type="button" className="drawer-close" onClick={onClose} aria-label="Close"><X size={16} /></button>
        </div>
        <div className="modal-body">
          <p className="edit-hint">
            <b>{renter.name}</b> and every deposit / rent / refund entry in their ledger will be
            permanently removed. To keep the history, use Checkout instead.
          </p>
          {error && <p className="edit-error">{error}</p>}
        </div>
        <div className="modal-foot">
          <button type="button" className="btn-act" onClick={onClose} disabled={saving}>Cancel</button>
          <button type="button" className="btn-act danger" onClick={submit} disabled={saving}>
            {saving ? <Loader2 size={14} className="spin" /> : <Trash2 size={14} />} Delete renter
          </button>
        </div>
      </div>
    </div>
  )
}

function RenterDrawer({ renterId, onClose, onEdit, onCollect, onCheckout, onDelete, reloadToken }) {
  const [detail, setDetail] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    setError('')
    getPgRenter(renterId)
      .then((row) => { if (!cancelled) setDetail(row) })
      .catch((err) => { if (!cancelled) setError(err.message || 'Could not load renter') })
    return () => { cancelled = true }
  }, [renterId, reloadToken])

  const payments = detail?.payments || []

  return (
    <div className="drawer-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="drawer" role="dialog" aria-modal="true" aria-label="Renter details">
        <div className="drawer-head">
          <div>
            <h3>{detail?.name || 'Renter'} {detail && <StatusBadge status={detail.status} />}</h3>
            <span className="mono">
              {detail?.room ? `Room ${detail.room} · ` : ''}
              {detail?.phone || 'No phone'}
            </span>
          </div>
          <button type="button" className="drawer-close" onClick={onClose} aria-label="Close"><X size={16} /></button>
        </div>

        <div className="drawer-body">
          {error && <p className="admin-empty">{error}</p>}
          {!detail && !error && <div className="admin-loading"><Loader2 size={22} className="spin" /><p>Loading...</p></div>}

          {detail && (
            <>
              <div className="pg-totals">
                <div>
                  <span className="pg-total-label">Deposit held</span>
                  <strong>{formatMoney(detail.deposit_held)}</strong>
                </div>
                <div>
                  <span className="pg-total-label">Rent collected</span>
                  <strong>{formatMoney(detail.rent_collected)}</strong>
                </div>
                <div>
                  <span className="pg-total-label">Months paid</span>
                  <strong>{detail.rent_months_paid}</strong>
                </div>
              </div>

              <dl className="detail-grid" style={{ marginTop: 16 }}>
                <div className="detail-item">
                  <dt>Joined</dt>
                  <dd>{formatDate(detail.join_date)}</dd>
                </div>
                <div className="detail-item">
                  <dt>Monthly rent</dt>
                  <dd>{formatMoney(detail.monthly_rent)}</dd>
                </div>
                <div className="detail-item">
                  <dt>Deposit taken</dt>
                  <dd>{formatMoney(detail.deposit_collected)}</dd>
                </div>
                <div className="detail-item">
                  <dt>Deposit refunded</dt>
                  <dd>{formatMoney(detail.deposit_refunded_total)}</dd>
                </div>
                <div className="detail-item">
                  <dt>This month</dt>
                  <dd>
                    {detail.rent_paid_this_month
                      ? <>Paid {formatDate(detail.rent_paid_on_this_month)}</>
                      : detail.status === 'active' ? <span style={{ color: '#b45309', fontWeight: 600 }}>Pending</span> : '—'}
                  </dd>
                </div>
                <div className="detail-item">
                  <dt>{detail.status === 'left' ? 'Left on' : 'Status'}</dt>
                  <dd>{detail.status === 'left' ? formatDate(detail.left_on) : 'Staying'}</dd>
                </div>
                {detail.notes && (
                  <div className="detail-item" style={{ gridColumn: '1 / -1' }}>
                    <dt>Notes</dt>
                    <dd>{detail.notes}</dd>
                  </div>
                )}
              </dl>

              <h4 className="pg-ledger-title">
                <Wallet size={15} /> Payment ledger
                <span>{payments.length} {payments.length === 1 ? 'entry' : 'entries'}</span>
              </h4>

              {payments.length === 0 ? (
                <p className="edit-hint">No payments recorded yet.</p>
              ) : (
                <div className="app-table-wrap pg-ledger-wrap">
                  <table className="app-table pg-ledger">
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Type</th>
                        <th>For month</th>
                        <th>Direction</th>
                        <th style={{ textAlign: 'right' }}>Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {payments.map((p) => {
                        const incoming = p.direction === 'in'
                        const typeLabel = p.kind === 'deposit' ? 'Deposit' : p.kind === 'rent' ? 'Rent' : 'Deposit refund'
                        return (
                          <tr key={p.id}>
                            <td>{formatDate(p.paid_on)}</td>
                            <td>{typeLabel}</td>
                            <td>{p.kind === 'rent' ? formatMonth(p.period_month) : '—'}</td>
                            <td>
                              <span className={`pg-dir ${incoming ? 'in' : 'out'}`}>
                                {incoming ? <ArrowDownLeft size={12} /> : <ArrowUpRight size={12} />}
                                {incoming ? 'Incoming' : 'Outgoing'}
                              </span>
                            </td>
                            <td className={`pg-amount ${incoming ? 'in' : 'out'}`} style={{ textAlign: 'right' }}>
                              {incoming ? '+' : '−'}{formatMoney(p.amount)}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </div>

        {detail && (
          <div className="drawer-actions">
            {detail.status === 'active' && (
              <button type="button" className="btn-act verify" onClick={() => onCollect(detail)}>
                <IndianRupee size={14} /> Collect rent
              </button>
            )}
            {detail.status === 'active' && (
              <button type="button" className="btn-act" onClick={() => onCheckout(detail)}>
                <LogOut size={14} /> Checkout / refund deposit
              </button>
            )}
            <button type="button" className="btn-act" onClick={() => onEdit(detail)}>
              <Pencil size={14} /> Edit
            </button>
            <button type="button" className="btn-act danger" onClick={() => onDelete(detail)}>
              <Trash2 size={14} /> Delete
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

export default function PgRenters() {
  const toast = useToast()
  const [rows, setRows] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [status, setStatus] = useState('active')
  const [q, setQ] = useState('')

  const [addOpen, setAddOpen] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const [editing, setEditing] = useState(null)
  const [collectFor, setCollectFor] = useState(null)
  const [checkoutFor, setCheckoutFor] = useState(null)
  const [deleting, setDeleting] = useState(null)
  const [openId, setOpenId] = useState(null)
  const [reloadToken, setReloadToken] = useState(0)

  const load = useCallback(async () => {
    setError('')
    try {
      const data = await listPgRenters()
      setRows(data)
    } catch (err) {
      setRows([])
      setError(err.message || 'Could not load PG renters')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  const all = rows || []
  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return all.filter((r) => {
      if (status !== 'all' && r.status !== status) return false
      if (!needle) return true
      return [r.name, r.phone, r.room].filter(Boolean).some((v) => String(v).toLowerCase().includes(needle))
    })
  }, [all, status, q])

  const counts = useMemo(() => ({
    active: all.filter((r) => r.status === 'active').length,
    left: all.filter((r) => r.status === 'left').length,
    all: all.length,
  }), [all])

  const stats = useMemo(() => {
    const active = all.filter((r) => r.status === 'active')
    return {
      active: active.length,
      depositHeld: active.reduce((sum, r) => sum + (Number(r.deposit_held) || 0), 0),
      rentThisMonth: all.reduce((sum, r) => sum + (Number(r.rent_this_month) || 0), 0),
      pending: active.filter((r) => !r.rent_paid_this_month).length,
    }
  }, [all])

  const handleSaved = useCallback(async () => {
    await load()
    setReloadToken((t) => t + 1)
  }, [load])

  const openDetail = (row) => setOpenId(row.id)

  const startCollect = (row) => {
    setCollectFor(row)
  }

  const startCheckout = (row) => {
    setCheckoutFor(row)
  }

  return (
    <div className="admin-view pg-view">
      <div className="admin-view-head">
        <div>
          <h2>PG Renters</h2>
          <p className="admin-sub">
            Deposit once on joining · rent every month · deposit refunded on leaving
          </p>
        </div>
        <div className="admin-view-head-btns">
          <button type="button" className="btn-act" onClick={load} disabled={loading} title="Reload">
            <RefreshCw size={13} className={loading ? 'spin' : ''} /> Reload
          </button>
          <button type="button" className="btn-act" onClick={() => setImportOpen(true)} title="Import renters from an Excel or CSV sheet">
            <UploadCloud size={14} /> Import Excel
          </button>
          <button type="button" className="btn-export" onClick={() => setAddOpen(true)}>
            <Plus size={14} /> Add renter
          </button>
        </div>
      </div>

      <div className="stat-grid" style={{ marginBottom: 16 }}>
        <StatCard icon={<Users size={20} />} label="Active renters" value={stats.active} color="#0284c7" />
        <StatCard icon={<Wallet size={20} />} label="Deposit held" value={formatMoney(stats.depositHeld)} sub="Refundable when they leave" color="#1d4ed8" />
        <StatCard icon={<ArrowDownLeft size={20} />} label="Rent collected this month" value={formatMoney(stats.rentThisMonth)} color="#15803d" />
        <StatCard icon={<BedDouble size={20} />} label="Rent pending this month" value={stats.pending} sub="Active renters not paid yet" color="#b45309" />
      </div>

      <div className="app-toolbar">
        <div className="search-box">
          <Search size={15} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name, phone or room..." />
        </div>
        <div className="status-chips">
          {STATUS_FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              className={`chip ${status === f.key ? 'active' : ''}`}
              onClick={() => setStatus(f.key)}
            >
              {f.label} <span>{counts[f.key]}</span>
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="sevak-panel-err" style={{ marginBottom: 14 }}>
          <span>Could not load PG renters: {error}.</span>
          <button className="btn-act" onClick={load} style={{ marginLeft: 'auto' }}>
            <RefreshCw size={13} /> Retry
          </button>
        </div>
      )}

      {loading && !rows ? (
        <div className="admin-loading"><Loader2 size={24} className="spin" /><p>Loading PG renters...</p></div>
      ) : filtered.length === 0 ? (
        <div className="app-table-wrap">
          <div className="admin-empty-block app-empty">
            <Inbox size={34} />
            <p className="empty-title">{q ? 'No renters match your search' : status === 'left' ? 'No renters have left yet' : 'No PG renters yet'}</p>
            <p className="empty-sub">
              {q
                ? 'Try a different name, phone number or room.'
                : 'Add a renter to record their deposit and first month rent.'}
            </p>
            {!q && status !== 'left' && (
              <button className="btn-view" onClick={() => setAddOpen(true)}>Add the first renter</button>
            )}
          </div>
        </div>
      ) : (
        <div className="app-table-wrap app-table-desktop">
          <table className="app-table">
            <thead>
              <tr>
                <th>Renter</th>
                <th>Room</th>
                <th>Joined</th>
                <th>Rent / month</th>
                <th>Deposit held</th>
                <th>This month</th>
                <th>Status</th>
                <th className="col-actions">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((r) => (
                <tr key={r.id} className="app-row" onClick={() => openDetail(r)} style={{ cursor: 'pointer' }}>
                  <td>
                    <div className="cell-name">
                      <div>
                        <strong>{r.name}</strong>
                        <small style={{ display: 'block', color: 'var(--muted)' }}>{r.phone || 'No phone'}</small>
                      </div>
                    </div>
                  </td>
                  <td>{r.room || '—'}</td>
                  <td>{formatDate(r.join_date)}</td>
                  <td>{formatMoney(r.monthly_rent)}</td>
                  <td>{formatMoney(r.deposit_held)}</td>
                  <td>
                    {r.status !== 'active'
                      ? <span className="pg-muted">—</span>
                      : r.rent_paid_this_month
                        ? <span className="pg-paid"><CheckCircle2 size={13} /> Paid</span>
                        : <span className="pg-due">Pending</span>}
                  </td>
                  <td><StatusBadge status={r.status} /></td>
                  <td className="actions-cell" onClick={(e) => e.stopPropagation()}>
                    {r.status === 'active' && (
                      <button type="button" className="btn-view" onClick={() => startCollect(r)} title="Collect this month's rent">
                        <IndianRupee size={12} /> Rent
                      </button>
                    )}
                    {r.status === 'active' && (
                      <button type="button" className="btn-view" onClick={() => startCheckout(r)} title="Mark as left and refund the deposit">
                        <LogOut size={12} /> Checkout
                      </button>
                    )}
                    <button type="button" className="btn-view" onClick={() => { setEditing(r) }} title="Edit renter">
                      <Pencil size={12} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {addOpen && (
        <RenterFormModal
          onClose={() => setAddOpen(false)}
          onSaved={handleSaved}
        />
      )}

      {importOpen && (
        <PgImportModal
          onClose={() => setImportOpen(false)}
          onImported={handleSaved}
        />
      )}

      {editing && (
        <RenterFormModal
          renter={editing}
          onClose={() => setEditing(null)}
          onSaved={handleSaved}
        />
      )}

      {collectFor && (
        <CollectRentModal
          renter={collectFor}
          onClose={() => setCollectFor(null)}
          onSaved={handleSaved}
        />
      )}

      {checkoutFor && (
        <CheckoutModal
          renter={checkoutFor}
          onClose={() => setCheckoutFor(null)}
          onSaved={handleSaved}
        />
      )}

      {deleting && (
        <DeleteModal
          renter={deleting}
          onClose={() => setDeleting(null)}
          onDeleted={() => {
            setOpenId(null)
            handleSaved()
          }}
        />
      )}

      {openId && (
        <RenterDrawer
          renterId={openId}
          reloadToken={reloadToken}
          onClose={() => setOpenId(null)}
          onEdit={(row) => { setOpenId(null); setEditing(row) }}
          onCollect={(row) => setCollectFor(row)}
          onCheckout={(row) => setCheckoutFor(row)}
          onDelete={(row) => setDeleting(row)}
        />
      )}
    </div>
  )
}
