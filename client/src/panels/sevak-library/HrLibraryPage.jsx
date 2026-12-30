import { useCallback, useEffect, useMemo, useState } from 'react'
import { ToastProvider, useToast } from './toast.jsx'
import {
  listApplications, updateApplication, renewApplication, removeApplication,
  getPhotoUrls, listCoupons, createCoupon, updateCoupon, deleteCoupon, sendCouponEmail,
  exportApplicationsCsv,
} from './api.js'
import { pdfMemberDoc } from './MembershipFormDoc.jsx'
import { formatINR, formatDate, computeEndDate, planDisplayName, planQuantityOf, todayISO } from './formUtils.js'
import { MEMBERSHIP_PRICES } from './formConfig.js'
import { daysUntil, membershipStatus, statusMeta } from './meta.js'
import './hrLibrary.css'

const DAY_MS = 86400000
const PLAN_OPTIONS = Object.keys(MEMBERSHIP_PRICES)
const PLAN_UNITS = {
  Daily: { one: 'day', many: 'days' },
  Monthly: { one: 'month', many: 'months' },
  Quarterly: { one: 'quarter', many: 'quarters' },
  'Half-Yearly': { one: 'half-year', many: 'half-years' },
  Annual: { one: 'year', many: 'years' },
  Yearly: { one: 'year', many: 'years' },
}
const COUPON_FILTERS = [
  { key: 'ALL', label: 'All' },
  { key: 'ACTIVE', label: 'Active' },
  { key: 'EXPIRED', label: 'Expired' },
  { key: 'USED', label: 'Used up' },
  { key: 'INACTIVE', label: 'Inactive' },
]
const COUPON_STATUS = {
  active: { label: 'Active', cls: 'is-sky' },
  expired: { label: 'Expired', cls: 'is-gray' },
  used: { label: 'Used up', cls: 'is-gray' },
  inactive: { label: 'Inactive', cls: 'is-gray' },
}

/* ───────────── helpers ───────────── */

const fmt = (n) => formatINR(n)
const fmtInt = (n) => Number(n || 0).toLocaleString('en-IN')
const initialOf = (name) => String(name || '').trim().charAt(0).toUpperCase() || '?'
const planOf = (row) => row?.membership_type || row?.data?.membershipType || ''
const isPaidStatus = (s) => s === 'APPROVED' || s === 'VERIFIED'

const formatMobile = (m) => {
  const digits = String(m || '').replace(/\D/g, '')
  if (!digits) return '—'
  if (digits.length === 10) return `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`
  return String(m)
}

const shortDay = (iso) => {
  const f = formatDate(iso)
  return f === '—' ? '—' : f.slice(0, 6)
}
const validityRange = (row) => {
  if (!row.start_date && !row.end_date) return '—'
  return `${shortDay(row.start_date)} → ${formatDate(row.end_date)}`
}

const remainingPct = (row) => {
  const d = daysUntil(row.end_date)
  if (!row.start_date || !row.end_date || d == null) return 0
  const start = new Date(`${String(row.start_date).slice(0, 10)}T00:00:00`).getTime()
  const end = new Date(`${String(row.end_date).slice(0, 10)}T00:00:00`).getTime()
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return 0
  const total = Math.round((end - start) / DAY_MS)
  if (total <= 0) return 0
  const left = Math.max(0, Math.min(total, d))
  return Math.max(0, Math.min(100, Math.round((left / total) * 100)))
}

const couponStatusOf = (c) => {
  const today = todayISO()
  if (c.valid_until && c.valid_until < today) return 'expired'
  if (!c.active) return 'inactive'
  if (c.max_uses != null && (c.uses_count || 0) >= c.max_uses) return 'used'
  return 'active'
}
const couponDiscountLabel = (c) => (c.discount_type === 'flat' ? `₹${c.discount_value} off` : `${c.discount_value}% off`)
const couponValidity = (c) => {
  if (c.valid_from && c.valid_until) return `${formatDate(c.valid_from)} → ${formatDate(c.valid_until)}`
  if (c.valid_from) return `From ${formatDate(c.valid_from)}`
  if (c.valid_until) return `Until ${formatDate(c.valid_until)}`
  return 'No expiry'
}
const randomCouponCode = () => {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  let code = 'SEV'
  for (let i = 0; i < 4; i++) code += chars[Math.floor(Math.random() * chars.length)]
  return code
}
const blankCouponForm = () => ({
  code: '', description: '', discount_type: 'percent', discount_value: '',
  min_fee: '', valid_from: '', valid_until: '', max_uses: '', active: true,
})

/* ───────────── renewal history ───────────── */

function RenewalHistory({ row }) {
  const list = Array.isArray(row?.renewal_payments) ? [...row.renewal_payments] : []
  list.sort((a, b) => String(b?.date || '').localeCompare(String(a?.date || '')))
  if (!list.length) {
    return (
      <div className="hll-renew-empty">
        No renewals recorded yet for this membership.
      </div>
    )
  }
  return (
    <div className="hll-renew-list">
      {list.map((p, i) => {
        const amount = Number(p?.amount) || 0
        const discount = Number(p?.discount) || 0
        const fee = p?.fee != null && p.fee !== '' ? Number(p.fee) : amount + discount
        return (
          <div key={i} className="hll-renew-item">
            <div className="hll-renew-top">
              <div className="hll-renew-title">
                <span className="hll-renew-no">#{list.length - i}</span>
                <b>{p?.plan || planOf(row) || 'Membership'} renewal</b>
              </div>
              <span className="hll-pill is-sky">{fmt(amount)}</span>
            </div>
            <div className="hll-renew-meta">
              <span><i>Date</i>{formatDate(p?.date)}</span>
              <span><i>Fee</i>{fmt(fee)}</span>
              {discount > 0 && <span><i>Discount</i>{fmt(discount)}</span>}
              <span><i>UTR</i>{p?.txn || '—'}</span>
              {(p?.start_date || p?.end_date) && (
                <span className="is-wide"><i>Period</i>{formatDate(p?.start_date)} → {formatDate(p?.end_date)}</span>
              )}
            </div>
          </div>
        )
      })}
    </div>
  )
}

/* ───────────── main view ───────────── */

function LibraryView() {
  const toast = useToast()
  const [tab, setTab] = useState('applications')
  const [rows, setRows] = useState(null)
  const [error, setError] = useState('')

  // Application directory controls
  const [memberSearch, setMemberSearch] = useState('')
  const [memberPill, setMemberPill] = useState('all')
  const [planFilter, setPlanFilter] = useState('all')

  // Drawer
  const [selectedId, setSelectedId] = useState(null)
  const [drawerMode, setDrawerMode] = useState('overview')
  const [editForm, setEditForm] = useState(null)
  const [busy, setBusy] = useState('')
  const [photoCache, setPhotoCache] = useState({})

  // Coupons
  const [coupons, setCoupons] = useState(null)
  const [couponError, setCouponError] = useState('')
  const [couponQ, setCouponQ] = useState('')
  const [couponFilter, setCouponFilter] = useState('ALL')
  const [couponFormOpen, setCouponFormOpen] = useState(false)
  const [couponEditing, setCouponEditing] = useState(null)
  const [couponForm, setCouponForm] = useState(blankCouponForm)
  const [couponFormErr, setCouponFormErr] = useState({})
  const [couponSaving, setCouponSaving] = useState(false)
  const [sendCoupon, setSendCoupon] = useState(null)
  const [sendQ, setSendQ] = useState('')
  const [sendSelected, setSendSelected] = useState(() => new Set())
  const [sendBusy, setSendBusy] = useState(false)
  const [couponBusyId, setCouponBusyId] = useState(null)

  const load = useCallback(async () => {
    setError('')
    try {
      const res = await listApplications({ limit: 200 })
      setRows(Array.isArray(res?.data) ? res.data : [])
    } catch (e) {
      setRows([])
      setError(e.message || 'Could not load Sevak Library data')
    }
  }, [])

  const loadCoupons = useCallback(async () => {
    setCouponError('')
    try {
      setCoupons(await listCoupons())
    } catch (e) {
      setCoupons([])
      setCouponError(e.message || 'Could not load coupons')
    }
  }, [])

  useEffect(() => { load() }, [load])
  useEffect(() => { if (tab === 'coupons' && coupons === null) loadCoupons() }, [tab, coupons, loadCoupons])

  // Esc closes drawer / modals, and lock body scroll while the drawer is open.
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'Escape') return
      if (sendCoupon) { setSendCoupon(null); return }
      if (couponFormOpen) { setCouponFormOpen(false); return }
      if (selectedId != null) setSelectedId(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selectedId, couponFormOpen, sendCoupon])

  useEffect(() => {
    if (selectedId == null) return undefined
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = prev }
  }, [selectedId])

  const allRows = rows || []

  /* ── hero metrics ── */
  const hero = useMemo(() => {
    const now = new Date()
    const monthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
    const paidRows = allRows.filter((r) => isPaidStatus(r.status))
    const revenue = paidRows.reduce((s, r) => s + (Number(r.membership_fee) || 0) + (Number(r.renewal_fees) || 0), 0)
    const thisMonth = paidRows
      .filter((r) => String(r.created_at || '').slice(0, 7) === monthKey)
      .reduce((s, r) => s + (Number(r.membership_fee) || 0) + (Number(r.renewal_fees) || 0), 0)
    const total = allRows.length
    const newCount = allRows.filter((r) => {
      const t = new Date(r.created_at || '').getTime()
      return Number.isFinite(t) && t >= Date.now() - 7 * DAY_MS
    }).length
    const ongoing = allRows.filter((r) => membershipStatus(r) === 'active').length
    const expired = allRows.filter((r) => r.status === 'APPROVED' && (daysUntil(r.end_date) ?? 0) < 0).length
    return { revenue, thisMonth, total, newCount, ongoing, expired }
  }, [allRows])

  // Renewals queue only surfaces the most urgent memberships: 2 days or less left.
  const expiringSoon = useMemo(() => allRows
    .filter((r) => r.status === 'APPROVED')
    .map((r) => ({ row: r, days: daysUntil(r.end_date) }))
    .filter((x) => x.days != null && x.days >= 0 && x.days <= 2)
    .sort((a, b) => a.days - b.days), [allRows])

  /* ── membership directory ── */
  const planOptions = useMemo(
    () => [...new Set(allRows.map(planOf).filter(Boolean))].sort(),
    [allRows]
  )

  const currentMembers = useMemo(
    () => allRows.filter((r) => r.status === 'APPROVED' && (daysUntil(r.end_date) ?? -1) >= 0),
    [allRows]
  )

  const directoryRows = useMemo(() => {
    const q = memberSearch.trim().toLowerCase()
    const qDigits = q.replace(/\D/g, '')
    return currentMembers.filter((r) => {
      const d = daysUntil(r.end_date) ?? 0
      if (memberPill === 'active' && d <= 14) return false
      if (memberPill === 'expiring' && d > 14) return false
      if (planFilter !== 'all' && planOf(r) !== planFilter) return false
      if (!q) return true
      const textHit = [r.full_name, r.ref, r.email, r.mobile, r.membership_id, planOf(r)]
        .some((v) => String(v || '').toLowerCase().includes(q))
      const phoneHit = qDigits.length >= 3 && String(r.mobile || '').replace(/\D/g, '').includes(qDigits)
      return textHit || phoneHit
    }).sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')))
  }, [currentMembers, memberSearch, memberPill, planFilter])

  const exportCsvNow = () => {
    const csv = exportApplicationsCsv(directoryRows)
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'sevak-library-members.csv'
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
    toast(`Exported ${directoryRows.length} member${directoryRows.length === 1 ? '' : 's'}.`)
  }

  /* ── payment gateway reconciliation (derived from application payments) ── */
  const pgStats = useMemo(() => {
    const paid = allRows.filter((r) => isPaidStatus(r.status))
    const totalPaid = paid.reduce((s, r) => s + (Number(r.membership_fee) || 0) + (Number(r.renewal_fees) || 0), 0)
    const isOffline = (r) => {
      const t = String(r.transaction_id || '').trim().toLowerCase()
      return !t || t === 'cash' || t === '.'
    }
    const offline = paid.filter(isOffline).reduce((s, r) => s + (Number(r.membership_fee) || 0) + (Number(r.renewal_fees) || 0), 0)
    const pendingCount = allRows.filter((r) => r.status === 'PAYMENT_SUBMITTED').length
    return { gateway: totalPaid - offline, offline, pendingCount, totalPaid }
  }, [allRows])

  /* ── drawer ── */
  const selected = selectedId == null ? null : allRows.find((r) => r.id === selectedId) || null

  const openDrawer = (row) => {
    setSelectedId(row.id)
    setDrawerMode('overview')
    setEditForm(null)
  }
  const closeDrawer = () => {
    setSelectedId(null)
    setEditForm(null)
    setDrawerMode('overview')
  }

  const startEdit = () => {
    if (!selected) return
    const d = selected.data || {}
    setEditForm({
      membershipType: planOf(selected) || 'Monthly',
      planQuantity: String(planQuantityOf(selected) || 1),
      fullName: selected.full_name || d.fullName || '',
      guardianName: d.guardianName || '',
      city: d.city || '',
      pinCode: d.pinCode || '',
    })
    setDrawerMode('edit')
  }

  const editPlan = editForm?.membershipType || 'Monthly'
  const editQty = Math.max(1, parseInt(editForm?.planQuantity, 10) || 1)
  const editUnit = PLAN_UNITS[editPlan] || { one: 'unit', many: 'units' }
  const editActualFee = (Number(MEMBERSHIP_PRICES[editPlan]) || 0) * editQty

  const saveEdit = async () => {
    if (!selected || !editForm || busy) return
    if (!String(editForm.fullName || '').trim()) { toast('Full name is required', 'error'); return }
    if (editForm.pinCode && !/^\d{6}$/.test(String(editForm.pinCode).trim())) { toast('PIN Code must be 6 digits', 'error'); return }
    setBusy('save')
    try {
      const d = selected.data || {}
      const plan = editForm.membershipType
      const qty = Math.max(1, parseInt(editForm.planQuantity, 10) || 1)
      const startDate = selected.start_date || d.startDate || todayISO()
      const price = Number(MEMBERSHIP_PRICES[plan] || 0) * qty
      const discount = Number(selected.discount_amount) || 0
      const payload = {
        ...d,
        membershipType: plan,
        planQuantity: String(qty),
        fullName: String(editForm.fullName).trim(),
        guardianName: String(editForm.guardianName || '').trim(),
        city: String(editForm.city || '').trim(),
        pinCode: String(editForm.pinCode || '').trim(),
        startDate,
        endDate: computeEndDate(startDate, plan, qty) || selected.end_date || d.endDate || '',
        membershipFee: Math.max(0, price - discount),
        transactionId: selected.transaction_id || d.transactionId || '',
        emailAddress: selected.email || d.emailAddress || '',
        mobileNumber: selected.mobile || d.mobileNumber || '',
      }
      await updateApplication(
        selected.id,
        payload,
        selected.transaction_id || payload.transactionId || '',
        {},
        Array.isArray(selected.renewal_payments) ? selected.renewal_payments : []
      )
      toast('Application details updated.')
      setDrawerMode('overview')
      setEditForm(null)
      await load()
    } catch (e) {
      toast(e.message || 'Could not update the application', 'error')
    } finally {
      setBusy('')
    }
  }

  const renewSelected = async () => {
    if (!selected || busy) return
    if (selected.status !== 'APPROVED') { toast('Only approved memberships can be renewed', 'error'); return }
    const txn = window.prompt(`Renew ${selected.full_name}'s ${planOf(selected) || 'membership'} membership.\nEnter transaction / UTR id:`, 'cash')
    if (txn === null) return
    const clean = txn.trim()
    if (!clean) { toast('Transaction / UTR id is required', 'error'); return }
    setBusy('renew')
    try {
      const plan = planOf(selected) || 'Monthly'
      const fee = Number(MEMBERSHIP_PRICES[plan]) || Number(selected.membership_fee) || 0
      const updated = await renewApplication(selected.id, {
        fee, discountAmount: 0, membershipType: plan, transactionId: clean,
      })
      toast(updated?.end_date ? `Membership renewed until ${formatDate(updated.end_date)}.` : 'Membership renewed.')
      await load()
    } catch (e) {
      toast(e.message || 'Could not renew the membership', 'error')
    } finally {
      setBusy('')
    }
  }

  const downloadSelectedPdf = async () => {
    if (!selected || busy) return
    setBusy('pdf')
    try {
      const urls = await getPhotoUrls(selected.id, 'data')
      await pdfMemberDoc([selected], [urls || null])
      toast('Membership registration PDF downloaded.')
    } catch (e) {
      toast(`Could not generate PDF: ${e.message}`, 'error')
    } finally {
      setBusy('')
    }
  }

  const deleteSelected = async () => {
    if (!selected || busy) return
    if (!window.confirm(`Delete application for ${selected.full_name}? This cannot be undone.`)) return
    setBusy('delete')
    try {
      await removeApplication(selected.id)
      toast('Application deleted.')
      closeDrawer()
      await load()
    } catch (e) {
      toast(e.message || 'Could not delete the application', 'error')
    } finally {
      setBusy('')
    }
  }

  const openDocument = async (kind) => {
    if (!selected) return
    const cached = photoCache[selected.id]
    try {
      let urls = cached
      if (!urls) {
        urls = await getPhotoUrls(selected.id)
        setPhotoCache((prev) => ({ ...prev, [selected.id]: urls || {} }))
      }
      const url = urls && urls[kind]
      if (!url) { toast('This document is not available.', 'error'); return }
      window.open(url, '_blank', 'noopener,noreferrer')
    } catch (e) {
      toast(e.message || 'Could not open the document', 'error')
    }
  }

  const statusSteps = useMemo(() => {
    const s = selected?.status || ''
    const done = [
      true,
      ['PAYMENT_SUBMITTED', 'VERIFIED', 'APPROVED'].includes(s),
      ['VERIFIED', 'APPROVED'].includes(s),
      s === 'APPROVED',
    ]
    return [
      { label: 'Submitted', icon: 'task_alt', done: done[0] },
      { label: 'Payment', icon: 'payments', done: done[1] },
      { label: 'Verified', icon: 'verified_user', done: done[2] },
      { label: 'Approved', icon: 'verified', done: done[3] },
    ]
  }, [selected])

  /* ── coupons ── */
  const couponStats = useMemo(() => {
    const list = coupons || []
    const today = todayISO()
    const soon = new Date(Date.now() + 7 * DAY_MS).toISOString().slice(0, 10)
    return {
      total: list.length,
      active: list.filter((c) => couponStatusOf(c) === 'active').length,
      expiring: list.filter((c) => c.valid_until && c.valid_until >= today && c.valid_until <= soon).length,
      redemptions: list.reduce((s, c) => s + (Number(c.uses_count) || 0), 0),
    }
  }, [coupons])

  const couponCounts = useMemo(() => {
    const counts = { ALL: 0, ACTIVE: 0, EXPIRED: 0, USED: 0, INACTIVE: 0 }
    ;(coupons || []).forEach((c) => {
      counts.ALL += 1
      const st = couponStatusOf(c)
      if (st === 'active') counts.ACTIVE += 1
      else if (st === 'expired') counts.EXPIRED += 1
      else if (st === 'used') counts.USED += 1
      else counts.INACTIVE += 1
    })
    return counts
  }, [coupons])

  const filteredCoupons = useMemo(() => {
    const q = couponQ.trim().toLowerCase()
    return (coupons || []).filter((c) => {
      if (couponFilter !== 'ALL' && couponStatusOf(c).toUpperCase() !== couponFilter) return false
      if (!q) return true
      return [c.code, c.description, c.discount_type, String(c.discount_value)]
        .some((v) => String(v || '').toLowerCase().includes(q))
    })
  }, [coupons, couponQ, couponFilter])

  const openCreateCoupon = () => {
    setCouponEditing(null)
    setCouponForm({ ...blankCouponForm(), code: randomCouponCode() })
    setCouponFormErr({})
    setCouponFormOpen(true)
  }
  const openEditCoupon = (c) => {
    setCouponEditing(c)
    setCouponForm({
      code: c.code || '',
      description: c.description || '',
      discount_type: c.discount_type || 'percent',
      discount_value: c.discount_value != null ? String(c.discount_value) : '',
      min_fee: c.min_fee != null ? String(c.min_fee) : '',
      valid_from: c.valid_from ? String(c.valid_from).slice(0, 10) : '',
      valid_until: c.valid_until ? String(c.valid_until).slice(0, 10) : '',
      max_uses: c.max_uses != null ? String(c.max_uses) : '',
      active: c.active !== false,
    })
    setCouponFormErr({})
    setCouponFormOpen(true)
  }
  const setCouponField = (k, v) => setCouponForm((prev) => ({ ...prev, [k]: v }))

  const saveCoupon = async () => {
    if (couponSaving) return
    const errs = {}
    const code = String(couponForm.code || '').trim().toUpperCase()
    if (!code) errs.code = 'Coupon code is required.'
    else if ((coupons || []).some((c) => c.id !== (couponEditing && couponEditing.id) && String(c.code).toUpperCase() === code)) {
      errs.code = 'This coupon code already exists.'
    }
    if (!couponForm.discount_value || Number(couponForm.discount_value) <= 0) errs.discount_value = 'Enter a discount greater than 0.'
    if (couponForm.valid_from && couponForm.valid_until && couponForm.valid_until < couponForm.valid_from) {
      errs.valid_until = 'End date cannot be before the start date.'
    }
    if (couponForm.max_uses !== '' && Number(couponForm.max_uses) < 0) errs.max_uses = 'Max uses cannot be negative.'
    setCouponFormErr(errs)
    if (Object.values(errs).some(Boolean)) return
    const payload = {
      code,
      description: String(couponForm.description || '').trim() || null,
      discount_type: couponForm.discount_type,
      discount_value: Number(couponForm.discount_value),
      min_fee: couponForm.min_fee !== '' ? Number(couponForm.min_fee) : null,
      valid_from: couponForm.valid_from || null,
      valid_until: couponForm.valid_until || null,
      max_uses: couponForm.max_uses !== '' ? Number(couponForm.max_uses) : null,
      active: !!couponForm.active,
    }
    setCouponSaving(true)
    try {
      if (couponEditing) {
        await updateCoupon(couponEditing.id, payload)
        toast('Coupon updated.')
      } else {
        await createCoupon(payload)
        toast('Coupon created.')
      }
      setCouponFormOpen(false)
      await loadCoupons()
    } catch (e) {
      toast(e.message || 'Could not save the coupon', 'error')
    } finally {
      setCouponSaving(false)
    }
  }

  const toggleCoupon = async (c) => {
    setCouponBusyId(c.id)
    try {
      await updateCoupon(c.id, { active: !c.active })
      toast(c.active ? 'Coupon deactivated.' : 'Coupon activated.')
      await loadCoupons()
    } catch (e) {
      toast(e.message || 'Could not update the coupon', 'error')
    } finally {
      setCouponBusyId(null)
    }
  }

  const removeCoupon = async (c) => {
    if (!window.confirm(`Delete coupon ${c.code}? This cannot be undone.`)) return
    setCouponBusyId(c.id)
    try {
      await deleteCoupon(c.id)
      toast('Coupon deleted.')
      await loadCoupons()
    } catch (e) {
      toast(e.message || 'Could not delete the coupon', 'error')
    } finally {
      setCouponBusyId(null)
    }
  }

  const couponMembers = useMemo(
    () => allRows.filter((r) => r.status === 'APPROVED' && r.email),
    [allRows]
  )
  const sendMembers = useMemo(() => {
    const q = sendQ.trim().toLowerCase()
    if (!q) return couponMembers
    return couponMembers.filter((r) => [r.full_name, r.email, r.mobile].some((v) => String(v || '').toLowerCase().includes(q)))
  }, [couponMembers, sendQ])

  const openSendCoupon = (c) => {
    setSendCoupon(c)
    setSendQ('')
    setSendSelected(new Set())
  }
  const toggleSendMember = (id) => {
    setSendSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }
  const doSendCoupon = async () => {
    const ids = [...sendSelected]
    if (!sendCoupon || ids.length === 0) { toast('Select at least one member.', 'error'); return }
    if (sendBusy) return
    setSendBusy(true)
    try {
      const res = await sendCouponEmail(sendCoupon.id, ids)
      const results = res.results || []
      const sent = results.filter((r) => r.sent).length
      toast(`Coupon sent to ${sent} of ${results.length} member(s).`)
      setSendCoupon(null)
      await loadCoupons()
    } catch (e) {
      toast(e.message || 'Could not send the coupon', 'error')
    } finally {
      setSendBusy(false)
    }
  }

  /* ── initial load skeleton ── */
  if (rows === null) {
    return (
      <div className="hll-page" aria-busy="true" aria-label="Loading Sevak Library">
        <header className="hll-head">
          <div className="hll-head-copy">
            <span className="hll-eyebrow"><span className="material-symbols-outlined" aria-hidden="true">menu_book</span>SEVAK LIBRARY · BEING SEVAK CHARITABLE TRUST</span>
          </div>
          <span className="hll-sk" style={{ width: 330, height: 42, borderRadius: 12 }} />
        </header>
        <div className="hll-hero-grid">
          <div className="hll-hero-main"><span className="hll-sk" style={{ width: 220, height: 38 }} /></div>
          <div className="hll-hero-side"><span className="hll-sk" style={{ width: '100%', height: 120, borderRadius: 12 }} /></div>
        </div>
        <div className="hll-dir-card">
          <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <span className="hll-sk" style={{ width: 240, height: 18 }} />
            {[0, 1, 2, 3, 4].map((i) => (
              <span key={i} className="hll-sk" style={{ width: '100%', height: 56, borderRadius: 10 }} />
            ))}
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="hll-page">
      <header className="hll-head">
        <div className="hll-head-copy">
          <span className="hll-eyebrow">
            <span className="material-symbols-outlined" aria-hidden="true">menu_book</span>
            SEVAK LIBRARY · BEING SEVAK CHARITABLE TRUST
          </span>
        </div>
        <div className="hll-tabs" role="tablist" aria-label="Library workspace views">
          <button
            type="button" role="tab" aria-selected={tab === 'applications'}
            className={`hll-tab${tab === 'applications' ? ' is-active' : ''}`}
            onClick={() => setTab('applications')}
          >
            <span className="material-symbols-outlined" aria-hidden="true">assignment_ind</span>
            <span>Applications</span>
          </button>
          <button
            type="button" role="tab" aria-selected={tab === 'pg'}
            className={`hll-tab${tab === 'pg' ? ' is-active' : ''}`}
            onClick={() => setTab('pg')}
          >
            <span className="material-symbols-outlined" aria-hidden="true">account_balance</span>
            <span>PG</span>
          </button>
          <button
            type="button" role="tab" aria-selected={tab === 'coupons'}
            className={`hll-tab${tab === 'coupons' ? ' is-active' : ''}`}
            onClick={() => setTab('coupons')}
          >
            <span className="material-symbols-outlined" aria-hidden="true">sell</span>
            <span>Coupons</span>
          </button>
        </div>
      </header>

      {error && tab !== 'pg' && (
        <div className="hll-error" role="alert">
          <span className="material-symbols-outlined" aria-hidden="true">warning</span>
          <span>Could not load Sevak Library data: {error}.</span>
          <button type="button" className="hll-btn is-sm" onClick={load}>Retry</button>
        </div>
      )}

      {/* ═══════════ APPLICATIONS ═══════════ */}
      {tab === 'applications' && (
        <section className="hll-panel" aria-label="Membership applications">
          <div className="hll-hero-grid">
            {/* Revenue & Membership Pulse */}
            <div className="hll-hero-main">
              <div className="hll-hero-top">
                <div className="hll-hero-copy">
                  <span className="hll-kicker is-primary">REVENUE COLLECTED</span>
                  <div className="hll-hero-amount-row">
                    <span className="hll-hero-amount">{fmt(hero.revenue)}</span>
                    <span className="hll-tag is-soft">+{fmt(hero.thisMonth)} this month</span>
                  </div>
                  <span className="hll-hero-sub">Membership + renewal fees · Being Sevak Charitable Trust</span>
                </div>
                <span className="hll-hero-ico"><span className="material-symbols-outlined" aria-hidden="true">currency_rupee</span></span>
              </div>

              <div className="hll-pulse">
                <div className="hll-pulse-bar" role="img" aria-label="Membership ratio">
                  <span className="is-primary" style={{ width: `${hero.total ? (hero.ongoing / hero.total) * 100 : 0}%` }} />
                  <span className="is-muted" style={{ width: `${hero.total ? (hero.expired / hero.total) * 100 : 0}%` }} />
                </div>
                <div className="hll-counters">
                  <div className="hll-counter">
                    <span className="hll-kicker">TOTAL</span>
                    <div><b>{hero.total}</b><span>{hero.newCount} new</span></div>
                  </div>
                  <div className="hll-counter">
                    <span className="hll-kicker is-primary">ONGOING</span>
                    <div><b>{hero.ongoing}</b><span>Active</span></div>
                  </div>
                  <div className="hll-counter">
                    <span className="hll-kicker is-red">EXPIRED</span>
                    <div><b>{hero.expired}</b><span>Past expiry</span></div>
                  </div>
                </div>
              </div>
            </div>

            {/* Expiring Soon */}
            <div className="hll-hero-side">
              <div className="hll-side-head">
                <div>
                  <span className="hll-kicker is-amber">RENEWALS QUEUE</span>
                  <h2>Expiring Soon</h2>
                </div>
                <span className="hll-pill is-amber">{expiringSoon.length} due</span>
              </div>
              <div className="hll-exp-list">
                {expiringSoon.length === 0 && (
                  <span className="hll-muted-line">No renewals due in the next 2 days.</span>
                )}
                {expiringSoon.map(({ row, days }) => (
                  <button key={row.id} type="button" className="hll-exp-row" onClick={() => openDrawer(row)}>
                    <span className="hll-exp-copy">
                      <b>{row.full_name}</b>
                      <span>Expires {formatDate(row.end_date)}</span>
                    </span>
                    <span className={`hll-chip ${days <= 7 ? 'is-red' : 'is-amber'}`}>
                      {days === 0 ? 'Today' : `${days}d left`}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Membership Directory */}
          <div className="hll-dir-card">
            <div className="hll-dir-head">
              <div className="hll-dir-top">
                <div className="hll-dir-title">
                  <h2>Membership Directory</h2>
                  <span className="hll-pill is-neutral">{directoryRows.length} active shown · {hero.total} total</span>
                </div>
                <button type="button" className="hll-btn is-primary-outline" onClick={exportCsvNow}>
                  <span className="material-symbols-outlined" aria-hidden="true">download</span>
                  <span>Export CSV</span>
                </button>
              </div>

              <div className="hll-dir-tools">
                <label className="hll-search">
                  <span className="material-symbols-outlined" aria-hidden="true">search</span>
                  <input
                    type="search"
                    placeholder="Search by name, reference, email, or phone..."
                    aria-label="Search library applications"
                    value={memberSearch}
                    onChange={(e) => setMemberSearch(e.target.value)}
                  />
                </label>
                <div className="hll-dir-filters">
                  <div className="hll-pillgroup" role="group" aria-label="Filter members by status">
                    {[
                      { key: 'all', label: 'All' },
                      { key: 'active', label: 'Active' },
                      { key: 'expiring', label: 'Expiring' },
                    ].map((p) => (
                      <button
                        key={p.key} type="button"
                        aria-pressed={memberPill === p.key}
                        className={memberPill === p.key ? 'is-active' : ''}
                        onClick={() => setMemberPill(p.key)}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                  <select value={planFilter} onChange={(e) => setPlanFilter(e.target.value)} aria-label="Filter members by plan">
                    <option value="all">All plans</option>
                    {planOptions.map((p) => <option key={p} value={p}>{p}</option>)}
                  </select>
                </div>
              </div>
            </div>

            <div className="hll-dir-cols" aria-hidden="true">
              <span className="is-member">MEMBER</span>
              <span className="is-plan">PLAN &amp; FEE</span>
              <span className="is-valid">VALIDITY</span>
              <span className="is-status">STATUS</span>
            </div>

            <div className="hll-member-list">
              {directoryRows.length === 0 && (
                <div className="hll-empty">
                  <span className="material-symbols-outlined" aria-hidden="true">group_off</span>
                  <b>No members match these filters</b>
                  <p>Try a different search term, status or plan.</p>
                </div>
              )}
              {directoryRows.map((row) => {
                const d = daysUntil(row.end_date) ?? 0
                const tone = d <= 7 ? 'is-red' : d <= 14 ? 'is-amber' : 'is-sky'
                const chips = d <= 0 ? 'is-red' : d <= 14 ? 'is-amber' : 'is-sky'
                const pct = remainingPct(row)
                const paid = isPaidStatus(row.status)
                const statusLabel = row.status === 'APPROVED' && d >= 0 ? 'Active' : statusMeta(row.status).label
                return (
                  <div key={row.id} className="hll-member-row">
                    <div className="hll-m-member">
                      <span className={`hll-avatar ${tone}`}>{initialOf(row.full_name)}</span>
                      <div className="hll-m-copy">
                        <b>{row.full_name || 'Unnamed member'}</b>
                        <div className="hll-m-sub">
                          <span>{row.email || '—'}</span>
                          <span className="hll-mobile">{formatMobile(row.mobile)}</span>
                        </div>
                      </div>
                    </div>

                    <div className="hll-m-plan">
                      <div className="hll-m-plan-top">
                        <b>{fmt(row.membership_fee)}</b>
                        <span className="hll-pill is-sky">{planDisplayName(row)}</span>
                      </div>
                      <span className={`hll-m-paid${paid ? '' : ' is-pending'}`}>
                        {paid ? 'Paid' : statusMeta(row.status).label}
                        {Number(row.renewal_fees) > 0 ? ` · ${fmt(row.renewal_fees)} renewals` : ''}
                      </span>
                    </div>

                    <div className="hll-m-valid">
                      <div className="hll-m-valid-top">
                        <span>{validityRange(row)}</span>
                        <span className={`hll-days ${chips}`}>{d === 0 ? 'Today' : `${Math.max(d, 0)} days`}</span>
                      </div>
                      <div className="hll-valid-track">
                        <span className={`${chips}`} style={{ width: `${Math.max(4, pct)}%` }} />
                      </div>
                    </div>

                    <div className="hll-m-status">
                      <span className={`hll-pill ${row.status === 'APPROVED' && d >= 0 ? 'is-soft' : 'is-gray'}`}>{statusLabel}</span>
                      <button type="button" className="hll-view-btn" onClick={() => openDrawer(row)}>
                        <span>View</span>
                        <span className="material-symbols-outlined" aria-hidden="true">arrow_forward</span>
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        </section>
      )}

      {/* ═══════════ PG ═══════════ */}
      {tab === 'pg' && (
        <section className="hll-panel" aria-label="Payment gateway reconciliation">
          <div className="hll-card hll-pg-card">
            <div className="hll-pg-head">
              <div>
                <h2>Payment Gateway Reconciliation</h2>
                <p>Online and cash settlement logs for Sevak Library memberships.</p>
              </div>
              <span className="hll-pill is-sky">SYNCED</span>
            </div>
            <div className="hll-pg-grid">
              <div className="hll-pg-tile">
                <span className="hll-kicker">GATEWAY SETTLED</span>
                <b>{fmt(pgStats.gateway)}</b>
              </div>
              <div className="hll-pg-tile">
                <span className="hll-kicker">CASH / OFFLINE UTR</span>
                <b>{fmt(pgStats.offline)}</b>
              </div>
              <div className="hll-pg-tile">
                <span className="hll-kicker">PENDING VERIFICATION</span>
                <b>{pgStats.pendingCount}</b>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* ═══════════ COUPONS ═══════════ */}
      {tab === 'coupons' && (
        <section className="hll-panel" aria-label="Coupons">
          <div className="hll-coupon-head">
            <div>
              <h2>Coupons</h2>
              <p>Create discount codes and email them to members</p>
            </div>
            <button type="button" className="hll-btn is-primary" onClick={openCreateCoupon}>
              <span className="material-symbols-outlined" aria-hidden="true">add</span>
              <span>New coupon</span>
            </button>
          </div>

          <div className="hll-coupon-kpis">
            <div className="hll-coupon-kpi">
              <span className="hll-kpi-ico is-sky"><span className="material-symbols-outlined" aria-hidden="true">sell</span></span>
              <div><span className="hll-kicker">TOTAL COUPONS</span><b>{couponStats.total}</b></div>
            </div>
            <div className="hll-coupon-kpi">
              <span className="hll-kpi-ico is-soft"><span className="material-symbols-outlined" aria-hidden="true">check_circle</span></span>
              <div><span className="hll-kicker">ACTIVE</span><b>{couponStats.active}</b></div>
            </div>
            <div className="hll-coupon-kpi">
              <span className="hll-kpi-ico is-amber"><span className="material-symbols-outlined" aria-hidden="true">event_upcoming</span></span>
              <div><span className="hll-kicker">EXPIRING IN 7 DAYS</span><b>{couponStats.expiring}</b></div>
            </div>
            <div className="hll-coupon-kpi">
              <span className="hll-kpi-ico is-gray"><span className="material-symbols-outlined" aria-hidden="true">send</span></span>
              <div><span className="hll-kicker">REDEMPTIONS</span><b>{couponStats.redemptions}</b></div>
            </div>
          </div>

          <div className="hll-card hll-coupon-toolbar">
            <label className="hll-search is-grow">
              <span className="material-symbols-outlined" aria-hidden="true">search</span>
              <input
                type="search"
                placeholder="Search code, description, discount..."
                aria-label="Search coupons"
                value={couponQ}
                onChange={(e) => setCouponQ(e.target.value)}
              />
            </label>
            <div className="hll-coupon-pills">
              {COUPON_FILTERS.map((f) => (
                <button
                  key={f.key} type="button"
                  className={`hll-filter-pill${couponFilter === f.key ? ' is-active' : ''}`}
                  onClick={() => setCouponFilter(f.key)}
                >
                  {f.label} {couponCounts[f.key] || 0}
                </button>
              ))}
            </div>
          </div>

          {couponError && (
            <div className="hll-error" role="alert">
              <span className="material-symbols-outlined" aria-hidden="true">warning</span>
              <span>Could not load coupons: {couponError}.</span>
              <button type="button" className="hll-btn is-sm" onClick={loadCoupons}>Retry</button>
            </div>
          )}

          <div className="hll-card hll-coupon-table-card">
            <div className="hll-table-wrap">
              <table className="hll-table">
                <thead>
                  <tr>
                    <th>Code</th><th>Discount</th><th>Validity</th><th>Uses</th><th>Status</th><th className="is-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {coupons === null && (
                    Array.from({ length: 3 }).map((_, i) => (
                      <tr key={i}><td colSpan={6}><span className="hll-sk" style={{ width: '100%', height: 18 }} /></td></tr>
                    ))
                  )}
                  {coupons !== null && filteredCoupons.length === 0 && (
                    <tr>
                      <td colSpan={6}>
                        <div className="hll-empty is-inline">
                          <span className="material-symbols-outlined" aria-hidden="true">sell</span>
                          <b>No coupons found</b>
                          <p>Create a new coupon or adjust your search.</p>
                        </div>
                      </td>
                    </tr>
                  )}
                  {filteredCoupons.map((c) => {
                    const st = COUPON_STATUS[couponStatusOf(c)] || COUPON_STATUS.inactive
                    const busyRow = couponBusyId === c.id
                    return (
                      <tr key={c.id}>
                        <td><span className="hll-code-chip">{c.code}</span></td>
                        <td><b className="hll-strong">{couponDiscountLabel(c)}</b></td>
                        <td><span className="hll-muted">{couponValidity(c)}</span></td>
                        <td><span className="hll-mono">{c.uses_count || 0}{c.max_uses != null ? ` / ${c.max_uses}` : ''}</span></td>
                        <td><span className={`hll-pill ${st.cls}`}>{st.label}</span></td>
                        <td className="is-right">
                          <div className="hll-row-actions">
                            <button type="button" className="hll-btn is-sky is-sm" onClick={() => openSendCoupon(c)}>
                              <span className="material-symbols-outlined" aria-hidden="true">send</span>
                              <span>Send</span>
                            </button>
                            <button
                              type="button" className="hll-icon-btn"
                              aria-label={`Toggle ${c.code} active`}
                              title={c.active ? 'Deactivate coupon' : 'Activate coupon'}
                              disabled={busyRow}
                              onClick={() => toggleCoupon(c)}
                            >
                              <span className="material-symbols-outlined" aria-hidden="true">power_settings_new</span>
                            </button>
                            <button type="button" className="hll-icon-btn" aria-label={`Edit ${c.code}`} title="Edit coupon" onClick={() => openEditCoupon(c)}>
                              <span className="material-symbols-outlined" aria-hidden="true">edit</span>
                            </button>
                            <button
                              type="button" className="hll-icon-btn is-danger"
                              aria-label={`Delete ${c.code}`} title="Delete coupon"
                              disabled={busyRow}
                              onClick={() => removeCoupon(c)}
                            >
                              <span className="material-symbols-outlined" aria-hidden="true">delete</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}

      {/* ═══════════ APPLICATION DRAWER ═══════════ */}
      {selected && (
        <div className="hll-drawer-backdrop" role="presentation" onClick={closeDrawer}>
          <div className="hll-drawer" role="dialog" aria-modal="true" aria-label="Application details" onClick={(e) => e.stopPropagation()}>
            <div className="hll-drawer-scroll">
              <div className="hll-drawer-head">
                <div className="hll-drawer-id">
                  <span className="hll-drawer-avatar">{initialOf(selected.full_name)}</span>
                  <div className="hll-drawer-title">
                    <div className="hll-drawer-name-row">
                      <h2>{selected.full_name || 'Unnamed member'}</h2>
                      <span className={`hll-pill ${selected.status === 'APPROVED' ? 'is-sky' : selected.status === 'REJECTED' ? 'is-red' : 'is-amber'}`}>
                        {statusMeta(selected.status).label}
                      </span>
                    </div>
                    <span className="hll-drawer-ref">{selected.ref || selected.membership_id || '—'}</span>
                  </div>
                </div>
                <button type="button" className="hll-icon-btn" aria-label="Close application drawer" onClick={closeDrawer}>
                  <span className="material-symbols-outlined" aria-hidden="true">close</span>
                </button>
              </div>

              <div className="hll-drawer-tabs" role="tablist" aria-label="Drawer view">
                <button
                  type="button" role="tab" aria-selected={drawerMode === 'overview'}
                  className={drawerMode === 'overview' ? 'is-active' : ''}
                  onClick={() => setDrawerMode('overview')}
                >
                  Overview
                </button>
                <button
                  type="button" role="tab" aria-selected={drawerMode === 'edit'}
                  className={drawerMode === 'edit' ? 'is-active' : ''}
                  onClick={startEdit}
                >
                  Edit Application
                </button>
              </div>

              {drawerMode === 'overview' && (
                <div className="hll-drawer-body">
                  <div className="hll-drawer-info">
                    <div>
                      <span className="hll-kicker">QUALIFICATION</span>
                      <b>{String(selected.data?.educationalQualification || '').trim() || '—'}</b>
                    </div>
                    <div>
                      <span className="hll-kicker">EMAIL</span>
                      <b>{selected.email || selected.data?.emailAddress || '—'}</b>
                    </div>
                    <div>
                      <span className="hll-kicker">MOBILE</span>
                      <b>{formatMobile(selected.mobile || selected.data?.mobileNumber)}</b>
                    </div>
                    <div>
                      <span className="hll-kicker">TRANSACTION / UTR</span>
                      <b>{selected.transaction_id || selected.data?.transactionId || '—'}</b>
                    </div>
                    <div>
                      <span className="hll-kicker">MEMBERSHIP PLAN</span>
                      <b>{planDisplayName(selected) || '—'}</b>
                    </div>
                    <div>
                      <span className="hll-kicker">MEMBERSHIP ID</span>
                      <b>{selected.membership_id || '—'}</b>
                    </div>
                    <div>
                      <span className="hll-kicker">MEMBERSHIP FEE</span>
                      <b>{fmt(selected.membership_fee)}{Number(selected.discount_amount) > 0 ? ` (discount ${fmt(selected.discount_amount)})` : ''}</b>
                    </div>
                    <div>
                      <span className="hll-kicker">VALIDITY</span>
                      <b>{formatDate(selected.start_date)} → {formatDate(selected.end_date)}</b>
                    </div>
                    <div>
                      <span className="hll-kicker">RENEWALS</span>
                      <b>{Number(selected.renewal_count) || 0} renewal{(Number(selected.renewal_count) || 0) === 1 ? '' : 's'} · {fmt(selected.renewal_fees || 0)}</b>
                    </div>
                    <div>
                      <span className="hll-kicker">LAST RENEWED</span>
                      <b>{selected.last_renewed_at ? formatDate(selected.last_renewed_at) : 'Never'}</b>
                    </div>
                  </div>

                  <div className="hll-drawer-block">
                    <span className="hll-kicker">APPLICATION PROGRESS</span>
                    <div className="hll-steps">
                      {statusSteps.map((s, idx) => (
                        <div
                          key={s.label}
                          className={`hll-step${s.done ? ' is-done' : ''}${s.done && idx === statusSteps.length - 1 ? ' is-final' : ''}`}
                        >
                          <span className="material-symbols-outlined" aria-hidden="true">{s.done ? 'check_circle' : 'radio_button_unchecked'}</span>
                          <span>{s.label}</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="hll-drawer-block">
                    <span className="hll-kicker">RENEWAL HISTORY</span>
                    <RenewalHistory row={selected} />
                  </div>

                  <div className="hll-drawer-block">
                    <span className="hll-kicker">SUBMITTED DOCUMENTS</span>
                    <div className="hll-docs">
                      <div className="hll-doc">
                        <span className="hll-doc-id">
                          <span className="material-symbols-outlined" aria-hidden="true">badge</span>
                          <span>Passport photo</span>
                        </span>
                        <button type="button" className="hll-btn is-sm" onClick={() => openDocument('passport')} disabled={!selected.passport_photo}>
                          Open
                        </button>
                      </div>
                      <div className="hll-doc">
                        <span className="hll-doc-id">
                          <span className="material-symbols-outlined" aria-hidden="true">credit_card</span>
                          <span>{selected.identity_proof_type || 'Aadhaar Card'}</span>
                        </span>
                        <button type="button" className="hll-btn is-sm" onClick={() => openDocument('identity')} disabled={!selected.identity_photo}>
                          Open
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {drawerMode === 'edit' && editForm && (
                <div className="hll-drawer-body">
                  <div className="hll-edit-grid">
                    <label className="hll-field">
                      <span>Membership Plan</span>
                      <select
                        value={editForm.membershipType}
                        onChange={(e) => setEditForm((f) => ({ ...f, membershipType: e.target.value }))}
                      >
                        {PLAN_OPTIONS.map((p) => <option key={p} value={p}>{p}</option>)}
                      </select>
                    </label>
                    <label className="hll-field">
                      <span>Number of {editQty === 1 ? editUnit.one : editUnit.many} (Actual {fmt(editActualFee)})</span>
                      <input
                        type="number" min="1" step="1"
                        value={editForm.planQuantity}
                        onChange={(e) => setEditForm((f) => ({ ...f, planQuantity: e.target.value }))}
                      />
                    </label>
                    <label className="hll-field">
                      <span>Full Name</span>
                      <input
                        type="text"
                        value={editForm.fullName}
                        onChange={(e) => setEditForm((f) => ({ ...f, fullName: e.target.value }))}
                      />
                    </label>
                    <label className="hll-field">
                      <span>Guardian's Name</span>
                      <input
                        type="text"
                        value={editForm.guardianName}
                        onChange={(e) => setEditForm((f) => ({ ...f, guardianName: e.target.value }))}
                      />
                    </label>
                    <label className="hll-field">
                      <span>City</span>
                      <input
                        type="text"
                        value={editForm.city}
                        onChange={(e) => setEditForm((f) => ({ ...f, city: e.target.value }))}
                      />
                    </label>
                    <label className="hll-field">
                      <span>PIN Code</span>
                      <input
                        type="text" inputMode="numeric" maxLength={6}
                        value={editForm.pinCode}
                        onChange={(e) => setEditForm((f) => ({ ...f, pinCode: e.target.value.replace(/\D/g, '').slice(0, 6) }))}
                      />
                    </label>
                  </div>

                  <div className="hll-drawer-block">
                    <span className="hll-kicker">RENEWAL HISTORY</span>
                    <RenewalHistory row={selected} />
                  </div>
                </div>
              )}
            </div>

            <div className="hll-drawer-foot">
              {drawerMode === 'edit' ? (
                <>
                  <div className="hll-foot-group">
                    <button type="button" className="hll-btn is-primary" onClick={saveEdit} disabled={!!busy}>
                      <span className="material-symbols-outlined" aria-hidden="true">save</span>
                      <span>{busy === 'save' ? 'Saving…' : 'Save Changes'}</span>
                    </button>
                    <button type="button" className="hll-btn" onClick={() => { setDrawerMode('overview'); setEditForm(null) }} disabled={!!busy}>
                      Cancel
                    </button>
                  </div>
                  <button type="button" className="hll-btn is-danger-soft" onClick={deleteSelected} disabled={!!busy}>
                    <span className="material-symbols-outlined" aria-hidden="true">delete</span>
                    <span>{busy === 'delete' ? 'Deleting…' : 'Delete'}</span>
                  </button>
                </>
              ) : (
                <>
                  <div className="hll-foot-group">
                    <button type="button" className="hll-btn" onClick={startEdit} disabled={!!busy}>
                      <span className="material-symbols-outlined" aria-hidden="true">edit</span>
                      <span>Edit</span>
                    </button>
                    <button type="button" className="hll-btn is-sky" onClick={renewSelected} disabled={!!busy}>
                      <span className="material-symbols-outlined" aria-hidden="true">autorenew</span>
                      <span>{busy === 'renew' ? 'Renewing…' : 'Renew'}</span>
                    </button>
                    <button type="button" className="hll-btn is-soft" onClick={downloadSelectedPdf} disabled={!!busy}>
                      <span className="material-symbols-outlined" aria-hidden="true">download</span>
                      <span>{busy === 'pdf' ? 'Preparing…' : 'Download PDF'}</span>
                    </button>
                  </div>
                  <button type="button" className="hll-btn is-danger-soft" onClick={deleteSelected} disabled={!!busy}>
                    <span className="material-symbols-outlined" aria-hidden="true">delete</span>
                    <span>{busy === 'delete' ? 'Deleting…' : 'Delete'}</span>
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ═══════════ COUPON FORM MODAL ═══════════ */}
      {couponFormOpen && (
        <div className="hll-modal-backdrop" role="presentation" onClick={() => setCouponFormOpen(false)}>
          <div className="hll-modal" role="dialog" aria-modal="true" aria-label={couponEditing ? 'Edit coupon' : 'New coupon'} onClick={(e) => e.stopPropagation()}>
            <div className="hll-modal-head">
              <h2>{couponEditing ? `Edit coupon ${couponEditing.code}` : 'New coupon'}</h2>
              <button type="button" className="hll-icon-btn" aria-label="Close coupon form" onClick={() => setCouponFormOpen(false)}>
                <span className="material-symbols-outlined" aria-hidden="true">close</span>
              </button>
            </div>
            <div className="hll-modal-body">
              <div className="hll-form-grid">
                <label className="hll-field">
                  <span>Coupon Code</span>
                  <input type="text" value={couponForm.code} onChange={(e) => setCouponField('code', e.target.value.toUpperCase())} />
                  {couponFormErr.code && <em>{couponFormErr.code}</em>}
                </label>
                <label className="hll-field">
                  <span>Discount Type</span>
                  <select value={couponForm.discount_type} onChange={(e) => setCouponField('discount_type', e.target.value)}>
                    <option value="percent">Percentage (%)</option>
                    <option value="flat">Flat amount (₹)</option>
                  </select>
                </label>
                <label className="hll-field">
                  <span>Discount Value</span>
                  <input type="number" min="0" value={couponForm.discount_value} onChange={(e) => setCouponField('discount_value', e.target.value)} />
                  {couponFormErr.discount_value && <em>{couponFormErr.discount_value}</em>}
                </label>
                <label className="hll-field">
                  <span>Minimum Fee (₹, optional)</span>
                  <input type="number" min="0" value={couponForm.min_fee} onChange={(e) => setCouponField('min_fee', e.target.value)} />
                </label>
                <label className="hll-field">
                  <span>Valid From</span>
                  <input type="date" value={couponForm.valid_from} onChange={(e) => setCouponField('valid_from', e.target.value)} />
                </label>
                <label className="hll-field">
                  <span>Valid Until</span>
                  <input type="date" value={couponForm.valid_until} onChange={(e) => setCouponField('valid_until', e.target.value)} />
                  {couponFormErr.valid_until && <em>{couponFormErr.valid_until}</em>}
                </label>
                <label className="hll-field">
                  <span>Max Uses (optional)</span>
                  <input type="number" min="0" value={couponForm.max_uses} onChange={(e) => setCouponField('max_uses', e.target.value)} />
                  {couponFormErr.max_uses && <em>{couponFormErr.max_uses}</em>}
                </label>
                <label className="hll-field hll-check">
                  <input type="checkbox" checked={couponForm.active} onChange={(e) => setCouponField('active', e.target.checked)} />
                  <span>Coupon is active</span>
                </label>
                <label className="hll-field is-wide">
                  <span>Description (optional)</span>
                  <input type="text" value={couponForm.description} onChange={(e) => setCouponField('description', e.target.value)} />
                </label>
              </div>
            </div>
            <div className="hll-modal-foot">
              <button type="button" className="hll-btn" onClick={() => setCouponFormOpen(false)} disabled={couponSaving}>Cancel</button>
              <button type="button" className="hll-btn is-primary" onClick={saveCoupon} disabled={couponSaving}>
                {couponSaving ? 'Saving…' : couponEditing ? 'Save Changes' : 'Create Coupon'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ═══════════ SEND COUPON MODAL ═══════════ */}
      {sendCoupon && (
        <div className="hll-modal-backdrop" role="presentation" onClick={() => setSendCoupon(null)}>
          <div className="hll-modal" role="dialog" aria-modal="true" aria-label="Send coupon" onClick={(e) => e.stopPropagation()}>
            <div className="hll-modal-head">
              <h2>Send {sendCoupon.code}</h2>
              <button type="button" className="hll-icon-btn" aria-label="Close send coupon" onClick={() => setSendCoupon(null)}>
                <span className="material-symbols-outlined" aria-hidden="true">close</span>
              </button>
            </div>
            <div className="hll-modal-body">
              <div className="hll-send-tools">
                <label className="hll-search is-grow">
                  <span className="material-symbols-outlined" aria-hidden="true">search</span>
                  <input type="search" placeholder="Search members by name, email, phone..." value={sendQ} onChange={(e) => setSendQ(e.target.value)} />
                </label>
                <div className="hll-send-actions">
                  <button type="button" className="hll-btn is-sm" onClick={() => setSendSelected(new Set(sendMembers.map((m) => m.id)))}>Select all</button>
                  <button type="button" className="hll-btn is-sm" onClick={() => setSendSelected(new Set())}>Clear</button>
                </div>
              </div>
              <div className="hll-send-list">
                {sendMembers.length === 0 && <span className="hll-muted-line">No approved members with an email address.</span>}
                {sendMembers.map((m) => (
                  <label key={m.id} className="hll-send-row">
                    <input type="checkbox" checked={sendSelected.has(m.id)} onChange={() => toggleSendMember(m.id)} />
                    <span className="hll-send-copy">
                      <b>{m.full_name}</b>
                      <span>{m.email}</span>
                    </span>
                  </label>
                ))}
              </div>
            </div>
            <div className="hll-modal-foot">
              <span className="hll-muted-line">{sendSelected.size} selected</span>
              <div className="hll-foot-group">
                <button type="button" className="hll-btn" onClick={() => setSendCoupon(null)} disabled={sendBusy}>Cancel</button>
                <button type="button" className="hll-btn is-primary" onClick={doSendCoupon} disabled={sendBusy || sendSelected.size === 0}>
                  <span className="material-symbols-outlined" aria-hidden="true">send</span>
                  <span>{sendBusy ? `Sending to ${sendSelected.size}…` : `Send to ${sendSelected.size}`}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export default function HrLibraryPage() {
  return (
    <ToastProvider>
      <LibraryView />
    </ToastProvider>
  )
}
