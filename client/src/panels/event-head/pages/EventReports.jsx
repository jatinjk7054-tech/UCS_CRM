
import { useState, useEffect, useMemo, useRef } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { lazy, Suspense } from 'react'
const CreateEventFromProgrammeModal = lazy(() => import('./ActivityPlanner').then(m => ({ default: m.CreateEventFromProgrammeModal })))
import { fetchEvents, generateEventReport, generateAllEventsReport, generateNgoMonthlyReport, setMonthlyReportCardOrder, fetchWorkspaceNgos, uploadEventBanner, updateEvent, createEvent, deleteEvent, fetchEventBannerObjectUrl, fetchEventImageDataUrl, fetchMediaViewObjectUrl, getFestivalSuggestions, getPlannerEventLinks, setPlannerEventLink, deletePlannerEventLink, getPlannerManualRows, fetchActivities, fetchImportantDays } from '../store'
import EventPosterReport from '../components/EventPosterReport'
import { exportPosterToPdf, renderPosterCanvas, renderPosterToPdf } from '../components/eventPosterPdf.jsx'

// Report-card photo uploads accept every common image format browsers/phones
// produce. iPhone HEIC/HEIF files are converted to JPEG in the browser first so
// they also preview and rasterise into the PDF on Windows/Chrome.
const IMAGE_EXT_RE = /\.(jpe?g|png|webp|gif|bmp|svg|avif|heic|heif|hif|tiff?|ico|jfif)$/i
const HEIC_EXT_RE = /\.(heic|heif|hif)$/i
async function prepareReportImage(file) {
  const type = String(file?.type || '').toLowerCase()
  const name = String(file?.name || 'photo')
  const isHeic = /image\/hei[cf]/i.test(type) || HEIC_EXT_RE.test(name)
  if (!isHeic) return file
  const mod = await import('heic2any')
  const heic2any = mod.default || mod
  const converted = await heic2any({ blob: file, toType: 'image/jpeg', quality: 0.9 })
  const blob = Array.isArray(converted) ? converted[0] : converted
  const base = name.replace(HEIC_EXT_RE, '') || 'photo'
  return new File([blob], `${base}.jpg`, { type: 'image/jpeg' })
}

// Per-NGO brand theme (colors + logo) keyed by NGO code. Colors match the
// uploaded AFLF/BSCT/MANN report images.
const NGO_THEMES = {
  mann: {
    name: 'MANN',
    fullName: 'Mann Care Foundation',
    tagline: 'Mann Care Foundation',
    logo: '/logo/mann-logo.png',
    color: '#F42D92',
    colorDark: '#C23875',
    colorLight: '#FDE7F3',
    accent: '#F42D92',
    headingColor: '#C23875',
    footerBg: '#F42D92',
    banner: '/Letter%20Head%20MANN.png',
    contact: {
      phone: '+91 7039006300 / +91 7039006400',
      email: 'manncarefoundation@gmail.com',
      website: 'www.manncarefoundation.org',
      address: '1708, One World, S.V. Road, Near N.M. High School, Malad (West), Mumbai - 400064',
    },
    social: [],
  },
  bsct: {
    name: 'BSCT',
    fullName: 'Being Sevak Charitable Trust',
    tagline: 'Being Sevak Charitable Trust',
    logo: '/logo/beingsevak-logo.png',
    color: '#204E8C',
    colorDark: '#16365f',
    colorLight: '#EAF1FB',
    accent: '#FFC72C',
    headingColor: '#204E8C',
    footerBg: '#204E8C',
    banner: null,
    contact: {
      phone: '8879-035-035 / 8879-034-034',
      email: 'being.sevak@gmail.com',
      website: 'www.beingsevak.org',
      address: "401, 4th Floor, 'A' Wing, New Delite Apartment, Chandavarkar Lane, Borivali (West), Mumbai - 92.",
    },
    social: [],
  },
  aflf: {
    name: 'AFLF',
    fullName: 'Ashray For Life Foundation',
    tagline: 'Ray of Hope',
    logo: '/logo/aflf-logo.png',
    color: '#0E6BA8',
    colorDark: '#0A4E7D',
    colorLight: '#E6F4FB',
    accent: '#22D3EE',
    headingColor: '#DC2626',
    footerBg: '#0E6BA8',
    banner: '/Letter%20Head%20AFLF.png',
    contact: {
      phone: '9930028300 / 9930028200',
      email: 'ashray.foundation22@gmail.com',
      website: 'www.aflf.org',
      address: 'Unit - 218, 2nd Floor, Auris Galleria, New Link Road, Auris Serenity, Malad (West), Mumbai - 400064.',
    },
    social: [],
  },
}
const DEFAULT_THEME = {
  name: 'REPORT',
  fullName: 'Report',
  tagline: '',
  logo: null,
  color: '#0f172a',
  colorDark: '#0f172a',
  colorLight: '#e2e8f0',
  accent: '#0f172a',
  headingColor: '#0f172a',
  footerBg: '#0f172a',
  banner: null,
  contact: {},
  social: [],
}
const codeForName = (name) => {
  const k = String(name || '').toLowerCase()
  if (k.includes('mann')) return 'mann'
  if (k.includes('aflf') || k.includes('ashray')) return 'aflf'
  if (k.includes('bsct') || k.includes('being')) return 'bsct'
  return ''
}
const ngoTheme = (n) => {
  const code = String(n.code || '').toLowerCase()
  return NGO_THEMES[code] || NGO_THEMES[codeForName(code)] || DEFAULT_THEME
}
// A planner card and the event it produced are matched on the event's own name
// (the part before " · ", which the calendar feed appends for the NGO). This is
// what keeps two same-day programmes apart: "Anna Potli - Rajasthan" must never
// resolve onto the event of "Anna Potli - Haryana", or editing one would change
// the other.
const eventNameKey = (e) => String(e?.name || '').split(' · ')[0].trim().toLowerCase()
const eventVenueKey = (e) => String(e?.venue ?? e?.extendedProps?.venue ?? '').trim().toLowerCase()
const linkOwnerKey = (l) => `${String(l?.event_id ?? '')}|${String(l?.observance_date ?? '').slice(0, 10)}|${String(l?.festival ?? '').trim().toLowerCase()}|${String(l?.ngo_id ?? '')}`
// One event belongs to exactly ONE planner row. An older build could write two
// durable links for the same event (e.g. "Vidhya Potli - Jogeshwari" and
// "Vidhya Potli - Nalasopara" both pointing at the Jogeshwari event), which made
// editing one programme overwrite the other. The owner is decided from the
// event itself: its own name, then its venue ("... - Jogeshwari"), then the
// oldest link. Every other row sees no event (Create), so they can never share.
const ownerLinkOfEvent = (linkedEv, allLinks) => {
  if (!linkedEv) return null
  const evId = String(linkedEv?.id ?? '')
  const same = (Array.isArray(allLinks) ? allLinks : []).filter(l => String(l?.event_id ?? '') === evId)
  if (!same.length) return null
  const evName = eventNameKey(linkedEv)
  if (evName) {
    const byName = same.find(l => String(l?.festival || '').trim().toLowerCase() === evName)
    if (byName) return byName
  }
  const evVenue = eventVenueKey(linkedEv)
  if (evVenue) {
    const byVenue = same.find(l => {
      const f = String(l?.festival || '').trim().toLowerCase()
      return Boolean(f) && (f === evVenue || f.includes(evVenue) || evVenue.includes(f))
    })
    if (byVenue) return byVenue
  }
  return same.slice().sort((a, b) => {
    const ac = String(a?.created_at || '')
    const bc = String(b?.created_at || '')
    if (ac && bc && ac !== bc) return ac < bc ? -1 : 1
    if (ac && !bc) return -1
    if (!ac && bc) return 1
    return String(a?.festival || '').localeCompare(String(b?.festival || ''))
  })[0]
}
const linkOwnsEvent = (link, linkedEv, allLinks) => {
  const owner = ownerLinkOfEvent(linkedEv, allLinks)
  if (!owner) return true
  return linkOwnerKey(owner) === linkOwnerKey(link)
}
// A card without a durable link must not fall back onto an event that another
// row already owns by link, or the same event would be shared again through the
// name+date match.
const eventOwnedByOtherFestival = (linkedEv, festival, allLinks) => {
  const owner = ownerLinkOfEvent(linkedEv, allLinks)
  if (!owner) return false
  return String(owner?.festival || '').trim().toLowerCase() !== String(festival || '').trim().toLowerCase()
}

// Shown on an event card when the event has no photo (or its photo fails to
// load), so the card never renders an empty / "EVENT BANNER" text block.
const EVENT_PHOTO_PLACEHOLDER = '/event-placeholder.svg'

const REPORT_TYPES = [
  { id: 'material', label: 'Material Distribution Report' },
  { id: 'expense', label: 'Expense Report' },
  { id: 'asset', label: 'Asset Utilization Report' },
  { id: 'volunteer', label: 'Volunteer Report' },
  { id: 'csr', label: 'CSR Report' },
  { id: 'donor', label: 'Donor Report' },
  { id: 'impact', label: 'Impact Report' },
]

const COMPLETED = ['Completed']
const ALL_STATUS = ['Submitted', 'Submitted&', 'Pending Approval', 'Approval Pending', 'Completed', 'Draft', 'Approved', 'Rejected']

const isSubmitted = (s) => { const v = String(s || '').trim().toLowerCase(); return v === 'submitted' || v === 'submitted&' || v === 'pending approval' || v === 'approval pending' }

const STATUS_LABEL = { Completed: '✓ COMPLETED', Submitted: 'SUBMITTED', Approved: 'APPROVED', Rejected: 'REJECTED', Draft: 'DRAFT' }
const STATUS_COLOR = { Completed: '#16a34a', Submitted: '#2563eb', Approved: '#0ea5e9', Rejected: '#dc2626', Draft: '#f59e0b', Postponed: '#7c3aed', Cancelled: '#6b7280', Closed: '#4b5563' }

// The badge on a monthly-report programme card. The report lists only the
// programmes that were COMPLETED, so the badge says the same thing in words:
// a programme the head accepted is COMPLETED (green), one that is still
// waiting for the approval is PENDING APPROVAL (amber), one that was never
// sent is PENDING (amber). It used to be "Completed" only when the programme
// had a photo and "Pending" otherwise, which mislabelled every programme that
// was planned but not yet documented.
const REPORT_BADGE = {
  Approved: 'COMPLETED',
  Completed: 'COMPLETED',
  Submitted: 'PENDING APPROVAL',
  'Submitted&': 'PENDING APPROVAL',
  'Pending Approval': 'PENDING APPROVAL',
  'Approval Pending': 'PENDING APPROVAL',
  Draft: 'PENDING',
  Postponed: 'POSTPONED',
  Cancelled: 'CANCELLED',
  Rejected: 'REJECTED',
  Closed: 'CLOSED',
}
const BADGE_COLOR = {
  COMPLETED: '#16a34a',
  'PENDING APPROVAL': '#f59e0b',
  PENDING: '#f59e0b',
  POSTPONED: '#7c3aed',
  CANCELLED: '#6b7280',
  REJECTED: '#dc2626',
  CLOSED: '#4b5563',
}
const reportBadge = (ev) => {
  const st = String(ev?.status || '').trim()
  if (st && REPORT_BADGE[st]) return { text: REPORT_BADGE[st], color: BADGE_COLOR[REPORT_BADGE[st]] }
  if (ev?.image) return { text: 'COMPLETED', color: BADGE_COLOR.COMPLETED }
  return { text: 'PENDING', color: BADGE_COLOR.PENDING }
}

const money = (v) => (v == null || v === '' ? '—' : '₹' + Number(v).toLocaleString('en-IN'))
const fmtDate = (d) => {
  if (!d) return '—'
  const dt = new Date(String(d).slice(0, 10) + 'T00:00:00')
  if (isNaN(dt)) return String(d).slice(0, 10)
  return dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
}
const fmtTime = (t) => {
  if (!t) return '—'
  const s = String(t)
  try {
    if (/^\d{1,2}:\d{2}$/.test(s)) {
      const [h, m] = s.split(':').map(Number)
      const am = h < 12
      return `${String(h % 12 || 12).padStart(2, '0')}:${String(m).padStart(2, '0')} ${am ? 'AM' : 'PM'}`
    }
    return s
  } catch { return s }
}
const isImage = (u) => /\.(png|jpe?g|gif|webp|svg|avif)(\?|#|$)/i.test(String(u || ''))
const safe = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

/* The event banner in the report header. When there is no banner (or it fails to
   load) this renders nothing at all — no placeholder bar — so the report header
   stays clean. */
function ReportBanner({ src, alt }) {
  const [failed, setFailed] = useState(false)
  useEffect(() => { setFailed(false) }, [src])
  if (!src || failed) return null
  return (
    <img
      src={src}
      alt={alt || 'banner'}
      onError={() => setFailed(true)}
      draggable={false}
      onDragStart={(e) => e.preventDefault()}
      style={{ width: '100%', maxHeight: 320, objectFit: 'cover', display: 'block', userSelect: 'none', WebkitUserDrag: 'none' }}
    />
  )
}

function SafeImg({ src, alt, height, radius = 8, fallback, fit = 'cover' }) {
  const [failed, setFailed] = useState(false)
  useEffect(() => { setFailed(false) }, [src])
  if ((!src || failed) && fallback) {
    return (
      <img
        src={fallback}
        alt={alt || ''}
        draggable={false}
        onDragStart={(e) => e.preventDefault()}
        style={{ width: '100%', height, objectFit: fit, display: 'block', borderRadius: radius, userSelect: 'none', WebkitUserDrag: 'none' }}
      />
    )
  }
  if (!src || failed) {
    return (
      <div style={{
        width: '100%', height, borderRadius: radius, display: 'flex', alignItems: 'center',
        justifyContent: 'center', fontSize: 10, color: '#9ca3af', textAlign: 'center',
        background: '#f3f4f6', border: '1px dashed #d1d5db', padding: 4,
      }}>
        No image
      </div>
    )
  }
  return (
    <img
      src={src}
      alt={alt || ''}
      onError={() => setFailed(true)}
      draggable={false}
      onDragStart={(e) => e.preventDefault()}
      style={{ width: '100%', height, objectFit: fit, display: 'block', borderRadius: radius, userSelect: 'none', WebkitUserDrag: 'none' }}
    />
  )
}

/* A programme photo on a monthly-report card. The report PDF is rasterised with
   html2canvas, and the event head's S3 bucket is PRIVATE (its URLs 403 in a
   plain <img>, and a cross-origin <img> cannot be painted onto a canvas), so
   the photo is read back through the same-origin server proxy and rendered as
   a blob / data URL. That both SHOWS it and lets the PDF CAPTURE it. Falls back
   to the raw URL for public / legacy images. */
function ReportCardImage({ ev, height, radius = 0, fit = 'cover' }) {
  const raw = ev.image || ''
  const [src, setSrc] = useState(raw)
  useEffect(() => {
    let live = true
    let temp = ''
    if (!ev.image_event_id) { setSrc(raw); return }
    ; (async () => {
      try {
        const resolved = ev.image_kind === 'banner'
          ? await fetchEventBannerObjectUrl(ev.image_event_id)
          : await fetchEventImageDataUrl(ev.image_event_id, ev.image_index || 0, true)
        if (!live) { if (String(resolved).startsWith('blob:')) URL.revokeObjectURL(resolved); return }
        temp = resolved
        setSrc(resolved)
      } catch {
        if (live) setSrc(raw)
      }
    })()
    return () => { live = false; if (temp) { try { URL.revokeObjectURL(temp) } catch { /* already gone */ } } }
  }, [ev.image_event_id, ev.image_kind, ev.image_index, raw])
  return <SafeImg src={src || EVENT_PHOTO_PLACEHOLDER} alt="" height={height} radius={radius} fallback={EVENT_PHOTO_PLACEHOLDER} fit={fit} />
}

function Section({ title, children, right }) {
  return (
    <div style={{ margin: '20px 0', borderTop: '2px solid #e5e7eb', paddingTop: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
        <div style={{ fontSize: 14, fontWeight: 700, color: '#1a1a2e', textTransform: 'uppercase', letterSpacing: 0.5 }}>{title}</div>
        {right}
      </div>
      {children}
    </div>
  )
}

function KeyVal({ label, value }) {
  return (
    <div style={{ marginBottom: 10 }}>
      <div style={{ fontSize: 11, color: '#6b7280', fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.4 }}>{label}</div>
      <div style={{ fontSize: 14, color: '#1a1a2e', fontWeight: 500 }}>{value || '—'}</div>
    </div>
  )
}

function Table({ cols, rows }) {
  if (!rows || !rows.length) return <div style={{ color: '#9ca3af', fontSize: 13 }}>No records</div>
  return (
    <div className="eh-table-scroll" style={{ overflowX: 'auto' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12, minWidth: 660 }}>
        <thead>
          <tr>
            {cols.map(c => <th key={c.key} style={{ textAlign: 'left', padding: '7px 8px', borderBottom: '1px solid #d1d5db', background: '#f3f4f6', fontWeight: 700, color: '#374151', fontSize: 11, textTransform: 'uppercase' }}>{c.label}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {cols.map(c => <td key={c.key} style={{ padding: '6px 8px', borderBottom: '1px solid #f3f4f6', color: '#1a1a2e' }}>{c.render ? c.render(r) : r[c.key] != null ? String(r[c.key]) : '—'}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────
// Shared report-card chrome. All three NGO variants (BSCT navy/yellow,
// MANN pink, AFLF blue/cyan + red) render the same header, activity card
// and contact footer so the on-screen card and the PDF stay consistent.
// ─────────────────────────────────────────────────────────────
function ReportCardHeader({ logo, theme, ngoName, monthLabel, yearLabel, eventCount }) {
  return (
    <div style={{ background: theme.color, padding: '14px 18px', display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap', borderBottom: `4px solid ${theme.accent || theme.colorDark}` }}>
      {logo ? (
        <img src={logo} alt={ngoName} style={{ width: 52, height: 52, objectFit: 'contain', background: '#fff', borderRadius: 8, padding: 4 }} onError={e => { e.currentTarget.style.display = 'none' }} />
      ) : (
        <div style={{ width: 52, height: 52, borderRadius: 8, background: 'rgba(255,255,255,0.25)', color: '#fff', fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 22 }}>{String(theme.name || 'R').slice(0, 1)}</div>
      )}
      <div style={{ flex: 1, minWidth: 160 }}>
        {theme.tagline && <div style={{ fontSize: 10, letterSpacing: 2, opacity: 0.85, fontWeight: 700, color: '#fff', textTransform: 'uppercase' }}>{theme.tagline}</div>}
        <div style={{ fontWeight: 900, fontSize: 20, letterSpacing: 0.5, color: '#fff' }}>{theme.fullName || ngoName}</div>
        <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.9)' }}>{eventCount} event{eventCount === 1 ? '' : 's'} this month</div>
      </div>
      <div style={{ textAlign: 'right', color: '#fff' }}>
        <div style={{ fontSize: 10, letterSpacing: 2, opacity: 0.85, fontWeight: 700 }}>MONTHLY REPORT CARD</div>
        <div style={{ fontSize: 18, fontWeight: 900, letterSpacing: 1, textTransform: 'uppercase' }}>{monthLabel} {yearLabel}</div>
      </div>
    </div>
  )
}

const CARD_INPUT = { width: '100%', padding: '4px 6px', border: '1px solid var(--line, #d1d5db)', borderRadius: 6, fontSize: 12, fontFamily: 'inherit', color: '#1a1a2e', background: '#fff' }
const CARD_BTN = { padding: '3px 9px', border: '1px solid var(--line, #d1d5db)', borderRadius: 6, fontSize: 11, fontWeight: 600, cursor: 'pointer', background: '#fff', color: '#374151' }
const CARD_BTN_PRIMARY = { ...CARD_BTN, background: '#1d4ed8', borderColor: '#1d4ed8', color: '#fff' }
const dateInputValue = (d) => (d ? String(d).slice(0, 10) : '')
const weekdayOf = (d) => { if (!d) return null; const dt = new Date(String(d).slice(0, 10) + 'T00:00:00'); return isNaN(dt) ? null : dt.toLocaleDateString('en-US', { weekday: 'long' }) }

function CardMenuItem({ onClick, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{ display: 'block', width: '100%', textAlign: 'left', padding: '8px 10px', border: 'none', background: 'transparent', fontSize: 12.5, color: '#1a1a2e', cursor: 'pointer', borderRadius: 6 }}
      onMouseEnter={e => { e.currentTarget.style.background = '#f3f4f6' }}
      onMouseLeave={e => { e.currentTarget.style.background = 'transparent' }}
    >{children}</button>
  )
}

function ActivityCard({ ev, theme, big, wide, badge = true, onPatched }) {
  const navigate = useNavigate()
  const [menuOpen, setMenuOpen] = useState(false)
  const [editing, setEditing] = useState('')
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const fileRef = useRef(null)
  const localUrlRef = useRef('')
  const [bannerUrl, setBannerUrl] = useState('')
  const [bannerBust, setBannerBust] = useState(0)

  const evId = ev?.id
  const evBanner = ev?.banner || ''

  // Resolve the banner through the authenticated proxy (private-bucket S3 URLs
  // 403 in an <img>), falling back to the raw URL for public/legacy images.
  useEffect(() => {
    let cancelled = false
    let obj = ''
    if (!evId || !evBanner || !/^https?:/i.test(evBanner)) { setBannerUrl(evBanner); return }
    ; (async () => {
      try {
        obj = await fetchEventBannerObjectUrl(evId, bannerBust || undefined)
        if (cancelled) { URL.revokeObjectURL(obj); return }
        setBannerUrl(obj)
      } catch {
        if (!cancelled) setBannerUrl(evBanner)
      }
    })()
    return () => { cancelled = true; if (obj) URL.revokeObjectURL(obj) }
  }, [evId, evBanner, bannerBust])

  useEffect(() => () => { if (localUrlRef.current) URL.revokeObjectURL(localUrlRef.current) }, [])

  if (!ev) return null
  const imgH = big ? 190 : (wide ? 150 : 132)
  const rounded = theme.name === 'AFLF'

  const closeMenus = () => { setMenuOpen(false) }
  const startEdit = (field) => {
    setErr('')
    setDraft(field === 'name' ? (ev.name || '') : dateInputValue(ev.date))
    setEditing(field)
    closeMenus()
  }
  const saveField = async (field) => {
    if (busy) return
    if (field === 'name' && !draft.trim()) { setErr('Name cannot be empty'); return }
    setBusy(true); setErr('')
    try {
      const payload = field === 'name' ? { name: draft.trim() } : { date: draft || null, day: weekdayOf(draft) }
      await updateEvent(ev.id, field === 'name' ? payload : { date: payload.date })
      onPatched && onPatched(ev.id, payload)
      setEditing('')
    } catch (e) {
      setErr(e.message || 'Could not save the change')
    } finally { setBusy(false) }
  }
  const onPickFile = async (file) => {
    if (!file || busy) return
    const fileType = String(file.type || '').toLowerCase()
    const fileName = String(file.name || '')
    if (!fileType.startsWith('image/') && !IMAGE_EXT_RE.test(fileName)) {
      setErr('Please choose an image file (JPG, PNG, WebP, GIF, AVIF, BMP, TIFF, SVG, HEIC/HEIF).')
      return
    }
    setBusy(true); setErr('')
    try {
      const prepared = await prepareReportImage(file)
      if (localUrlRef.current) URL.revokeObjectURL(localUrlRef.current)
      const local = URL.createObjectURL(prepared)
      localUrlRef.current = local
      setBannerUrl(local)
      const fd = new FormData()
      fd.append('file', prepared, prepared.name)
      const res = await uploadEventBanner(fd)
      const url = (res && res.url) || ''
      if (!url) throw new Error('Upload finished but no image URL was returned.')
      await updateEvent(ev.id, { banner: url })
      onPatched && onPatched(ev.id, { banner: url })
      setBannerBust(Date.now())
    } catch (e) {
      setErr(e.message || 'Banner upload failed')
      setBannerUrl(evBanner)
    } finally {
      setBusy(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  return (
    <div className="eh-activity-card" style={{
      display: 'flex', flexDirection: 'column', background: '#fff', height: '100%',
      border: `2px solid ${theme.accent || theme.colorLight}`,
      borderRadius: rounded ? 12 : 10, overflow: 'hidden',
      breakInside: 'avoid', pageBreakInside: 'avoid',
    }}>
      <div style={{ position: 'relative', width: '100%', height: imgH, background: '#f1f5f9', overflow: 'hidden', flexShrink: 0, borderRadius: rounded ? 10 : 0 }}>
        {ev.banner ? (
          <SafeImg src={bannerUrl || ev.banner} alt={ev.name} height="100%" radius={rounded ? 10 : 0} fallback={EVENT_PHOTO_PLACEHOLDER} />
        ) : (
          <SafeImg src={EVENT_PHOTO_PLACEHOLDER} alt={ev.name || 'Event photo'} height="100%" radius={rounded ? 10 : 0} />
        )}
        {badge && <span style={{ position: 'absolute', top: 8, right: 8, fontSize: 9, fontWeight: 700, color: '#fff', background: STATUS_COLOR[ev.status] || '#6b7280', borderRadius: 999, padding: '3px 9px', textTransform: 'uppercase' }}>{ev.status || '—'}</span>}

        <button
          type="button" title="Event actions" className="no-print" data-html2canvas-ignore="true"
          onClick={e => { e.stopPropagation(); setMenuOpen(o => !o) }}
          style={{ position: 'absolute', top: 8, left: 8, zIndex: 3, width: 24, height: 24, borderRadius: '50%', border: 'none', background: 'rgba(17,24,39,0.62)', color: '#fff', fontSize: 15, fontWeight: 700, lineHeight: '22px', cursor: 'pointer', padding: 0 }}
        >⋯</button>
        {menuOpen && (
          <div className="no-print" data-html2canvas-ignore="true" onClick={e => e.stopPropagation()} style={{ position: 'absolute', top: 36, left: 8, zIndex: 4, background: '#fff', border: '1px solid var(--line, #e5e7eb)', borderRadius: 8, boxShadow: '0 10px 30px rgba(0,0,0,0.18)', padding: 4, minWidth: 176 }}>
            <CardMenuItem onClick={() => { closeMenus(); fileRef.current && fileRef.current.click() }}>🖼 Upload / Change Banner</CardMenuItem>
            <CardMenuItem onClick={() => startEdit('name')}>✏️ Edit Event Name</CardMenuItem>
            <CardMenuItem onClick={() => startEdit('date')}>📅 Edit Date</CardMenuItem>
            <CardMenuItem onClick={() => { closeMenus(); navigate('/event-head/events/' + ev.id) }}>👁 View Event Details</CardMenuItem>
          </div>
        )}
        <input ref={fileRef} type="file" accept="image/*,.heic,.heif,.hif,.avif,.bmp,.gif,.tif,.tiff,.svg,.ico,.jfif" hidden onChange={e => onPickFile(e.target.files && e.target.files[0])} />
      </div>
      <div style={{ padding: big ? '12px 14px' : '10px 12px', display: 'flex', flexDirection: 'column', gap: 8, flex: 1 }}>
        {editing === 'name' ? (
          <div className="no-print" data-html2canvas-ignore="true">
            <input style={CARD_INPUT} value={draft} autoFocus onChange={e => setDraft(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') saveField('name'); if (e.key === 'Escape') setEditing('') }} />
            <div style={{ display: 'flex', gap: 6, marginTop: 5 }}>
              <button type="button" style={CARD_BTN_PRIMARY} disabled={busy} onClick={() => saveField('name')}>{busy ? 'Saving…' : 'Save'}</button>
              <button type="button" style={CARD_BTN} disabled={busy} onClick={() => { setEditing(''); setErr('') }}>Cancel</button>
            </div>
          </div>
        ) : (
          <div style={{ fontSize: big ? 15 : 13, fontWeight: 800, color: '#1a1a2e', lineHeight: 1.25 }}>{ev.name}</div>
        )}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 12px', fontSize: 11, color: '#6b7280', fontWeight: 600 }}>
          {editing === 'date' ? (
            <div className="no-print" data-html2canvas-ignore="true" style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
              <input type="date" style={{ ...CARD_INPUT, width: 'auto' }} value={draft} autoFocus onChange={e => setDraft(e.target.value)} />
              <button type="button" style={CARD_BTN_PRIMARY} disabled={busy} onClick={() => saveField('date')}>{busy ? 'Saving…' : 'Save'}</button>
              <button type="button" style={CARD_BTN} disabled={busy} onClick={() => { setEditing(''); setErr('') }}>Cancel</button>
            </div>
          ) : (
            <span>📅 {fmtDate(ev.date)}{ev.day ? ` · ${ev.day.split(' ')[0]}` : ''}</span>
          )}
          {ev.venue && <span>📍 {ev.venue}</span>}
        </div>
        {(ev.sector_name || ev.activity_name) && (
          <div style={{ fontSize: 11, color: '#4b5563', fontWeight: 600, lineHeight: 1.35 }}>
            🏷 {ev.sector_name && ev.activity_name ? `${ev.sector_name} · ${ev.activity_name}` : (ev.sector_name || ev.activity_name)}
          </div>
        )}
        {err && <div className="no-print" data-html2canvas-ignore="true" style={{ fontSize: 11, color: '#dc2626', fontWeight: 600 }}>{err}</div>}
      </div>
    </div>
  )
}

function ReportCardFooter({ theme, n, monthLabel, yearLabel }) {
  const c = theme.contact || {}
  const hasContact = c.phone || c.email || c.website || c.address
  return (
    <div style={{ borderTop: `3px solid ${theme.accent || theme.color}`, background: theme.colorLight, padding: '12px 16px' }}>
      {hasContact && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 18px', fontSize: 11, color: theme.colorDark, fontWeight: 600 }}>
          {c.phone && <span>📞 {c.phone}</span>}
          {c.email && <span>✉️ {c.email}</span>}
          {c.website && <span>🌐 {c.website}</span>}
          {c.address && <span style={{ flexBasis: '100%' }}>📍 {c.address}</span>}
        </div>
      )}
      {(theme.social || []).length > 0 && (
        <div style={{ marginTop: 6, display: 'flex', flexWrap: 'wrap', gap: '4px 18px', fontSize: 11, color: theme.colorDark, fontWeight: 600 }}>
          {theme.social.map((s, i) => <span key={i}>{s.label}: {s.handle}</span>)}
        </div>
      )}
    </div>
  )
}

// ─────────────────────────────────────────────────────────────
// MANN-only "MONTH IN ACTION" mosaic layout.
// Featured hero + alternating large/small photo cells + a
// 3-column impact row. Every event cell shows its banner and
// all of its information.
// ─────────────────────────────────────────────────────────────
function MonthInActionLayout({ n, theme, monthLabel, yearLabel, cardRef, onPatched }) {
  const events = n.events || []

  // Every event renders through the shared ActivityCard so all three NGO
  // variants keep the same date / title / description / impact structure.
  const Cell = ({ e, big, badge }) => <ActivityCard ev={e} theme={theme} big={big} badge={badge} onPatched={onPatched} />

  return (
    <div ref={cardRef} className="eh-ngo-card" style={{ border: `2px solid ${theme.color}`, borderRadius: 14, overflow: 'hidden', background: '#fff', pageBreakInside: 'avoid' }}>
      <ReportCardHeader logo={n.logo || theme.logo} theme={theme} ngoName={n.ngo_name} monthLabel={monthLabel} yearLabel={yearLabel} eventCount={n.events_count} />

      <div style={{ padding: '16px 16px 8px' }}>
        {events.length === 0 ? (
          <div style={{ color: '#9ca3af', fontSize: 13, padding: '8px 0 24px', textAlign: 'center' }}>No events for this month.</div>
        ) : (
          <>
            {/* Section title */}
            <div style={{ fontSize: 15, letterSpacing: 3, color: theme.color, fontWeight: 800, textAlign: 'center', textTransform: 'uppercase' }}>📸 Month in Action</div>
            <div style={{ fontSize: 11, letterSpacing: 2, color: '#6b7280', fontWeight: 600, textAlign: 'center', textTransform: 'uppercase' }}>Stories • People • Impact</div>
            <div style={{ width: 70, height: 3, background: theme.color, margin: '8px auto 14px', borderRadius: 2 }} />

            {/* 1 · Featured hero — large photo */}
            <div style={{ marginBottom: 12 }}>
              <Cell e={events[0]} big />
            </div>

            {/* 2 · Large then small */}
            {events[1] && (
              <div style={{ display: 'grid', gridTemplateColumns: '1.6fr 1fr', gap: 12, marginBottom: 12 }}>
                <Cell e={events[1]} big />
                <Cell e={events[2]} />
              </div>
            )}

            {/* 3 · Small then large */}
            {events[3] && (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.6fr', gap: 12, marginBottom: 12 }}>
                <Cell e={events[3]} />
                <Cell e={events[4]} big />
              </div>
            )}

            {/* 4 · People / Participation / Impact strip */}
            <div style={{ background: `linear-gradient(90deg, ${theme.color}, ${theme.colorDark})`, color: '#fff', textAlign: 'center', padding: '10px 12px', borderRadius: 8, fontSize: 12, fontWeight: 800, letterSpacing: 3, marginBottom: 12 }}>
              PEOPLE • PARTICIPATION • IMPACT
            </div>

            {/* 5 · 3-column impact row */}
            {(events[5] || events[6] || events[7]) && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12, marginBottom: 12 }}>
                <Cell e={events[5]} />
                <Cell e={events[6]} />
                <Cell e={events[7]} />
              </div>
            )}

            {/* 6 · Any remaining events */}
            {events.length > 8 && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 12 }}>
                {events.slice(8).map((e, i) => <Cell key={e.id ?? i} e={e} />)}
              </div>
            )}
          </>
        )}
      </div>

      <ReportCardFooter theme={theme} n={n} monthLabel={monthLabel} yearLabel={yearLabel} />
    </div>
  )
}

// ─────────────────────────────────────────────────────────────
// AFLF-only "GLIMPSES FROM THE FIELD" mosaic layout.
// Featured photo on the left (tall) with event cells around it,
// then rows of photo cells. Every event shows its banner and all
// of its information.
// ─────────────────────────────────────────────────────────────
function GlimpsesLayout({ n, theme, monthLabel, yearLabel, cardRef, onPatched }) {
  const events = n.events || []

  const Cell = ({ e, big, wide }) => <ActivityCard ev={e} theme={theme} big={big} wide={wide} onPatched={onPatched} />

  const ev = (i) => events[i]
  const rest = events.slice(11)

  return (
    <div ref={cardRef} className="eh-ngo-card" style={{ border: `2px solid ${theme.color}`, borderRadius: 14, overflow: 'hidden', background: '#fff', pageBreakInside: 'avoid' }}>
      <ReportCardHeader logo={n.logo || theme.logo} theme={theme} ngoName={n.ngo_name} monthLabel={monthLabel} yearLabel={yearLabel} eventCount={n.events_count} />

      <div style={{ padding: '16px 16px 8px' }}>
        {events.length === 0 ? (
          <div style={{ color: '#9ca3af', fontSize: 13, padding: '8px 0 24px', textAlign: 'center' }}>No events for this month.</div>
        ) : (
          <>
            {/* Section title */}
            <div style={{ fontSize: 15, letterSpacing: 3, color: theme.color, fontWeight: 800, textAlign: 'center', textTransform: 'uppercase' }}>📸 Glimpses From The Field</div>
            <div style={{ width: 70, height: 3, background: theme.color, margin: '10px auto 14px', borderRadius: 2 }} />

            {/* Featured (left, tall) + right column (2, 3, 4) */}
            <div style={{ display: 'grid', gridTemplateColumns: '1.3fr 1fr', gap: 12, marginBottom: 12 }}>
              <Cell e={ev(0)} big />
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <Cell e={ev(1)} wide />
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, flex: 1 }}>
                  <Cell e={ev(2)} />
                  <Cell e={ev(3)} />
                </div>
              </div>
            </div>

            {/* Row of three: 5, 6, 7 */}
            {(ev(4) || ev(5) || ev(6)) && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12, marginBottom: 12 }}>
                <Cell e={ev(4)} />
                <Cell e={ev(5)} />
                <Cell e={ev(6)} />
              </div>
            )}

            {/* Row of two: 8, 9 */}
            {(ev(7) || ev(8)) && (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 12 }}>
                <Cell e={ev(7)} />
                <Cell e={ev(8)} />
              </div>
            )}

            {/* Row of three: 10, 11, 12 */}
            {(ev(9) || ev(10) || ev(11)) && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12, marginBottom: 12 }}>
                <Cell e={ev(9)} />
                <Cell e={ev(10)} />
                <Cell e={ev(11)} />
              </div>
            )}

            {/* Any remaining events */}
            {rest.length > 0 && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 12 }}>
                {rest.map((e, i) => <Cell key={e.id ?? i} e={e} />)}
              </div>
            )}
          </>
        )}
      </div>

      <ReportCardFooter theme={theme} n={n} monthLabel={monthLabel} yearLabel={yearLabel} />
    </div>
  )
}

/* BSCT monthly "Report Card" template (/bsct.jpeg, 1131 x 1600 px).
   The artwork has 20 empty card slots (4 rows x 5 columns). Each slot is a
   yellow-bordered rounded card: a glass "photo window" on top and a navy text
   panel below. The slot coordinates below were measured from the image itself
   (top-left of the yellow border, in image pixels; slot size 203 x 274), so a
   programme card lands exactly on top of its slot. The columns drift a few
   pixels from row to row in the artwork, hence one x per slot rather than a
   fixed pitch. More than 20 programmes continue on a second template page. */
const BSCT_W = 1131
const BSCT_H = 2192
const BSCT_SLOT_W = 203
const BSCT_SLOT_H = 274
const BSCT_SLOTS = [
  [35, 250], [250, 250], [464, 250], [677, 250], [892, 250],
  [31, 546], [245, 546], [459, 546], [674, 546], [887, 546],
  [26, 841], [241, 841], [455, 841], [669, 841], [883, 841],
  [31, 1138], [245, 1138], [459, 1138], [674, 1138], [887, 1138],
  [26, 1433], [241, 1433], [455, 1433], [669, 1433], [883, 1433],
  [22, 1728], [236, 1728], [450, 1728], [667, 1728], [883, 1728],
]
const BSCT_PER_PAGE = BSCT_SLOTS.length
const BSCT_COLS = 5
const BSCT_ROWS = 6
const BSCT_ROW_PITCH = 295.33 // distance between two slot rows in the artwork
const BSCT_FOOT_H = 190       // the footer band of the artwork (image rows 2002-2192)
// Inside a slot (relative to the slot's top-left): 6px yellow border, photo
// window down to y=159, navy text panel from y=160 to the bottom border.
const BSCT_BORDER = 6
const BSCT_PHOTO_H = 153
const BSCT_TEXT_TOP = 158

const BSCT_HEAD_FONT = "Impact, 'Arial Narrow', 'Oswald', sans-serif"
const BSCT_HAPPY_FONT = "Oswald, 'Arial Narrow', sans-serif"
const BSCT_NUM_FONT = "Georgia, 'Times New Roman', serif"
// Width of `text` at a 1px font size, measured with the real font stack, so the
// title and the footer count can be fitted to their space whatever font the
// machine ends up using (Impact is narrow, the fallback fonts are not).
function textEm(text, font, style = '800') {
  try {
    const c = textEm._c || (textEm._c = document.createElement('canvas'))
    const ctx = c.getContext('2d')
    ctx.font = `${style} 100px ${font}`
    return ctx.measureText(text).width / 100
  } catch { return String(text).length * 0.6 }
}

function useElWidth(ref) {
  const [w, setW] = useState(0)
  useEffect(() => {
    const el = ref.current
    if (!el) return undefined
    const update = () => setW(el.getBoundingClientRect().width)
    update()
    if (typeof ResizeObserver === 'undefined') return undefined
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [ref])
  return w
}

function BsctTemplatePage({ monthLabel, yearLabel, happyCount, rows, dragKey, overKey, startDrag, endDrag, dragOverCard, dropOnCard, dropAtEnd }) {
  const ref = useRef(null)
  const w = useElWidth(ref)
  // Everything inside a slot is designed in image pixels and scaled by k, so
  // the page looks the same at any on-screen width and in the exported PDF.
  const k = (w || BSCT_W) / BSCT_W
  const px = (n) => Math.round(n * k * 100) / 100
  // The page is only as tall as the rows that are really used: the footer band
  // moves up to sit right under the last row, so no empty space is left.
  const nRows = Math.max(1, Math.min(BSCT_ROWS, Math.ceil(rows.length / BSCT_COLS)))
  const cut = (BSCT_ROWS - nRows) * BSCT_ROW_PITCH
  const Hp = BSCT_H - cut
  const titleTxt = `${String(monthLabel || '').toUpperCase()} REPORT CARD ${yearLabel || ''}`.trim()
  // Fit the title to the ribbon (690px wide in the artwork) and the footer
  // line to the free space left of the count (590px).
  const titleFs = Math.min(56, 690 / Math.max(0.1, textEm(titleTxt, BSCT_HEAD_FONT)))
  // The count is whatever was typed in the "Happy Family count" box; a "+" is
  // added unless it already ends with one. Empty box = the line is left out.
  const typed = String(happyCount ?? '').trim()
  const countTxt = typed ? (typed.endsWith('+') ? typed : `${typed}+`) : ''
  const footW = 54 * textEm('HAPPY FAMILY', BSCT_HAPPY_FONT, '700') + 14 + 62 * textEm(countTxt, BSCT_NUM_FONT, 'italic 700')
  const footK = Math.min(1, 590 / Math.max(1, footW))
  const innerW = BSCT_SLOT_W - BSCT_BORDER * 2
  const innerH = BSCT_SLOT_H - BSCT_BORDER * 2
  return (
    <div
      ref={ref}
      className="bsct-page"
      style={{
        position: 'relative', width: '100%', aspectRatio: `${BSCT_W} / ${Hp}`,
        backgroundImage: "url('/bsct-blank.png')", backgroundSize: '100% auto', backgroundPosition: '0 0', backgroundRepeat: 'no-repeat',
        backgroundColor: '#fff', overflow: 'hidden',
      }}
      onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move' }}
      onDrop={dropAtEnd}
    >
      {/* Footer band of the artwork (thanks line + contact bar), pinned to the
          bottom so it follows the last used row. */}
      <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: `${(BSCT_FOOT_H / Hp) * 100}%`, backgroundImage: "url('/bsct-blank.png')", backgroundRepeat: 'no-repeat', backgroundSize: `100% ${(BSCT_H / BSCT_FOOT_H) * 100}%`, backgroundPosition: '0 100%', pointerEvents: 'none' }} />
      {/* Title on the denim ribbon. The ribbon in /bsct-blank.jpg is empty, so
          the month and year come from the report that is being viewed. */}
      <div style={{ position: 'absolute', left: `${(285 / BSCT_W) * 100}%`, width: `${(723 / BSCT_W) * 100}%`, top: `${(80 / Hp) * 100}%`, height: `${(62 / Hp) * 100}%`, display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none' }}>
        <span style={{
          fontFamily: BSCT_HEAD_FONT, fontWeight: 800, color: '#FFF200', whiteSpace: 'nowrap',
          fontSize: px(titleFs), lineHeight: 1.1,
          textShadow: [[-2, 0], [2, 0], [0, -2], [0, 2], [-2, -2], [2, -2], [-2, 2], [2, 2]].map(([a, b]) => `${px(a)}px ${px(b)}px 0 #0a1f44`).join(', ') + `, 0 ${px(3)}px ${px(4)}px rgba(0,0,0,0.35)`,
        }}>{titleTxt}</span>
      </div>
      {/* "HAPPY FAMILY <count>" in the footer, right aligned like the artwork */}
      {countTxt && (
        <div style={{ position: 'absolute', right: `${((BSCT_W - 1108) / BSCT_W) * 100}%`, top: `${((BSCT_H - BSCT_FOOT_H + 36 - cut) / Hp) * 100}%`, height: `${(90 / Hp) * 100}%`, display: 'flex', alignItems: 'center', gap: px(14 * footK), whiteSpace: 'nowrap', pointerEvents: 'none' }}>
          <span style={{ fontFamily: BSCT_HAPPY_FONT, fontWeight: 700, fontSize: px(60 * footK), lineHeight: 1.1, color: '#2a6fc0', letterSpacing: '4px', }}>HAPPY FAMILY</span>
          <span style={{ fontFamily: BSCT_NUM_FONT, fontStyle: 'italic', fontWeight: 700, fontSize: px(62 * footK), lineHeight: 1.1, color: '#0f2547' }}>{countTxt}</span>
        </div>
      )}
      {rows.map((ev, i) => {
        const [sx, sy] = BSCT_SLOTS[i]
        const key = String(ev.id)
        const badge = reportBadge(ev)
        const d = ev.date ? new Date(String(ev.date).slice(0, 10) + 'T00:00:00') : null
        const dateTxt = d && !isNaN(d) ? d.toLocaleDateString('en-IN', { day: '2-digit', month: 'long', year: 'numeric' }) : '—'
        return (
          <div
            key={ev.id ?? i}
            className={`eh-report-card${dragKey === key ? ' dragging' : ''}${overKey === key ? ' drag-over' : ''}`}
            style={{
              position: 'absolute',
              left: `${(sx / BSCT_W) * 100}%`, top: `${(sy / Hp) * 100}%`,
              width: `${(BSCT_SLOT_W / BSCT_W) * 100}%`, height: `${(BSCT_SLOT_H / Hp) * 100}%`,
              // The page background is the artwork with every empty slot removed;
              // this slot gets its own frame cut out of the original artwork.
              backgroundImage: "url('/bsct.jpeg')", backgroundRepeat: 'no-repeat',
              backgroundSize: `${(BSCT_W / BSCT_SLOT_W) * 100}% ${(BSCT_H / BSCT_SLOT_H) * 100}%`,
              backgroundPosition: `${(sx / (BSCT_W - BSCT_SLOT_W)) * 100}% ${(sy / (BSCT_H - BSCT_SLOT_H)) * 100}%`,
              borderRadius: px(30),
            }}
            draggable
            onDragStart={startDrag(key)}
            onDragEnd={endDrag}
            onDragOver={(e) => dragOverCard(key)(e)}
            onDrop={(e) => dropOnCard(key)(e)}
          >
            <div style={{ position: 'absolute', left: px(BSCT_BORDER), top: px(BSCT_BORDER), width: px(innerW), height: px(innerH), borderRadius: px(24), overflow: 'hidden' }}>
              {/* Photo window */}
              <div style={{ position: 'relative', height: px(BSCT_PHOTO_H), background: '#e5eef7', overflow: 'hidden' }}>
                <ReportCardImage ev={ev} height={px(BSCT_PHOTO_H)} radius={0} fit="cover" />
                <span data-html2canvas-ignore={badge.text === 'COMPLETED' ? 'true' : undefined} style={{ position: 'absolute', top: px(10), right: px(12), fontSize: px(12), lineHeight: 1.2, fontWeight: 700, color: '#fff', background: badge.color, borderRadius: 999, padding: `${px(3)}px ${px(10)}px`, textTransform: 'uppercase', whiteSpace: 'nowrap' }}>{badge.text}</span>
                <span
                  className="eh-drag-handle no-print"
                  data-html2canvas-ignore="true"
                  title="Drag to reorder"
                  aria-label="Drag to reorder" style={{ position: 'absolute', top: 8, left: 8, zIndex: 10, cursor: 'grab', pointerEvents: 'auto' }}
                >⠿</span>
              </div>
              {/* Text sits on the navy panel that is already part of the artwork */}
              <div style={{ position: 'absolute', left: px(10), right: px(10), top: px(BSCT_TEXT_TOP), bottom: px(6), overflow: 'hidden', color: '#fff' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: px(6), marginBottom: px(4) }}>
                  <span style={{ background: '#FFC72C', color: '#16365f', borderRadius: px(6), padding: `${px(1)}px ${px(8)}px`, fontSize: px(13), lineHeight: 1.35, fontWeight: 800, whiteSpace: 'nowrap' }}>{dateTxt}</span>
                  {/* <span style={{ fontSize: px(12), lineHeight: 1.3, color: '#dbe7f7', whiteSpace: 'nowrap' }}>{ev.day || ''}</span> */}
                </div>
                <div style={{ fontSize: px(15), lineHeight: `${px(18)}px`, fontWeight: 700, maxHeight: px(54), overflow: 'hidden', overflowWrap: 'anywhere' }}>
                  {ev.event_name || ev.festival || '—'}
                </div>
                {ev.venue && (
                  <div style={{ marginTop: px(3), fontSize: px(11.5), lineHeight: `${px(15)}px`, height: px(15), color: '#dbe7f7', whiteSpace: 'nowrap', overflow: 'hidden' }}>📍 {ev.venue}</div>
                )}
              </div>
            </div>
          </div>
        )
      })}
    </div>
  )
}

/* MANN monthly "Report Card" template (/Monthly-Report-Card-Mann.jpg,
   1414 x 2000 px). The artwork has a pink title ribbon at the top and a
   3 x 3 grid of programme cards (396 x 360 each). Inside every card the bands
   are: a pink header (the event name), a white date strip, a light-blue photo
   window and an olive footer (the venue). The coordinates below were measured
   from the artwork itself, so a programme card lands exactly on its slot.
   More than 9 programmes continue on a second template page; when a page uses
   fewer than 3 rows the footer band moves up so no empty card row is left. */
const MANN_W = 1414
const MANN_H = 2000
const MANN_CARD_W = 312
const MANN_CARD_H = 393
// 4 columns x 3 rows; the last row has only 2 cards (the text block sits beside them)
const MANN_SLOTS = [
  [35, 235], [379, 235], [723, 235], [1067, 235],
  [35, 830], [379, 830], [723, 830], [1067, 830],
  [35, 1430], [379, 1430],
]
const MANN_PER_PAGE = MANN_SLOTS.length
const MANN_COLS = 4
const MANN_ROWS = 3
const MANN_ROW_BOTTOMS = [628, 1223, 1823] // bottom edge of each card row
// Bottom block of the artwork (tagline + thank you + contact strip). When the
// last row is not needed it moves up and the leftover card art is whited out.
const MANN_BAND_TOP = 1600
const MANN_BAND_H = MANN_H - MANN_BAND_TOP
const MANN_BAND_PATCH = { x: 22, w: 710, h: 323, bottom: 77 }
// Sub-regions inside a card, in artwork pixels (relative to the card's top-left).
const MANN_TITLE = { x: 20, y: 8, w: 278, h: 76 }
const MANN_ITEM = { x: 27, y: 90, w: 268, h: 42 }
const MANN_PHOTO = { x: 4, y: 153, w: 286, h: 230 }
const MANN_FONT = "'Poppins', 'Segoe UI', Arial, sans-serif"

function MannTemplatePage({ monthLabel, yearLabel, rows, dragKey, overKey, startDrag, endDrag, dragOverCard, dropOnCard, dropAtEnd }) {
  const ref = useRef(null)
  const w = useElWidth(ref)
  // Everything is designed in artwork pixels and scaled by k, so the page looks
  // the same at any on-screen width and in the exported PDF.
  const k = (w || MANN_W) / MANN_W
  const px = (n) => Math.round(n * k * 100) / 100
  // Only as tall as the rows that are really used: the footer band moves up to
  // sit right under the last row, so no empty card row is left behind.
  const nRows = rows.length === 0 ? MANN_ROWS : Math.max(1, Math.min(MANN_ROWS, Math.ceil(rows.length / MANN_COLS)))
  const trimmed = nRows < MANN_ROWS
  const Hp = trimmed ? MANN_ROW_BOTTOMS[nRows - 1] + 30 + MANN_BAND_H : MANN_H
  const slotsShown = trimmed ? nRows * MANN_COLS : MANN_SLOTS.length
  const emptySlots = rows.length === 0 ? [] : MANN_SLOTS.slice(rows.length, slotsShown)
  const titleTxt = `${monthLabel || ''} Monthly Stories of Impact`.trim()
  const titleFs = Math.min(60, 1100 / Math.max(0.1, textEm(titleTxt, MANN_FONT)))
  return (
    <div
      ref={ref}
      className="mann-page"
      style={{
        position: 'relative', width: '100%', aspectRatio: `${MANN_W} / ${Hp}`,
        backgroundImage: "url('/Monthly-Report-Card-Mann.jpg')", backgroundSize: '100% auto', backgroundPosition: '0 0', backgroundRepeat: 'no-repeat',
        backgroundColor: '#fff', overflow: 'hidden',
      }}
      onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move' }}
      onDrop={dropAtEnd}
    >
      {trimmed && (
        <>
          <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: `${(MANN_BAND_H / Hp) * 100}%`, backgroundImage: "url('/Monthly-Report-Card-Mann.jpg')", backgroundRepeat: 'no-repeat', backgroundSize: `100% ${(MANN_H / MANN_BAND_H) * 100}%`, backgroundPosition: '0 100%', pointerEvents: 'none' }} />
          <div style={{ position: 'absolute', left: `${(MANN_BAND_PATCH.x / MANN_W) * 100}%`, width: `${(MANN_BAND_PATCH.w / MANN_W) * 100}%`, bottom: `${(MANN_BAND_PATCH.bottom / Hp) * 100}%`, height: `${(MANN_BAND_PATCH.h / Hp) * 100}%`, background: '#fff', pointerEvents: 'none' }} />
        </>
      )}
      {/* unused slots: hide the placeholder card art */}
      {emptySlots.map(([ex, ey], j) => (
        <div key={`empty-${j}`} style={{ position: 'absolute', left: `${((ex - 8) / MANN_W) * 100}%`, top: `${((ey - 8) / Hp) * 100}%`, width: `${((MANN_CARD_W + 22) / MANN_W) * 100}%`, height: `${((MANN_CARD_H + 22) / Hp) * 100}%`, background: '#fff', pointerEvents: 'none' }} />
      ))}
      {/* Month + year on the blank pink ribbon at the top. */}
      <div style={{ position: 'absolute', left: `${(96 / MANN_W) * 100}%`, width: `${(1228 / MANN_W) * 100}%`, top: `${(68 / Hp) * 100}%`, height: `${(120 / Hp) * 100}%`, display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none' }}>
        <span style={{ fontFamily: MANN_FONT, fontWeight: 800, color: '#fff', whiteSpace: 'nowrap', letterSpacing: px(1), fontSize: px(titleFs), lineHeight: 1.1, textShadow: `0 ${px(2)}px ${px(4)}px rgba(0,0,0,0.25)` }}>{titleTxt}</span>
      </div>
      {rows.map((ev, i) => {
        const [sx, sy] = MANN_SLOTS[i]
        const key = String(ev.id)
        const badge = reportBadge(ev)
        const d = ev.date ? new Date(String(ev.date).slice(0, 10) + 'T00:00:00') : null
        const dateTxt = d && !isNaN(d) ? d.toLocaleDateString('en-IN', { day: '2-digit', month: 'long', year: 'numeric' }) : '—'
        const item = String(ev.tagline || '').trim().replace(/^distributed\s*item\s*:?\s*/i, '')
        return (
          <div
            key={ev.id ?? i}
            className={`eh-report-card${dragKey === key ? ' dragging' : ''}${overKey === key ? ' drag-over' : ''}`}
            style={{
              position: 'absolute',
              left: `${(sx / MANN_W) * 100}%`, top: `${(sy / Hp) * 100}%`,
              width: `${(MANN_CARD_W / MANN_W) * 100}%`, height: `${(MANN_CARD_H / Hp) * 100}%`,
            }}
            draggable
            onDragStart={startDrag(key)}
            onDragEnd={endDrag}
            onDragOver={(e) => dragOverCard(key)(e)}
            onDrop={(e) => dropOnCard(key)(e)}
          >
            {/* Pink header band: date on top, event name below it */}
            <div style={{ position: 'absolute', left: px(MANN_TITLE.x), top: px(MANN_TITLE.y), width: px(MANN_TITLE.w), height: px(MANN_TITLE.h), display: 'flex', flexDirection: 'column', padding: `${px(4)}px ${px(6)}px`, boxSizing: 'border-box', color: '#fff', fontFamily: MANN_FONT, overflow: 'hidden' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: px(6), fontSize: px(20), fontWeight: 700, lineHeight: 1.1, whiteSpace: 'nowrap' }}>
                <span>{dateTxt}</span>
                {/* {ev.day && <span style={{ opacity: 0.85, fontSize: px(20), fontWeight: 600 }}>• {ev.day}</span>} */}
              </div>
              <div style={{ marginTop: px(3), fontSize: px(20), fontWeight: 800, lineHeight: 1.15, overflow: 'hidden', overflowWrap: 'anywhere' }}>
                {ev.event_name || ev.festival || '—'}
              </div>
            </div>
            {/* White strip: the Distributed Item (event tagline) */}
            <div style={{ position: 'absolute', left: px(MANN_ITEM.x), top: px(MANN_ITEM.y), width: px(MANN_ITEM.w), height: px(MANN_ITEM.h), display: 'flex', alignItems: 'center', justifyContent: 'center', gap: px(6), padding: `0 ${px(6)}px`, boxSizing: 'border-box', fontFamily: MANN_FONT, overflow: 'hidden', whiteSpace: 'nowrap' }} title={item || undefined}>
              {item ? (
                <span style={{ fontSize: px(15), fontWeight: 800, color: '#7a1f4d', overflow: 'hidden', textOverflow: 'ellipsis' }}>{item}</span>
              ) : null}
            </div>
            {/* Photo in the light-blue window */}
            <div style={{ position: 'absolute', left: px(MANN_PHOTO.x), top: px(MANN_PHOTO.y), width: px(MANN_PHOTO.w), height: px(MANN_PHOTO.h), background: '#e5eef7', overflow: 'hidden', borderRadius: px(6) }}>
              <ReportCardImage ev={ev} height={px(MANN_PHOTO.h)} radius={0} fit="fill" />
              <span data-html2canvas-ignore={badge.text === 'COMPLETED' ? 'true' : undefined} style={{ position: 'absolute', top: px(8), right: px(10), fontSize: px(11), lineHeight: 1.2, fontWeight: 700, color: '#fff', background: badge.color, borderRadius: 999, padding: `${px(2)}px ${px(8)}px`, textTransform: 'uppercase', whiteSpace: 'nowrap' }}>{badge.text}</span>
              <span
                className="eh-drag-handle no-print"
                data-html2canvas-ignore="true"
                title="Drag to reorder"
                aria-label="Drag to reorder" style={{ position: 'absolute', top: 8, left: 8, zIndex: 10, cursor: 'grab', pointerEvents: 'auto' }}
              >⠿</span>
            </div>
            {/* Venue on the olive footer band */}
            {/* {ev.venue && (
              <div style={{ position: 'absolute', left: px(MANN_VENUE.x), top: px(MANN_VENUE.y), width: px(MANN_VENUE.w), height: px(MANN_VENUE.h), display: 'flex', alignItems: 'center', justifyContent: 'center', textAlign: 'center', color: '#3f4a00', fontFamily: MANN_FONT, fontSize: px(11.5), fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                📍 {ev.venue}
              </div>
            )} */}
          </div>
        )
      })}
    </div>
  )
}

/* Monthly NGO card: the planner's SELECTED Festival / Day rows for the month,
   one line per programme (Date | Festival / Day | Programme | Beneficiary |
   Location). The report is driven by the planner, not by the events listing, so
   a programme is never dropped by event de-duplication and test / duplicate
   events never appear here.

   The programme cards can be dragged into a different order (the handle on the
   photo). The order is not kept in the browser - it is handed to the parent,
   which saves it in the database, so it survives a reload and is the same for
   everyone who opens the report. */
   
function FestivalProgrammeCard({ n, theme, monthLabel, yearLabel, happyCount, cardRef, onReorder }) {
  // Every programme of the month is listed, not only the photographed ones: a
  // programme that was planned and run but has no photo uploaded yet is still
  // a programme of that month. It carries the placeholder and the "Pending"
  // badge, so the grid matches the count in the card header — which used to
  // say "25 programmes" above a grid that showed only the photographed ones.
  const rows = (n.events || [])
  const headerBg = theme.color
  const bannerSrc = theme.name === 'BSCT' ? null : (n.banner || theme.banner)
  const rounded = theme.name === 'AFLF'
  // The card being dragged, and the card it is currently hovering over.
  const [dragKey, setDragKey] = useState(null)
  const [overKey, setOverKey] = useState(null)

  const startDrag = (key) => (e) => {
    setDragKey(key)
    e.dataTransfer.effectAllowed = 'move'
    try { e.dataTransfer.setData('text/plain', '') } catch { /* some browsers throw */ }
    // Suppress the browser's default drag ghost (a snapshot of the dragged
    // element / its containing block), which otherwise shows as a "copy of
    // the card image" while dragging.
    try {
      const c = document.createElement('canvas')
      c.width = 1; c.height = 1
      e.dataTransfer.setDragImage(c, 0, 0)
    } catch { /* setDragImage unsupported */ }
  }
  const endDrag = () => { setDragKey(null); setOverKey(null) }
  const dragOverCard = (key) => (e) => {
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    if (overKey !== key) setOverKey(key)
  }
  // Dropping a card on another one puts it in that card's place.
  const dropOnCard = (key) => (e) => {
    e.preventDefault()
    // The grid around the cards drops a card at its end, so a drop on a card
    // must not also travel up to the grid.
    e.stopPropagation()
    const from = dragKey
    setDragKey(null)
    setOverKey(null)
    if (!from || from === key) return
    const keys = rows.map(r => String(r.id))
    const a = keys.indexOf(from)
    const b = keys.indexOf(key)
    if (a < 0 || b < 0) return
    const next = [...keys]
    next.splice(b, 0, next.splice(a, 1)[0])
    onReorder?.(next)
  }
  // Dropping on the empty space of the grid moves the card to the end.
  const dropAtEnd = (e) => {
    e.preventDefault()
    const from = dragKey
    setDragKey(null)
    setOverKey(null)
    if (!from) return
    const keys = rows.map(r => String(r.id))
    const a = keys.indexOf(from)
    if (a < 0 || a === keys.length - 1) return
    const next = [...keys]
    next.push(next.splice(a, 1)[0])
    onReorder?.(next)
  }
  // MANN: the programmes are laid straight onto the report-card artwork, 12 per
  // template page, instead of the generic 5-column grid. The template is shown
  // even for a month with no programmes (blank card), so the MANN report never
  // falls back to the old letterhead layout.
  if (theme.name === 'MANN') {
    const pages = []
    if (rows.length === 0) pages.push([])
    else for (let i = 0; i < rows.length; i += MANN_PER_PAGE) pages.push(rows.slice(i, i + MANN_PER_PAGE))
    return (
      <div ref={cardRef} className="eh-ngo-card mann-pages" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        {pages.map((chunk, pi) => (
          <MannTemplatePage
            key={pi}
            monthLabel={monthLabel}
            yearLabel={yearLabel}
            rows={chunk}
            dragKey={dragKey}
            overKey={overKey}
            startDrag={startDrag}
            endDrag={endDrag}
            dragOverCard={dragOverCard}
            dropOnCard={dropOnCard}
            dropAtEnd={dropAtEnd}
          />
        ))}
      </div>
    )
  }
  // BSCT: the programmes are laid straight onto the report-card artwork, 20 per
  // template page, instead of the generic 5-column grid.
  if (theme.name === 'BSCT') {
    const pages = []
    if (rows.length === 0) pages.push([])
    else for (let i = 0; i < rows.length; i += BSCT_PER_PAGE) pages.push(rows.slice(i, i + BSCT_PER_PAGE))
    return (
      <div ref={cardRef} className="eh-ngo-card bsct-pages" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        {pages.map((chunk, pi) => (
          <BsctTemplatePage
            key={pi}
            monthLabel={monthLabel}
            yearLabel={yearLabel}
            happyCount={happyCount}
            rows={chunk}
            dragKey={dragKey}
            overKey={overKey}
            startDrag={startDrag}
            endDrag={endDrag}
            dragOverCard={dragOverCard}
            dropOnCard={dropOnCard}
            dropAtEnd={dropAtEnd}
          />
        ))}
      </div>
    )
  }
  return (
    <div ref={cardRef} className="eh-ngo-card" style={{ border: `2px solid ${headerBg}`, borderRadius: 12, overflow: 'hidden', background: theme.name === 'BSCT' ? "url('/bsct.jpeg') center top / 100% auto no-repeat" : '#fff', minHeight: theme.name === 'BSCT' ? 990 : undefined, position: 'relative', pageBreakInside: 'avoid' }}>
      {theme.name !== 'BSCT' && <ReportCardHeader logo={n.logo || theme.logo} theme={theme} ngoName={n.ngo_name} monthLabel={monthLabel} yearLabel={yearLabel} eventCount={n.events_count} />}

      {/* Optional letterhead band */}
      {bannerSrc && (
        <div style={{ height: 84, background: '#f1f5f9', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center', borderBottom: `3px solid ${headerBg}` }}>
          <SafeImg src={bannerSrc} alt="" height={84} radius={0} />
        </div>
      )}

      <div style={{ padding: '14px 16px', marginTop: theme.name === 'BSCT' ? 210 : 0 }}>
        {rows.length === 0 ? (
          <div style={{ color: '#9ca3af', fontSize: 13, padding: 8 }}>No completed programmes for this month.</div>
        ) : (
          <div
            style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 12 }}
            onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move' }}
            onDrop={dropAtEnd}
          >
            {rows.map((ev, i) => {
              const key = String(ev.id)
              const badge = reportBadge(ev)
              return (
                <div
                  key={ev.id ?? i}
                  className={`eh-activity-card eh-report-card${dragKey === key ? ' dragging' : ''}${overKey === key ? ' drag-over' : ''}`}
                  style={{ border: `2px solid ${theme.accent || theme.colorLight}`, borderRadius: rounded ? 12 : 10, background: '#fff', overflow: 'hidden', boxShadow: '0 1px 2px rgba(0,0,0,0.04)' }}
                  draggable
                  onDragStart={startDrag(key)}
                  onDragEnd={endDrag}
                  onDragOver={(e) => dragOverCard(key)(e)}
                  onDrop={(e) => dropOnCard(key)(e)}
                >
                  <div style={{ position: 'relative', height: 110, background: '#f1f5f9', borderRadius: rounded ? 10 : 0, overflow: 'hidden' }}>
                    <ReportCardImage ev={ev} height={130} radius={rounded ? 10 : 0} fit="contain" />
                    <span data-html2canvas-ignore={badge.text === 'COMPLETED' ? 'true' : undefined} style={{ position: 'absolute', top: 8, right: 8, fontSize: 9, fontWeight: 700, color: '#fff', background: badge.color, borderRadius: 999, padding: '3px 9px', textTransform: 'uppercase' }}>{badge.text}</span>

                    <span
                      className="eh-drag-handle no-print"
                      data-html2canvas-ignore="true"
                      title="Drag to reorder"
                      aria-label="Drag to reorder" style={{ position: 'absolute', top: 8, left: 8, zIndex: 10, cursor: 'grab', pointerEvents: 'auto' }}
                    >⠿</span>
                  </div>
                  <div style={{ padding: '10px 12px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                      <span style={{ background: headerBg, color: '#fff', borderRadius: 6, padding: '2px 8px', fontSize: 11, fontWeight: 700 }}>
                        {ev.date ? new Date(String(ev.date).slice(0, 10) + 'T00:00:00').toLocaleDateString('en-IN', { day: '2-digit', month: 'long', year: 'numeric' }) : '—'}
                      </span>
                      <span style={{ fontSize: 11, color: '#6b7280' }}>{ev.day || ''}</span>
                    </div>
                    {/* The event's own full name is the card title — the festival
                        it was planned on only stays as a small note underneath,
                        and only when the two are actually different. */}
                    <div style={{ fontSize: 13, fontWeight: 700, color: theme.headingColor, marginBottom: 4, overflowWrap: 'anywhere' }}>
                      {ev.event_name || ev.festival || '—'}
                    </div>
                    {/* {ev.event_name && ev.festival_name && ev.event_name !== ev.festival_name && (
                      <div style={{ fontSize: 11, color: '#6b7280', marginBottom: 4 }}>{ev.festival_name}</div>
                    )} */}
                    {ev.venue && <div style={{ fontSize: 11, color: '#6b7280', marginTop: 6 }}>📍 {ev.venue}</div>}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {theme.name !== 'BSCT' && <ReportCardFooter theme={theme} n={n} monthLabel={monthLabel} yearLabel={yearLabel} />}
    </div>
  )
}

/* Page-break planner for the monthly PDF. Given the raster y-ranges that must
   stay intact (event cards, header, footer) it returns the offsets at which a
   tall NGO card is cut into pages WITHOUT splitting any of those blocks. Every
   break lands in a gap between blocks; only a single block taller than a whole
   page is force-split, and even then it starts on a fresh page first. */
function computePageBreaks(intervals, totalPx, pagePx) {
  const total = Math.max(0, Math.round(totalPx))
  const page = Math.max(1, Math.round(pagePx))
  if (total <= page) return [0, total]
  const ranges = (intervals || [])
    .map(([a, b]) => [Math.max(0, Math.floor(a)), Math.min(total, Math.ceil(b))])
    .filter(([a, b]) => b > a)
    .sort((x, y) => x[0] - y[0])
  const merged = []
  for (const r of ranges) {
    const last = merged[merged.length - 1]
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1])
    else merged.push([r[0], r[1]])
  }
  const contains = (p) => merged.find(([a, b]) => p > a && p < b) || null
  const breaks = [0]
  let y = 0
  let guard = 0
  while (y < total - 1 && guard++ < 10000) {
    const pageEnd = y + page
    if (pageEnd >= total) { breaks.push(total); break }
    let cut = pageEnd
    const hit = contains(pageEnd)
    if (hit) cut = hit[0] > y ? hit[0] : pageEnd
    if (cut <= y) cut = pageEnd
    breaks.push(cut)
    y = cut
  }
  if (breaks[breaks.length - 1] < total) breaks.push(total)
  return breaks
}

/* Render a DOM node to a downloaded A4 PDF. Used by the single-event ("daily")
   report and the all-events summary download buttons, which previously only
   called window.print() — that produced nothing on browsers/setups where the
   print CSS is not applied and could never save a file. This rasterises the
   report with html2canvas and slices it into A4 pages at the gaps between
   keep-together blocks (tables, the report header and the footer), reusing the
   same page-break planner as the monthly export. Assets (images/fonts) are
   awaited first so photos are not blank. */
async function exportElementToPdf(el, filename) {
  if (!el) throw new Error('Nothing to export — generate the report first.')
  const { default: html2canvas } = await import('html2canvas')
  const { default: jsPDF } = await import('jspdf')
  const pdf = new jsPDF('p', 'mm', 'a4')
  const pageW = 210
  const pageH = 297
  const margin = 8
  const contentW = pageW - margin * 2
  const contentH = pageH - margin * 2

  await Promise.all(
    [...el.querySelectorAll('img')].map(img =>
      img.complete
        ? Promise.resolve()
        : new Promise(resolve => { img.onload = () => resolve(); img.onerror = () => resolve() })
    )
  )
  await (document.fonts && document.fonts.ready)

  const canvas = await html2canvas(el, {
    scale: 2,
    useCORS: true,
    backgroundColor: '#ffffff',
    logging: false,
    imageTimeout: 15000,
  })

  const pxPerMm = canvas.width / contentW
  const pageHeightPx = contentH * pxPerMm

  const elRect = el.getBoundingClientRect()
  const sc = canvas.width / (elRect.width || el.offsetWidth || canvas.width)
  const toPx = (r) => [(r.top - elRect.top) * sc, (r.bottom - elRect.top) * sc]
  const keepTogether = []
  try {
    for (const s of el.querySelectorAll('.eh-report-body, .eh-print-brand, .eh-print-footer')) {
      keepTogether.push(toPx(s.getBoundingClientRect()))
    }
    for (const t of el.querySelectorAll('table')) keepTogether.push(toPx(t.getBoundingClientRect()))
  } catch { /* measurement is best-effort; slicing still works */ }

  const breaks = computePageBreaks(keepTogether, canvas.height, pageHeightPx)
  for (let i = 0; i < breaks.length - 1; i++) {
    const start = Math.round(breaks[i])
    const end = Math.round(breaks[i + 1])
    if (end <= start) continue
    const slice = document.createElement('canvas')
    slice.width = canvas.width
    slice.height = end - start
    slice.getContext('2d').drawImage(canvas, 0, start, canvas.width, end - start, 0, 0, canvas.width, end - start)
    const sliceData = slice.toDataURL('image/jpeg', 0.95)
    const sliceHeightMm = (end - start) / pxPerMm
    if (i > 0) pdf.addPage()
    pdf.addImage(sliceData, 'JPEG', margin, margin, contentW, sliceHeightMm)
  }
  pdf.save(filename)
}

export default function EventReports({ initialMode = 'daily', accent = '#1d4ed8', accent2 = '#6b38d4' } = {}) {
  // Deep link from an event's "Report" button: /event-head/reports?event=<id>.
  // The id is consumed once, right after the events list loads, so the event is
  // selected and its report generated without the user picking it again.
  const [searchParams] = useSearchParams()
  const requestedEventRef = useRef(searchParams.get('event') || '')
  const requestedHandledRef = useRef(false)
  // Set by the completion flow (…&autodownload=1) so the freshly completed
  // event's Daily Report PDF downloads as soon as it has rendered.
  const requestedAutodownloadRef = useRef(searchParams.get('autodownload') === '1')
  const autodownloadDoneRef = useRef(false)
  // Set by the completion flow (…&completed=1) so a confirmation toast shows
  // once when the report page opens after an event is marked Completed.
  const completedToastRef = useRef(searchParams.get('completed') === '1')
  const [toast, setToast] = useState('')

  const [events, setEvents] = useState([])
  const [selectedEvent, setSelectedEvent] = useState('')
  const [reportType, setReportType] = useState('material')
  const [reportData, setReportData] = useState(null)
  const [loading, setLoading] = useState(false)
  const [statusFilter, setStatusFilter] = useState('')
  const [allData, setAllData] = useState(null)
  const [allLoading, setAllLoading] = useState(false)

  const [refreshing, setRefreshing] = useState(false)

  // The report screen has exactly TWO jobs, so it shows exactly two tabs:
  //   daily   → one event you created for a day, with a downloadable report
  //   monthly → every event of a chosen month, grouped by NGO
  // Keeping them behind a tab is the whole point: previously the daily picker,
  // the all-events summary and the monthly cards were stacked on one page, which
  // made it unclear where a single day's report came from.
  const [mode, setMode] = useState(initialMode)

  // ── Monthly Report state ──
  const now = new Date()
  const [monthlyMonth, setMonthlyMonth] = useState(String(now.getMonth() + 1).padStart(2, '0'))
  const [monthlyYear, setMonthlyYear] = useState(String(now.getFullYear()))
  const [monthlyNgo, setMonthlyNgo] = useState('')
  const [monthlyData, setMonthlyData] = useState(null)
  const [monthlyLoading, setMonthlyLoading] = useState(false)
  // ── Daily planner-events card grid (Monthly Planner events for a month) ──
  const [plannerCardsMonth, setPlannerCardsMonth] = useState(String(now.getMonth() + 1).padStart(2, '0'))
  const [plannerCardsYear, setPlannerCardsYear] = useState(String(now.getFullYear()))
  const [plannerCards, setPlannerCards] = useState([])
  const [plannerCardsLoading, setPlannerCardsLoading] = useState(false)
  const [plannerCardsReload, setPlannerCardsReload] = useState(0)
  const [plannerCardsNgo, setPlannerCardsNgo] = useState('')
  const [plannerCardsWarning, setPlannerCardsWarning] = useState('')
  const [plannerLinks, setPlannerLinks] = useState([])
  const [deletingPlannerEventId, setDeletingPlannerEventId] = useState(null)
  // The number shown after "HAPPY FAMILY" on the BSCT report card. Typed by the
  // user and remembered in this browser; 4290 is the figure the artwork had.
  const [happyFamily, setHappyFamily] = useState(() => {
    try { const v = localStorage.getItem('bsct_happy_family'); return v == null ? '4290' : v } catch { return '4290' }
  })
  useEffect(() => { try { localStorage.setItem('bsct_happy_family', happyFamily) } catch { /* storage unavailable */ } }, [happyFamily])
  const [ngos, setNgos] = useState([])
  // Default the Daily Report planner cards to BSCT so they match the BSCT Monthly
  // Planner view; the user can still switch to All NGOs or another NGO.
  useEffect(() => {
    if (plannerCardsNgo || !Array.isArray(ngos) || ngos.length === 0) return
    const bsct = ngos.find((n) => /bsct|being\s*sevak/i.test(String(n?.name || n?.ngo_name || n?.code || '')))
    const pick = bsct || ngos[0]
    const id = pick?.id ?? pick?.ngo_id
    if (id != null && id !== '') setPlannerCardsNgo(String(id))
  }, [ngos, plannerCardsNgo])
  // The NGO picked in the "Planner events" dropdown above. The Create / Edit
  // Fallback NGO for the event form when a card carries no NGO of its own (e.g.
  // an important-day card). Empty when "All NGOs" is selected. A card that does
  // carry its own NGO always wins, so the event is created under the same NGO as
  // its planner row / suggestion — never a different one just because the report
  // filter says so.
  const reportNgoId = useMemo(() => {
    if (!plannerCardsNgo) return ''
    const exists = ngos.some((n) => String(n.id ?? n.ngo_id) === String(plannerCardsNgo))
    return exists ? String(plannerCardsNgo) : ''
  }, [ngos, plannerCardsNgo])
  // The order the programme cards were dragged into, per NGO. The saved order
  // lives in the database; this is only the arrangement the user has just
  // made, so the cards, the PDF and the Excel / CSV all follow it at once.
  const [cardOrder, setCardOrder] = useState({})
  // Create Event modal state (Monthly Report)
  const [createOpen, setCreateOpen] = useState(false)
  const [createName, setCreateName] = useState('')
  const [createDate, setCreateDate] = useState('')
  const [createNgoId, setCreateNgoId] = useState('')
  const [createVenue, setCreateVenue] = useState('')
  const [createBusy, setCreateBusy] = useState(false)
  const [createError, setCreateError] = useState('')

  const loadEvents = () => {
    setRefreshing(true)
    fetchEvents().then(data => {
      const list = Array.isArray(data) ? data : []
      const now = new Date()
      const normalized = list.map(e => {
        const rawStatus = String(e.status || '').trim()
        const status = isSubmitted(rawStatus) ? 'Submitted' : (COMPLETED.includes(rawStatus) ? 'Completed' : ALL_STATUS.includes(rawStatus) ? rawStatus : 'Draft')
        let created = e.created_at || e.createdAt || null
        let isNew = false
        if (created) {
          const d = new Date(String(created).replace(' ', 'T'))
          if (!isNaN(d)) isNew = status === 'Submitted' && (now - d) / (1000 * 60 * 60 * 24) <= 7
        }
        return { ...e, status, status_new: isNew }
      })
      setEvents(normalized)
      const requested = requestedEventRef.current
      if (requested && !requestedHandledRef.current && normalized.some(e => String(e.id) === String(requested))) {
        requestedHandledRef.current = true
        // "All Events" so the deep-linked event is always present in the picker,
        // whatever its status (the default filter is Submitted only).
        setStatusFilter('')
        setSelectedEvent(String(requested))
        generate(requested)
      } else {
        setSelectedEvent(prev => prev || (normalized.find(e => e.status === 'Submitted')?.id) || '')
      }
    }).catch(e => console.error('EventReports fetchEvents:', e))
      .finally(() => setRefreshing(false))
  }

  // Apply an edit made on a monthly card to the loaded report, so the card,
  // the mosaic layouts and the PDF all reflect it without a full reload.
  const patchMonthlyEvent = (eventId, patch) => {
    setMonthlyData(prev => {
      if (!prev) return prev
      const ngos = (prev.ngos || []).map(n => ({
        ...n,
        events: (n.events || []).map(e => (String(e.id) === String(eventId) ? { ...e, ...patch } : e)),
      }))
      return { ...prev, ngos }
    })
  }

  useEffect(() => {
    loadEvents() /* eslint-disable-line react-hooks/exhaustive-deps */
    fetchWorkspaceNgos().then(list => setNgos(Array.isArray(list) ? list : [])).catch(() => setNgos([]))
    const onFocus = () => loadEvents() /* eslint-disable-line react-hooks/exhaustive-deps */
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [])

  // ── Fetch Monthly Planner selected events for the daily-mode card grid ──
  useEffect(() => {
    if (mode !== 'daily') return
    let alive = true
    setPlannerCardsLoading(true)
    setPlannerCardsWarning('')
    const yNum = Number(plannerCardsYear)
    const mNum = Number(plannerCardsMonth)
    const mm = String(mNum).padStart(2, '0')
    const monthKey = `${yNum}-${mm}`
    const nextM = new Date(yNum, mNum, 1)
    const start = `${monthKey}-01`
    const end = `${nextM.getFullYear()}-${String(nextM.getMonth() + 1).padStart(2, '0')}-01`
    const inMonth = (d) => String(d || '').slice(0, 7) === monthKey
    // Fetch suggestions, manual rows, and durable links in parallel, then merge + dedup once.
    Promise.all([
      getFestivalSuggestions({ month: plannerCardsMonth, year: plannerCardsYear, ngo_id: plannerCardsNgo || undefined, selected_only: true }).catch(() => []),
      getPlannerManualRows({ month: plannerCardsMonth, year: plannerCardsYear, ngo_id: plannerCardsNgo || undefined }).catch(() => []),
      getPlannerEventLinks({ start, end, ngo_id: plannerCardsNgo || undefined }).catch(() => []),
      fetchImportantDays({ year: yNum, month: mNum, start, end, scope: 'india' }).catch(() => ({ observances: [], days: [] })),
    ]).then(([suggList, manualRows, links, impDaysRes]) => {
      if (!alive) return
      if (impDaysRes?.ok === false) setPlannerCardsWarning(impDaysRes.error || 'The live important-days calendar could not be loaded. Showing the built-in reference days.')
      const rawSuggestions = (Array.isArray(suggList) ? suggList : []).filter(s => inMonth(s?.observance_date || s?.date))
      const manualSelected = (Array.isArray(manualRows) ? manualRows : []).filter(r =>
        r &&
        inMonth(r.observance_date) &&
        (String(r.name || '').trim() || String(r.body_text || '').trim())
      )
      const mappedManual = manualSelected.map(r => ({
        id: 'manual-' + r.id,
        observance_date: r.observance_date,
        festival: r.name || r.festival || '',
        title: r.body_text || r.name || '',
        ngo_id: r.row_ngo_id || r.ngo_id,
        ngo_name: (ngos.find(n => String(n.id) === String(r.row_ngo_id || r.ngo_id))?.name) || '',
        is_selected: true,
        suggested_event_id: null,
        _manual: true,
      }))
      const impList = (Array.isArray(impDaysRes?.observances) ? impDaysRes.observances
        : Array.isArray(impDaysRes?.days) ? impDaysRes.days : [])
        .filter(o => inMonth(o?.date) && o?.scope !== 'worldwide' && o?.type !== 'international')
      // Keep selected suggestions as Monthly Planner does: programme chips can exist
      // even when their festival is not in the India observance list. Observance
      // cards below are still restricted to the India scope.
      const suggestions = rawSuggestions
      const existingFestKeys = new Set([...suggestions, ...mappedManual].map(s => {
        const d = String(s.observance_date || s.date || '').slice(0, 10)
        return `${d}|${String(s.festival || s.title || '').trim().toLowerCase()}`
      }))
      const obsCards = []
      const seenObs = new Set()
      for (const o of impList) {
        const d = String(o?.date || o?.observance_date || '').slice(0, 10)
        const name = String(o?.name || o?.title || '').trim()
        if (!d || !name) continue
        const key = `${d}|${name.toLowerCase()}`
        if (seenObs.has(key) || existingFestKeys.has(key)) continue
        seenObs.add(key)
        obsCards.push({
          id: `obs-${d}-${name}`,
          observance_date: d,
          date: d,
          festival: name,
          title: name,
          ngo_id: plannerCardsNgo ? (plannerCardsNgo) : null,
          ngo_name: plannerCardsNgo ? ((ngos.find(n => String(n.id ?? n.ngo_id) === String(plannerCardsNgo))?.name) || '') : '',
          is_selected: true,
          suggested_event_id: null,
          _obs: true,
        })
      }
      const scopeNgo = String(plannerCardsNgo || '')
      const merged = [...suggestions, ...mappedManual, ...obsCards].filter((s) => {
        if (!scopeNgo) return true
        const id = String(s?.ngo_id ?? '').trim()
        return !id || id === scopeNgo
      })
      // Resolve evId for each card using durable links first
      const resolveEvId = (s) => {
        const sDate = s.observance_date || s.date
        const link = (Array.isArray(links) ? links : []).find(l =>
          String(l.observance_date || '').slice(0, 10) === String(sDate || '').slice(0, 10) &&
          (String(l.festival || '').trim() === '' || String(l.festival || '').trim().toLowerCase() === String(s.festival || s.title || '').trim().toLowerCase()) &&
          (!l.ngo_id || !s.ngo_id || String(l.ngo_id) === String(s.ngo_id))
        )
        if (link && link.event_id) {
          const linkedEv = (events || []).find(e => String(e.id ?? '') === String(link.event_id))
          // Trust the link only if it truly owns that event; a link shared onto a
          // sibling row's event is ignored so each card resolves to its own event.
          if (linkedEv && linkOwnsEvent(link, linkedEv, links)) return link.event_id
        }
        if (s.suggested_event_id) return s.suggested_event_id
        const match = (events || []).find(e => {
          if (!e || !sDate) return false
          const sameDate = String(e.date || '').slice(0, 10) === String(sDate).slice(0, 10)
          const sameNgo = !s.ngo_id || String(e.ngo_id) === String(s.ngo_id)
          const evName = String(e.name || '').split(' · ')[0].trim().toLowerCase()
          const cardName = String(s.festival || s.title || '').trim().toLowerCase()
          const nameMatch = evName !== '' && cardName !== '' && evName === cardName
          return sameDate && sameNgo && nameMatch && !eventOwnedByOtherFestival(e, s.festival || s.title, links)
        })
        return match ? match.id : null
      }
      // Dedup: one card per festival/day (merged across its selected programmes).
      // Cards resolving to the same event collapse; otherwise (date, festival, ngo)
      // is the key, so a festival with several selected programmes shows once.
      const groups = new Map()
      for (const s of merged) {
        const evId = resolveEvId(s)
        const sDate = s.observance_date || s.date
        // Keep distinct programmes as separate cards: only collapse exact duplicates
        // (same date + festival + ngo + programme title), so a festival with two
        // selected programmes shows both instead of one.
        const key = `${String(sDate || '').slice(0, 10)}|${String(s.festival || s.title || '').trim().toLowerCase()}|${String(s.ngo_id ?? '')}|${String(s.title || '').trim().toLowerCase()}`
        const cur = groups.get(key)
        if (!cur || (!cur.evId && evId)) groups.set(key, { s, evId })
      }
      const deduped = [...groups.values()].map(v => v.s)
      setPlannerCards(deduped)
      setPlannerLinks(Array.isArray(links) ? links : [])
    })
      .catch(() => { if (alive) setPlannerCards([]) })
      .finally(() => { if (alive) setPlannerCardsLoading(false) })
    return () => { alive = false }
  }, [mode, plannerCardsMonth, plannerCardsYear, plannerCardsNgo, plannerCardsReload])

  // Resolve every planner card to the event it produced (durable link → suggested
  // event → date + NGO + name match), so the Show filter and the cards read the
  // same event and the same status. Without this the filter could not tell what
  // a card's status is, because the cards are planner rows, not events.
  const plannerEventIndex = useMemo(() => {
    const eventById = new Map((events || []).map(e => [String(e.id), e]))
    const index = new Map()
    for (const s of plannerCards) {
      const sDate = String(s.observance_date || s.date || '').slice(0, 10)
      let id = null
      if (sDate) {
        const link = (plannerLinks || []).find(l =>
          String(l.observance_date || '').slice(0, 10) === sDate &&
          String(l.festival || '').trim().toLowerCase() === String(s.festival || s.title || '').trim().toLowerCase() &&
          (!l.ngo_id || !s.ngo_id || String(l.ngo_id) === String(s.ngo_id))
        )
        if (link && link.event_id) {
          // A durable link may point at an event that was later renamed or, worse,
          // shared with another row. Only trust it when the linked event is really
          // this card's programme; otherwise fall through so this row gets its OWN
          // event (Create) instead of editing a sibling row's event.
          const linkedEv = eventById.get(String(link.event_id))
          if (linkedEv && linkOwnsEvent(link, linkedEv, plannerLinks)) id = link.event_id
        }
      }
      if (id == null && s.suggested_event_id) id = s.suggested_event_id
      if (id == null && sDate) {
        const match = (events || []).find(e => {
          if (!e) return false
          const sameDate = String(e.date || '').slice(0, 10) === sDate
          const sameNgo = !s.ngo_id || String(e.ngo_id) === String(s.ngo_id)
          const evName = String(e.name || '').split(' · ')[0].trim().toLowerCase()
          const cardName = String(s.festival || s.title || '').trim().toLowerCase()
          const nameMatch = evName !== '' && cardName !== '' && evName === cardName
          return sameDate && sameNgo && nameMatch && !eventOwnedByOtherFestival(e, s.festival || s.title, plannerLinks)
        })
        if (match) id = match.id
      }
      index.set(s.id, { id, event: id != null ? (eventById.get(String(id)) || null) : null })
    }
    return index
  }, [plannerCards, plannerLinks, events])

  // The Show dropdown lists the statuses that actually occur on this month's
  // planner cards, so every option can match at least one card.
  const statusOptions = useMemo(() => {
    const seen = new Set()
    for (const v of plannerEventIndex.values()) {
      const st = String(v?.event?.status || '').trim()
      if (st) seen.add(st)
    }
    const order = ['Submitted', 'Completed', 'Approved', 'Rejected', 'Draft']
    return [...seen].sort((a, b) => {
      const ia = order.indexOf(a)
      const ib = order.indexOf(b)
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib) || a.localeCompare(b)
    })
  }, [plannerEventIndex])

  // Cards are shown date-wise: the festivals/planner rows of one day sit together
  // under that date, in calendar order, instead of one mixed grid for the month.
  // The Show dropdown filters these cards by the status of their linked event.
  const plannerCardGroups = useMemo(() => {
    const byDate = new Map()
    for (const s of plannerCards) {
      const d = String(s.observance_date || s.date || '').slice(0, 10)
      if (!d) continue
      if (statusFilter) {
        const linked = plannerEventIndex.get(s.id)
        const st = linked?.event ? String(linked.event.status || '') : ''
        if (st !== statusFilter) continue
      }
      if (!byDate.has(d)) byDate.set(d, [])
      byDate.get(d).push(s)
    }
    return [...byDate.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, cards]) => ({ date, cards }))
  }, [plannerCards, plannerEventIndex, statusFilter])

  const generate = async (forceId) => {
    // Guard against a DOM/SyntheticEvent (e.g. a bare onClick={generate}
    // handler) being passed where an event id is expected — a non-primitive
    // id would otherwise be stringified into the URL as "[object Object]".
    const raw = (forceId != null && typeof forceId !== 'object') ? forceId : selectedEvent
    const id = raw == null ? '' : String(raw)
    if (!id) return
    setLoading(true)
    setReportData(null)
    try {
      const data = await generateEventReport(id, reportType)
      setReportData(data)
      return data
    } catch (err) {
      alert('Failed to generate report: ' + (err?.message || 'Unknown error'))
      return null
    } finally { setLoading(false) }
  }

  const generateAll = async () => {
    setAllLoading(true)
    setAllData(null)
    try {
      const data = await generateAllEventsReport({ status: statusFilter || undefined })
      setAllData(data)
    } catch (err) { alert('Failed to load all events summary') }
    finally { setAllLoading(false) }
  }

  const generateMonthly = async () => {
    setMonthlyLoading(true)
    setMonthlyData(null)
    // A new month is a new set of cards: the arrangement made in the previous
    // month must not leak into this one. The saved order comes back with the
    // report itself.
    setCardOrder({})
    try {
      const data = await generateNgoMonthlyReport({ month: monthlyMonth, year: monthlyYear, ngo_id: monthlyNgo || undefined })
      setMonthlyData(data)
    } catch (err) { alert('Failed to load monthly report') }
    finally { setMonthlyLoading(false) }
  }

  const [editingEventId, setEditingEventId] = useState(null)
  const [createEntry, setCreateEntry] = useState(null)
  const [createActivities, setCreateActivities] = useState([])
  useEffect(() => {
    if (createOpen) {
      setCreateError('')
      // load activities for the selected NGO
      const ngoId = createEntry?.ngoId || createEntry?.suggestion?.ngo_id
      fetchActivities(ngoId ? { ngo_id: ngoId } : {}).then(list => setCreateActivities(Array.isArray(list) ? list : [])).catch(() => setCreateActivities([]))
    }
  }, [createOpen, createEntry])

  const submitCreateEvent = async () => {
    if (!createName.trim()) { setCreateError('Event name is required.'); return }
    const ng = createEntry?.ngoId || createNgoId || ''
    if (!ng) { setCreateError('Choose an NGO.'); return }
    setCreateBusy(true); setCreateError('')
    try {
      const payload = {
        name: createName.trim(),
        ngo_id: ng,
        date: createDate,
        venue: createVenue.trim() || null,
      }
      if (editingEventId) {
        await updateEvent(editingEventId, payload)
      } else {
        await createEvent({ ...payload, status: 'Draft' })
      }
      loadEvents()
      // refresh planner cards
      setPlannerCardsMonth(plannerCardsMonth)
      setCreateOpen(false)
      setEditingEventId(null)
    } catch (e) {
      setCreateError(e?.message || 'Could not save the event.')
    } finally {
      setCreateBusy(false)
    }
  }

  // The NGOs of the monthly report, with their programme cards in the order
  // they are arranged in. A card that is not in the saved order (a programme
  // added after the last drag) keeps its place at the end.
  const orderedNgos = useMemo(() => {
    const list = monthlyData?.ngos || []
    if (!list.length) return list
    return list.map(n => {
      const keys = cardOrder[String(n.ngo_id ?? '')]
      if (!keys || !keys.length) return n
      const events = n.events || []
      const byKey = new Map(events.map(ev => [String(ev.id), ev]))
      const wanted = keys.map(k => byKey.get(k)).filter(Boolean)
      if (!wanted.length) return n
      const used = new Set(wanted.map(ev => String(ev.id)))
      const rest = events.filter(ev => !used.has(String(ev.id)))
      return { ...n, events: [...wanted, ...rest] }
    })
  }, [monthlyData, cardOrder])

  // A programme card was dragged into a new place. The whole order of that
  // NGO is written to the database, so the arrangement is the same for
  // everyone who opens the report, and it survives a reload.
  const handleCardReorder = (ngoKey, visibleKeys) => {
    const ngo = (monthlyData?.ngos || []).find(n => String(n.ngo_id ?? '') === ngoKey)
    if (!ngo) return
    const all = ngo.events || []
    // EVERY programme card is draggable — the handle is on all of them — so the
    // order must be resolved against all of them. It used to be resolved
    // against the photographed cards only, which meant dragging a planned
    // programme (no photo yet) did nothing at all.
    const byKey = new Map(all.map(ev => [String(ev.id), ev]))
    const moved = visibleKeys.map(k => byKey.get(k)).filter(Boolean)
    // The dragged cards take the cards' own places in their new order; every
    // other card keeps the place it had.
    const slots = all.map((ev, i) => i)
    const next = [...all]
    slots.forEach((slot, k) => { if (moved[k]) next[slot] = moved[k] })
    const keys = next.map(ev => String(ev.id))
    setCardOrder(prev => ({ ...prev, [ngoKey]: keys }))
    setMonthlyReportCardOrder({
      month: Number(monthlyMonth),
      year: Number(monthlyYear),
      ngo_id: ngoKey,
      order: keys,
    }).catch(e => {
      console.error('EventReports save card order:', e)
      setToast('Could not save the new card order.')
      setTimeout(() => setToast(''), 4000)
    })
  }

  // Load the monthly report when the Monthly tab is opened, so its cards appear
  // without a click. It is deliberately NOT loaded on the Daily tab (or on page
  // open), so the day report is never buried under month cards.
  useEffect(() => {
    if (mode === 'monthly') generateMonthly() /* eslint-disable-line react-hooks/exhaustive-deps */
  }, [mode])



  const monthlyMonthLabel = monthlyData
    ? new Date(Number(monthlyData.year), Number(monthlyData.month) - 1, 1).toLocaleString('en-IN', { month: 'long' })
    : new Date(Number(monthlyYear), Number(monthlyMonth) - 1, 1).toLocaleString('en-IN', { month: 'long' })
  const monthlyYearLabel = monthlyData ? String(monthlyData.year) : String(monthlyYear)


  const monthlyReportElRef = useRef(null)
  const ngoCardRefs = useRef({})
  const exportMonthlyPDF = async () => {
    const ngos = orderedNgos
    if (!ngos.length) return
    try {
      const { default: html2canvas } = await import('html2canvas')
      const { default: jsPDF } = await import('jspdf')
      const pdf = new jsPDF('p', 'mm', 'a4')
      const pageW = 210
      const pageH = 297
      const margin = 8
      const contentW = pageW - margin * 2
      const contentH = pageH - margin * 2

      // One NGO card per page block. Each card is captured on its own; a card
      // taller than one page is split at the gaps BETWEEN event cards, so no
      // event card is ever cut in half and pages never overlap.
      let firstPage = true
      let deleteInitialPage = false
      for (const n of ngos) {
        const el = ngoCardRefs.current[String(n.ngo_id)]
        if (!el) continue
        await Promise.all(
          [...el.querySelectorAll('img')].map(img =>
            img.complete
              ? Promise.resolve()
              : new Promise(resolve => {
                img.onload = () => resolve()
                img.onerror = () => resolve()
              })
          )
        )
        await (document.fonts && document.fonts.ready)
        // BSCT / MANN template pages: each one is a finished A4 poster, so it is
        // captured on its own and placed full-bleed (no margins, no slicing).
        const templatePages = [...el.querySelectorAll('.bsct-page, .mann-page')]
        if (templatePages.length) {
          for (const pg of templatePages) {
            const pageCanvas = await html2canvas(pg, {
              scale: 2,
              useCORS: true,
              backgroundColor: '#ffffff',
              logging: false,
              imageTimeout: 15000,
              scrollX: 0,
              scrollY: -window.scrollY,
              windowWidth: document.documentElement.clientWidth,
              windowHeight: Math.max(document.documentElement.scrollHeight, pg.scrollHeight + 200),
              onclone: (doc, node) => {
                // saare scroll/clip karne wale parents ko khol do, taaki poora page paint ho
                let p = node.parentElement
                while (p) {
                  p.style.overflow = 'visible'
                  p.style.maxHeight = 'none'
                  p.style.height = 'auto'
                  p = p.parentElement
                }
              },
            })
            // The page is as tall as its used rows, so the PDF page is cut to
            // the same height (210mm wide) instead of leaving white space.
            const pgMm = Math.round(pageW * (pageCanvas.height / pageCanvas.width) * 100) / 100
            if (firstPage) deleteInitialPage = true
            pdf.addPage([pageW, pgMm], pgMm > pageW ? 'p' : 'l')
            firstPage = false
            pdf.addImage(pageCanvas.toDataURL('image/jpeg', 0.95), 'JPEG', 0, 0, pageW, pgMm)
          }
          continue
        }
        const canvas = await html2canvas(el, {
          scale: 2,
          useCORS: true,
          backgroundColor: '#ffffff',
          logging: false,
          imageTimeout: 15000,
        })
        const pxPerMm = canvas.width / contentW
        const pageHeightPx = contentH * pxPerMm

        // Measure the blocks that must stay whole (theme header, footer and
        // every event card) relative to the NGO card, in raster pixels.
        const elRect = el.getBoundingClientRect()
        const sc = canvas.width / (elRect.width || el.offsetWidth || canvas.width)
        const toPx = (r) => [(r.top - elRect.top) * sc, (r.bottom - elRect.top) * sc]
        const keepTogether = []
        try {
          const kids = el.children
          if (kids.length) keepTogether.push(toPx(kids[0].getBoundingClientRect()))
          if (kids.length > 1) keepTogether.push(toPx(kids[kids.length - 1].getBoundingClientRect()))
          for (const c of el.querySelectorAll('.eh-activity-card')) keepTogether.push(toPx(c.getBoundingClientRect()))
        } catch { /* measurement is best-effort; slicing still works */ }

        const breaks = computePageBreaks(keepTogether, canvas.height, pageHeightPx)

        if (!firstPage) pdf.addPage()
        firstPage = false

        for (let i = 0; i < breaks.length - 1; i++) {
          const start = Math.round(breaks[i])
          const end = Math.round(breaks[i + 1])
          if (end <= start) continue
          const slice = document.createElement('canvas')
          slice.width = canvas.width
          slice.height = end - start
          const ctx = slice.getContext('2d')
          ctx.drawImage(canvas, 0, start, canvas.width, end - start, 0, 0, canvas.width, end - start)
          const sliceData = slice.toDataURL('image/jpeg', 0.95)
          const sliceHeightMm = (end - start) / pxPerMm
          if (i > 0) pdf.addPage()
          pdf.addImage(sliceData, 'JPEG', margin, margin, contentW, sliceHeightMm)
        }
      }
      if (deleteInitialPage) pdf.deletePage(1)
      pdf.save(`monthly-report-${monthlyYearLabel}-${monthlyMonthLabel}.pdf`)
    } catch (err) {
      console.error('exportMonthlyPDF error:', err)
      alert('Failed to generate monthly PDF')
    }
  }

  const ev = reportData?.event || {}
  const isCompleted = COMPLETED.includes(ev.status)

  // NGO branding for the daily report: same logo, name and colour as the NGO's
  // monthly card. Prefer the code/logo the API resolved; fall back to matching
  // the NGO name, then to a numeric code/id.
  const dailyCode = ev.ngo_code || codeForName(ev.ngo_name) || (ev.ngo_id != null ? String(ev.ngo_id) : '')
  const dailyTheme = ngoTheme({ code: dailyCode })
  const dailyLogo = ev.ngo_logo || dailyTheme.logo
  const dailyNgoName = ev.ngo_name || dailyTheme.fullName || 'Report'

  // DOM refs for the downloadable reports. The buttons below export these nodes
  // to a real PDF file instead of calling window.print().
  const singleReportRef = useRef(null)
  const allSummaryRef = useRef(null)
  const [pdfBusy, setPdfBusy] = useState('') // '' | 'single' | 'all'

  const safeFile = (s) => String(s || '').trim().replace(/[^\w\-]+/g, '_').slice(0, 60) || 'report'

  const downloadSinglePdf = async () => {
    if (pdfBusy) return
    setPdfBusy('single')
    try {
      await exportElementToPdf(singleReportRef.current, `${safeFile(ev.name)}-${reportType}-report.pdf`)
    } catch (err) {
      console.error('single report PDF:', err)
      alert('Failed to generate report PDF: ' + (err?.message || 'Unknown error'))
    } finally { setPdfBusy('') }
  }

  /* Poster photos for a report. Events created through the Monthly Planner save
     their uploads on event_head_events.images and never create media rows, so
     the media list alone left those posters blank. Prefer real media rows, then
     fall back to the event's own images (read through the proxy so private S3
     URLs can be painted into the PDF). */
  const resolvePosterPhotos = async (data) => {
    const event = data?.event || {}
    const media = (data?.media || [])
      .filter(m => isImage(m.url) || /^image/i.test(String(m.type || m.mime_type || '')))
      .slice(0, 6)
    if (media.length) {
      return await Promise.all(media.map(async (m) => {
        if (m.id && event.id) {
          try { return await fetchMediaViewObjectUrl(event.id, m.id) } catch { /* keep raw url */ }
        }
        return m.url || ''
      })).then(list => list.filter(Boolean))
    }
    const images = Array.isArray(event.images) ? event.images.filter(Boolean).slice(0, 6) : []
    return await Promise.all(images.map(async (url, index) => {
      if (!event.id) return url
      try { return await fetchEventImageDataUrl(event.id, index, true) } catch { return url }
    }))
  }

  const posterPropsFor = (data, photos) => {
    const event = data?.event || {}
    const code = event.ngo_code || codeForName(event.ngo_name) || (event.ngo_id != null ? String(event.ngo_id) : '')
    const theme = ngoTheme({ code })
    const bsct = String(theme.name || '').toUpperCase() === 'BSCT'
    const isAflf = String(theme.name || '').toUpperCase() === 'AFLF'
    const teamMembers = (Array.isArray(data?.volunteers) ? data.volunteers : Array.isArray(event.volunteers) ? event.volunteers : [])
      .map(v => (typeof v === 'string' ? v : v?.name)).filter(Boolean)
    return {
      title: event.name || '',
      headline: event.poster_headline || event.name || '',
      date: event.date,
      description: event.description || '',
      venue: event.venue || '',
      tagline: event.tagline || '',
      slogan: event.slogan || '',
      footerQuote: event.footer_quote || '',
      reportNo: event.report_no || '',
      brandName: bsct ? 'Being Sevak' : (theme.fullName || event.ngo_name || 'Report'),
      brandSub: bsct ? 'Charitable Trust' : '',
      teamMembers,
      photos,
      logoUrl: isAflf ? '/logo/AFLF(logo).png' : (event.ngo_logo || theme.logo || ''),
      sevakBanoImage: '/logo/sevak-logo.png',
       brandImage: bsct ? '/logo/bsct-logo.png' : '',
       template: isAflf ? 'aflf' : 'bsct',
    }
  }

  /* The card's Download. Generates the report first, then renders the poster
     from that exact data (photos included) instead of racing the hidden poster
     that still belongs to the previously selected event. */
  const downloadPlannerPoster = async (eventId) => {
    if (pdfBusy) return
    setPdfBusy('poster')
    try {
      setSelectedEvent(String(eventId))
      const data = await generate(eventId)
      if (!data) return
      const photos = await resolvePosterPhotos(data)
      await renderPosterToPdf(posterPropsFor(data, photos), `${safeFile(data?.event?.name || 'event')}-poster.pdf`)
    } catch (err) {
      console.error('planner poster PDF:', err)
      alert('Failed to generate poster PDF: ' + (err?.message || 'Unknown error'))
    } finally { setPdfBusy('') }
  }

  const deleteDailyPlannerEvent = async (card, evId) => {
    if (!evId || deletingPlannerEventId) return
    if (!window.confirm('Delete this event? The card will stay, but the created event and its download will be removed.')) return
    setDeletingPlannerEventId(evId)
    try {
      await deleteEvent(evId)
      const sDate = String(card?.observance_date || card?.date || '').slice(0, 10)
      const cardName = String(card?.festival || card?.title || '').trim().toLowerCase()
      const link = (plannerLinks || []).find(l =>
        String(l?.observance_date || '').slice(0, 10) === sDate &&
        String(l?.festival || '').trim().toLowerCase() === cardName &&
        (!l?.ngo_id || !card?.ngo_id || String(l.ngo_id) === String(card.ngo_id))
      )
      if (link) {
        await deletePlannerEventLink({
          observance_date: sDate,
          festival: link.festival || card?.festival || card?.title || '',
          ngo_id: link.ngo_id || card?.ngo_id || null,
        }).catch(() => { })
      }
      setPlannerLinks(prev => (prev || []).filter(l =>
        !(String(l?.observance_date || '').slice(0, 10) === sDate &&
          String(l?.festival || '').trim().toLowerCase() === cardName &&
          (!l?.ngo_id || !card?.ngo_id || String(l.ngo_id) === String(card.ngo_id)))
      ))
      setEvents(prev => (prev || []).filter(e => String(e?.id) !== String(evId)))
      setPlannerCards(prev => (prev || []).map(c => c.id === card.id ? { ...c, suggested_event_id: null } : c))
      if (String(selectedEvent) === String(evId)) {
        setSelectedEvent('')
        setReportData(null)
      }
    } catch (e) {
      alert('Could not delete the event: ' + (e?.message || 'Unknown error'))
    } finally {
      setDeletingPlannerEventId(null)
    }
  }

  // Download ALL planner-event reports into one combined PDF
  const loadCoverImage = (src) => new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error(`Could not load image: ${src}`))
    img.src = src
  })

  const addCoverPage = (pdf, img, pageW = 210, pageH = 297) => {
    const canvas = document.createElement('canvas')
    canvas.width = 1240
    canvas.height = 1754
    const ctx = canvas.getContext('2d')
    const scale = Math.max(canvas.width / img.width, canvas.height / img.height)
    const w = img.width * scale
    const h = img.height * scale
    const x = (canvas.width - w) / 2
    const y = (canvas.height - h) / 2
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(img, x, y, w, h)
    pdf.addImage(canvas.toDataURL('image/jpeg', 0.95), 'JPEG', 0, 0, pageW, pageH)
  }

  const downloadAllPlannerPdf = async () => {
    if (pdfBusy) return
    // Use the same resolver the cards use, so a "All PDF" download can never
    // pull in a sibling row's event (the bug behind two rows editing together).
    const ids = plannerCards
      .map(s => plannerEventIndex.get(s.id)?.id)
      .filter(Boolean)
    if (!ids.length) { alert('No created events to download.'); return }
    // The combined PDF gets the cover/back of the NGO selected in the planner
    // filter: AFLF has its own pair, every other NGO keeps the default pair.
    const selectedNgo = (ngos || []).find(n => String(n.id ?? n.ngo_id) === String(plannerCardsNgo || ''))
    const selectedRawCode = String(selectedNgo?.code || '').toLowerCase()
    const selectedCode = ['aflf', 'bsct', 'mann'].includes(selectedRawCode)
      ? selectedRawCode
      : codeForName(selectedNgo?.name || selectedNgo?.ngo_name || '')
    const [coverSrc, backSrc] = selectedCode === 'aflf'
      ? ['/AFLF(cover).jpeg', '/AFLF(back).jpeg']
      : ['/cover.jpeg', '/back.jpeg']
    setPdfBusy('all')
    try {
      const [coverImg, backImg] = await Promise.all([
        loadCoverImage(coverSrc),
        loadCoverImage(backSrc),
      ])
      const { default: jsPDF } = await import('jspdf')
      const pdf = new jsPDF('p', 'mm', 'a4')
      addCoverPage(pdf, coverImg)
      let added = 0
      for (const id of ids) {
        const data = await generate(id)
        if (!data) continue
        const photos = await resolvePosterPhotos(data)
        const canvas = await renderPosterCanvas(posterPropsFor(data, photos))
        pdf.addPage()
        pdf.addImage(canvas.toDataURL('image/jpeg', 1.0), 'JPEG', 0, 0, 210, 297)
        added++
      }
      if (!added) { alert('No created events to download.'); return }
      pdf.addPage()
      addCoverPage(pdf, backImg)
      pdf.save(`all-planner-reports-${new Date().toISOString().slice(0, 10)}.pdf`)
    } catch (err) {
      console.error('all planner PDF:', err)
      alert('Failed to generate combined PDF: ' + (err?.message || 'Unknown error'))
    } finally { setPdfBusy('') }
  }

  // ── Event poster (Being Sevak style one-page sheet) ──
  const posterRef = useRef(null)
  const [posterPhotos, setPosterPhotos] = useState([])
  const posterPhotosRef = useRef([])
  useEffect(() => { posterPhotosRef.current = posterPhotos }, [posterPhotos])
  const [showPosterImage, setShowPosterImage] = useState(null)
  const posterMedia = (() => {
    const media = (reportData?.media || [])
      .filter(m => isImage(m.url) || /^image/i.test(String(m.type || m.mime_type || '')))
      .slice(0, 6)
    if (media.length) return media
    const images = Array.isArray(ev.images) ? ev.images.filter(Boolean).slice(0, 6) : []
    return images.map((url, index) => ({ url, index }))
  })()
  const posterMediaKey = posterMedia.map(m => m.id || m.url).join('|')
  useEffect(() => {
    let live = true
    const made = []
      ; (async () => {
        const out = []
        for (const m of posterMedia) {
          let src = m.url || ''
          if (m.id && ev.id) {
            try { src = await fetchMediaViewObjectUrl(ev.id, m.id); made.push(src) } catch { /* fall back to the raw url */ }
          } else if (m.index != null && ev.id) {
            // Planner-created events have no media rows; read images[i] through
            // the proxy so the S3 URL resolves (and the PDF can paint it).
            try { src = await fetchEventImageDataUrl(ev.id, m.index, true) } catch { /* fall back to the raw url */ }
          }
          out.push(src)
        }
        if (live) setPosterPhotos(out)
      })()
    return () => { live = false; made.forEach(u => { try { URL.revokeObjectURL(u) } catch { /* gone */ } }) }
  }, [posterMediaKey, ev.id]) /* eslint-disable-line react-hooks/exhaustive-deps */

  const posterTeam = (Array.isArray(reportData?.volunteers) ? reportData.volunteers : Array.isArray(ev.volunteers) ? ev.volunteers : [])
    .map(v => (typeof v === 'string' ? v : v?.name)).filter(Boolean)
   const isBsct = String(dailyTheme.name || '').toUpperCase() === 'BSCT'
   const isAflf = String(dailyTheme.name || '').toUpperCase() === 'AFLF'

  const downloadPosterPdf = async () => {
    if (pdfBusy) return
    setPdfBusy('poster')
    try {
      await exportPosterToPdf(posterRef.current, `${safeFile(ev.name)}-poster.pdf`, [
        ...posterPhotos, '/logo/sevak-logo.png', isBsct ? '/logo/bsct-logo.png' : '',
      ])
    } catch (err) {
      console.error('poster PDF:', err)
      alert('Failed to generate poster PDF: ' + (err?.message || 'Unknown error'))
    } finally { setPdfBusy('') }
  }

  /* The card's Show preview: render the poster from the freshly generated
     report (photos included) instead of waiting on the hidden poster. */
  const showPlannerPoster = async (eventId) => {
    try {
      setSelectedEvent(String(eventId))
      const data = await generate(eventId)
      if (!data) return
      const photos = await resolvePosterPhotos(data)
      const canvas = await renderPosterCanvas(posterPropsFor(data, photos))
      setShowPosterImage(canvas.toDataURL('image/jpeg', 0.92))
    } catch (err) {
      console.error('planner poster preview:', err)
      alert('Failed to show the poster: ' + (err?.message || 'Unknown error'))
    }
  }

  // Auto-download the daily report once after completion. The data is already
  // saved server-side, so if the PDF export fails the report stays on screen and
  // the normal "Download PDF" button acts as the retry.
  useEffect(() => {
    if (!requestedAutodownloadRef.current || autodownloadDoneRef.current) return
    if (!reportData) return
    autodownloadDoneRef.current = true
    // Drop the flag from the URL so a refresh does not re-trigger a download.
    try {
      const url = new URL(window.location.href)
      url.searchParams.delete('autodownload')
      window.history.replaceState({}, '', url.pathname + url.search + url.hash)
    } catch { /* non-browser */ }
    // Photos resolve asynchronously; give the poster a moment to paint them.
    const t = setTimeout(() => { downloadPosterPdf() }, 1800)
    return () => clearTimeout(t)
  }, [reportData]) /* eslint-disable-line react-hooks/exhaustive-deps */

  // One-shot confirmation toast after an event is marked Completed.
  useEffect(() => {
    if (!completedToastRef.current) return
    completedToastRef.current = false
    setToast('Event marked as Completed. Daily report generated.')
    try {
      const url = new URL(window.location.href)
      url.searchParams.delete('completed')
      window.history.replaceState({}, '', url.pathname + url.search + url.hash)
    } catch { /* non-browser */ }
    const t = setTimeout(() => setToast(''), 4000)
    return () => clearTimeout(t)
  }, [])

  const downloadAllPdf = async () => {
    if (pdfBusy) return
    setPdfBusy('all')
    try {
      await exportElementToPdf(allSummaryRef.current, `all-events-summary-${new Date().toISOString().slice(0, 10)}.pdf`)
    } catch (err) {
      console.error('all-events PDF:', err)
      alert('Failed to generate PDF: ' + (err?.message || 'Unknown error'))
    } finally { setPdfBusy('') }
  }

  const downloadBlob = (filename, content, mime) => {
    const b = new Blob([content], { type: mime })
    const url = URL.createObjectURL(b)
    const a = document.createElement('a')
    a.href = url; a.download = filename; a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  const exportJSON = () => downloadBlob(`report-${reportType}-${selectedEvent}.json`, JSON.stringify(reportData, null, 2), 'application/json')

  const exportCSV = (cols, rows, filename) => {
    const head = cols.map(c => c.label).join(',')
    const body = rows.map(r => cols.map(c => {
      let v = c.render ? c.render(r) : (r[c.key] != null ? String(r[c.key]) : '')
      v = String(v ?? '').replace(/,/g, ' ')
      return '"' + v + '"'
    }).join(',')).join('\n')
    downloadBlob(filename, head + '\n' + body, 'text/csv')
  }
  const exportAllCSV = (rows) => {
    const cols = [
      { key: 'name', label: 'Event' },
      { key: 'banner', label: 'Banner URL' },
      { key: 'ngo_name', label: 'NGO' },
      { key: 'sector_name', label: 'Sector' },
      { key: 'activity_name', label: 'Activity' },
      { key: 'date', label: 'Date' },
      { key: 'day', label: 'Day' },
      { key: 'start_time', label: 'Start' },
      { key: 'end_time', label: 'End' },
      { key: 'venue', label: 'Venue' },
      { key: 'status', label: 'Status' },
      { key: 'budget', label: 'Budget' },
    ]
    exportCSV(cols, rows, `all-events-summary-${new Date().toISOString().slice(0, 10)}.csv`)
  }

  const expenseCols = [
    { key: 'description', label: 'Description' },
    { key: 'category', label: 'Category' },
    { key: 'amount', label: 'Amount', render: r => money(r.amount) },
    { key: 'status', label: 'Status' },
  ]
  const attendanceCols = [
    { key: 'name', label: 'Name' },
    { key: 'role', label: 'Role' },
    { key: 'status', label: 'Status' },
  ]
  const distCols = [
    { key: 'beneficiary_name', label: 'Beneficiary' },
    { key: 'material', label: 'Material' },
    { key: 'quantity', label: 'Qty' },
  ]
  const checklistCols = [
    { key: 'label', label: 'Item' },
    { key: 'status', label: 'Status', render: r => (r.status ? '✓ Done' : 'Pending') },
    { key: 'notes', label: 'Notes' },
  ]
  const allCols = [
    { key: 'name', label: 'Event' },
    { key: 'banner_thumb', label: 'Banner', render: r => r.banner ? <SafeImg src={r.banner} alt="" height={32} radius={4} /> : <span style={{ color: '#d1d5db', fontSize: 11 }}>—</span> },
    { key: 'ngo_name', label: 'NGO' },
    { key: 'sector_name', label: 'Sector' },
    { key: 'activity_name', label: 'Activity' },
    { key: 'date', label: 'Date', render: r => fmtDate(r.date) },
    { key: 'day', label: 'Day' },
    { key: 'start_time', label: 'Start', render: r => fmtTime(r.start_time) },
    { key: 'end_time', label: 'End', render: r => fmtTime(r.end_time) },
    { key: 'venue', label: 'Venue' },
    { key: 'status', label: 'Status', render: r => <span style={{ color: STATUS_COLOR[r.status] || '#6b7280', fontWeight: 700 }}>{r.status}</span> },
    { key: 'budget', label: 'Budget', render: r => money(r.budget) },
  ]
  const mediaCols = [
    { key: 'title', label: 'Title', render: r => r.title || r.name || '—' },
    { key: 'media_type', label: 'Type', render: r => r.media_type || r.type || (isImage(r.url) ? 'Image' : '—') },
    { key: 'url', label: 'URL', render: r => r.url ? <a href={r.url} target="_blank" rel="noreferrer" style={{ color: '#2563eb' }}>View</a> : '—' },
  ]

  // Social-media publishing: never invent a date/time — blanks read as
  // "Not Uploaded" / "—" so an unpublished platform is obvious in the PDF.
  const socialPlatformLabel = { instagram: 'Instagram', facebook: 'Facebook', youtube: 'YouTube' }
  const socialStatusLabel = (s) => s === 'Uploaded' ? 'Uploaded' : s === 'Not Applicable' ? 'N/A' : 'Not Uploaded'
  const socialCols = [
    { key: 'platform', label: 'Platform', render: r => socialPlatformLabel[r.platform] || r.platform },
    { key: 'status', label: 'Status', render: r => socialStatusLabel(r.status) },
    { key: 'upload_date', label: 'Upload Date', render: r => (r.status === 'Uploaded' && r.upload_date) ? fmtDate(r.upload_date) : '—' },
    { key: 'upload_time', label: 'Upload Time', render: r => (r.status === 'Uploaded' && r.upload_time) ? fmtTime(r.upload_time) : '—' },
    { key: 'not_applicable_reason', label: 'Reason (Not Applicable)', render: r => r.not_applicable_reason || '—' },
  ]
  const socialRows = reportData?.social || []
  const socialResolved = socialRows.filter(s => s.status === 'Uploaded' || s.status === 'Not Applicable').length
  const showSocial = socialRows.length > 0 && (isCompleted || socialRows.some(s => s.status !== 'Pending'))

  const statusBadge = (s) => {
    const color = STATUS_COLOR[s] || '#6b7280'
    const label = STATUS_LABEL[s] || s
    return <span style={{ background: color, color: '#fff', borderRadius: 999, padding: '3px 10px', fontSize: 12, fontWeight: 700 }}>{label}</span>
  }

  const printHeader = (title, subtitle) => (
    <div className="eh-print-brand">
      <div style={{ fontSize: 20, fontWeight: 800, color: '#1a1a2e' }}>{title}</div>
      {subtitle && <div style={{ fontSize: 12, color: '#6b7280', marginTop: 2 }}>{subtitle}</div>}
    </div>
  )

  const printFooter = () => (
    <div className="eh-print-footer">
      Generated: {new Date().toLocaleString('en-IN')} · UCS CRM — Event Report · Confidential
    </div>
  )

  const selectStyle = { padding: '6px 10px', border: '1px solid var(--line)', borderRadius: 'var(--radius-sm)', fontSize: 13 }
  const labelStyle = { display: 'block', fontSize: 11, fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.4, color: '#6b7280', marginBottom: 4 }

  return (
    <div className="eh-ra" style={{ '--ra-accent': accent, '--ra-accent-2': accent2 }}>
      {toast && (
        <div className="no-print" style={{ position: 'fixed', top: 20, right: 20, zIndex: 3000, display: 'flex', alignItems: 'center', gap: 10, padding: '12px 18px', borderRadius: 12, background: '#065f46', color: '#fff', fontSize: 13.5, fontWeight: 600, boxShadow: '0 12px 34px rgba(0,0,0,0.22)' }}>
          <span>✓</span>{toast}
        </div>
      )}
      {/* ── Reports & Analytics: daily and monthly reporting ── */}
      <div className="eh-ra-hero no-print">
        <div className="eh-ra-icon" aria-hidden="true">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 3v18h18" /><rect x="7" y="12" width="3" height="6" rx="1" /><rect x="12" y="8" width="3" height="10" rx="1" /><rect x="17" y="5" width="3" height="13" rx="1" /></svg>
        </div>
        <div className="eh-ra-heading">
          <h3 className="eh-ra-title">Reports &amp; Analytics</h3>
          <div className="eh-ra-sub">View daily event reports or review the complete monthly performance, grouped by NGO.</div>
        </div>
        <div className="eh-ra-seg" role="tablist" aria-label="Report type">
          <button type="button" role="tab" aria-selected={mode === 'daily'} className={mode === 'daily' ? 'on' : ''} onClick={() => setMode('daily')}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" /><line x1="16" y1="2" x2="16" y2="6" /><line x1="8" y1="2" x2="8" y2="6" /><line x1="3" y1="10" x2="21" y2="10" /></svg>
            Daily Report
          </button>
          <button type="button" role="tab" aria-selected={mode === 'monthly'} className={mode === 'monthly' ? 'on' : ''} onClick={() => setMode('monthly')}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 3v18h18" /><rect x="7" y="11" width="3" height="7" rx="1" /><rect x="12" y="7" width="3" height="11" rx="1" /><rect x="17" y="4" width="3" height="14" rx="1" /></svg>
            Monthly Report
          </button>
        </div>
      </div>

      {/* ── DAILY EVENT controls ── */}
      {mode === 'daily' && (
        <div className="card no-print" style={{ marginBottom: 16 }}>
          <div className="card-pad" style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'flex-end' }}>
            <div>
              <label style={labelStyle}>Show</label>
              <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)} style={selectStyle}>
                <option value="">All Events</option>
                {statusOptions.map(st => <option key={st} value={st}>{st}</option>)}
              </select>
            </div>

            <button className="btn btn-sm" onClick={loadEvents} disabled={refreshing}>
              {refreshing ? 'Refreshing…' : '🔄 Refresh'}
            </button>
            {loading && <span style={{ fontSize: 12, color: '#6b7280' }}>Generating…</span>}
          </div>
        </div>
      )}

      {/* ── DAILY: Monthly Planner events as cards ── */}
      {mode === 'daily' && reportData && (
        <div aria-hidden="true" style={{ position: 'fixed', left: -10000, top: 0, pointerEvents: 'none' }}>
          <EventPosterReport
            ref={posterRef}
            title={ev.name || ''}
            headline={ev.poster_headline || ev.name || ''}
            date={ev.date}
            description={ev.description || ''}
            venue={ev.venue || ''}
            tagline={ev.tagline || ''}
            slogan={ev.slogan || ''}
            footerQuote={ev.footer_quote || ''}
            reportNo={ev.report_no || ''}
            brandName={isBsct ? 'Being Sevak' : (dailyTheme.fullName || dailyNgoName)}
            brandSub={isBsct ? 'Charitable Trust' : ''}
            teamMembers={posterTeam}
            photos={posterPhotos}
            logoUrl={dailyLogo || ''}
            sevakBanoImage="/logo/sevak-logo.png"
            brandImage={isBsct ? '/logo/bsct-logo.png' : ''}
            template={isAflf ? 'aflf' : 'bsct'}
          />
        </div>
      )}

      {mode === 'daily' && (
        <div className="card no-print" style={{ marginBottom: 16 }}>
          <div className="card-head" style={{ flexWrap: 'wrap', gap: 8 }}>
            <h3>Planner events</h3>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginLeft: 'auto', flexWrap: 'wrap' }}>
              <select value={plannerCardsNgo} onChange={e => setPlannerCardsNgo(e.target.value)} style={{ ...selectStyle, width: 150 }}>
                {ngos.map(n => <option key={n.id ?? n.ngo_id} value={n.id ?? n.ngo_id}>{n.name || n.ngo_name || n.code || `NGO ${n.id ?? n.ngo_id}`}</option>)}
              </select>
              <select value={plannerCardsMonth} onChange={e => setPlannerCardsMonth(e.target.value)} style={{ ...selectStyle, width: 120 }}>
                {Array.from({ length: 12 }, (_, i) => { const m = String(i + 1).padStart(2, '0'); return <option key={m} value={m}>{new Date(2000, i, 1).toLocaleString('en-IN', { month: 'long' })}</option> })}
              </select>
              <select value={plannerCardsYear} onChange={e => setPlannerCardsYear(e.target.value)} style={{ ...selectStyle, width: 90 }}>
                {Array.from({ length: 5 }, (_, i) => { const y = String(now.getFullYear() - 2 + i); return <option key={y} value={y}>{y}</option> })}
              </select>
              <button className="btn btn-sm" onClick={downloadAllPlannerPdf} disabled={pdfBusy === 'all'} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, background: '#374151', color: '#fff', borderColor: '#374151' }}>
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" /></svg>
                {pdfBusy === 'all' ? 'Building…' : 'All PDF'}
              </button>
            </div>
          </div>
          <div className="card-pad" style={{ paddingTop: 8 }}>
            {plannerCardsWarning && (
              <div style={{ marginBottom: 12, padding: '10px 12px', borderRadius: 10, background: '#fef3c7', color: '#92400e', fontSize: 12.5, lineHeight: 1.5 }}>
                {plannerCardsWarning}
              </div>
            )}
            {plannerCardsLoading ? (
              <div style={{ textAlign: 'center', padding: 24, color: 'var(--ink-soft)' }}>Loading planner events…</div>
            ) : plannerCards.length === 0 ? (
              <div style={{ textAlign: 'center', padding: 24, color: 'var(--ink-soft)' }}>No festivals for this month.</div>
            ) : plannerCardGroups.length === 0 ? (
              <div style={{ textAlign: 'center', padding: 24, color: 'var(--ink-soft)' }}>No events match this filter.</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
                {plannerCardGroups.map(group => (
                  <div key={group.date}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
                      <div style={{ fontSize: 13, fontWeight: 800, color: '#1a1a2e' }}>{fmtDate(group.date)}</div>
                      <div style={{ fontSize: 11.5, fontWeight: 600, color: '#6b7280' }}>{new Date(group.date + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'long' })}</div>
                      <div style={{ flex: 1, height: 1, background: '#e5e7eb' }} />
                      <div style={{ fontSize: 11.5, color: '#6b7280' }}>{group.cards.length} {group.cards.length === 1 ? 'event' : 'events'}</div>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 12 }}>
                      {group.cards.map((s, i) => {
                        // Resolution is shared with the Show filter (plannerEventIndex),
                        // so a card and the filter can never disagree about its event.
                        const linked = plannerEventIndex.get(s.id)
                        const evId = linked?.id ?? null
                        const linkedEv = linked?.event ?? null
                        const isDone = Boolean(evId)
                        return (
                          <div key={s.id || i} style={{ border: '1px solid #e5e7eb', borderRadius: 10, padding: 12, background: '#fff' }}>
                            <div style={{ fontSize: 13, fontWeight: 700, color: '#1a1a2e' }}>{s.festival || s.title || 'Event'}</div>
                            <div style={{ fontSize: 12, fontWeight: 600, color: '#374151', marginTop: 2 }}>{(s.observance_date || s.date) ? fmtDate(s.observance_date || s.date) : ''}</div>
                            {s.ngo_name && <div style={{ fontSize: 11.5, color: '#6b7280' }}>{s.ngo_name}</div>}
                            <div style={{ display: 'flex', gap: 6, marginTop: 10, flexWrap: 'wrap' }}>
                              {isDone ? (
                                <>
                                  <button className="btn btn-sm" onClick={() => downloadPlannerPoster(evId)} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, background: '#6b7280', color: '#fff', borderColor: '#6b7280' }}>
                                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" /></svg>
                                    Download
                                  </button>
                                  <button className="btn btn-sm btn-outline" onClick={() => showPlannerPoster(evId)} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" /><circle cx="12" cy="12" r="3" /></svg>
                                    Show
                                  </button>
                                  <button className="btn btn-sm" disabled={deletingPlannerEventId === evId} onClick={() => deleteDailyPlannerEvent(s, evId)} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, background: '#dc2626', color: '#fff', borderColor: '#dc2626' }} title="Delete this event">
                                    {deletingPlannerEventId === evId ? 'Deleting…' : 'Delete'}
                                  </button>
                                  <button className="btn btn-sm" onClick={async () => {
                                    const rawImages = Array.isArray(linkedEv?.images) ? linkedEv.images : []
                                    const images = []
                                    for (let i = 0; i < rawImages.length; i++) {
                                      const u = String(rawImages[i] || '')
                                      if (!u) continue
                                      let dataUrl = ''
                                      if (u.startsWith('data:')) dataUrl = u
                                      else { try { dataUrl = await fetchEventImageDataUrl(evId, i, true) } catch { /* preview falls back to the URL */ } }
                                      images.push({ name: `photo-${i + 1}`, url: u, dataUrl })
                                    }
                                    setEditingEventId(evId)
                                    setCreateEntry({
                                      key: null,
                                      date: linkedEv?.date || s.observance_date || s.date || '',
                                      ngoId: linkedEv?.ngo_id ? String(linkedEv.ngo_id) : (s.ngo_id ? String(s.ngo_id) : (reportNgoId || (ngos[0]?.id ? String(ngos[0].id) : ''))),
                                      name: linkedEv?.name || s.festival || s.title || '',
                                      location: linkedEv?.venue || null,
                                      description: linkedEv?.description || null,
                                      slogan: linkedEv?.slogan || null,
                                      tagline: linkedEv?.tagline || null,
                                      images,
                                      activityId: linkedEv?.activity_id || s.activity_id || null,
                                      suggestion: s,
                                      editing: true,
                                      eventId: evId,
                                    })
                                    setCreateOpen(true)
                                  }} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" /><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" /></svg>
                                    Edit
                                  </button>
                                </>
                              ) : (
                                <button className="btn btn-sm btn-primary" onClick={() => {
                                  setEditingEventId(null)
                                  setCreateEntry({
                                    key: null,
                                    date: s.observance_date || s.date || '',
                                    ngoId: s.ngo_id ? String(s.ngo_id) : (reportNgoId || (ngos[0]?.id ? String(ngos[0].id) : '')),
                                    name: s.festival || s.title || '',
                                    location: null,
                                    description: null,
                                    slogan: null,
                                    tagline: null,
                                    images: [],
                                    activityId: s.activity_id || null,
                                    suggestion: s,
                                    editing: false,
                                    eventId: null,
                                  })
                                  setCreateOpen(true)
                                }}>
                                  Create Event
                                </button>
                              )}
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}


      {/* ── MONTHLY controls ── */}
      {mode === 'monthly' && (
        <div className="card no-print" style={{ marginBottom: 16 }}>
          <div className="card-pad" style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'flex-end' }}>
            <div>
              <label style={labelStyle}>Month</label>
              <select value={monthlyMonth} onChange={e => setMonthlyMonth(e.target.value)} style={selectStyle}>
                {Array.from({ length: 12 }, (_, i) => { const m = String(i + 1).padStart(2, '0'); return <option key={m} value={m}>{new Date(2000, i, 1).toLocaleString('en-IN', { month: 'long' })}</option> })}
              </select>
            </div>
            <div>
              <label style={labelStyle}>Year</label>
              <select value={monthlyYear} onChange={e => setMonthlyYear(e.target.value)} style={selectStyle}>
                {Array.from({ length: 5 }, (_, i) => { const y = String(now.getFullYear() - 2 + i); return <option key={y} value={y}>{y}</option> })}
              </select>
            </div>
            <div>
              <label style={labelStyle}>NGO</label>
              <select value={monthlyNgo} onChange={e => setMonthlyNgo(e.target.value)} style={selectStyle}>
                <option value="">All NGOs</option>
                {ngos.map(n => <option key={n.id ?? n.ngo_id} value={n.id ?? n.ngo_id}>{n.name || n.ngo_name || n.code || `NGO ${n.id ?? n.ngo_id}`}</option>)}
              </select>
            </div>
            <div>
              <label style={labelStyle}>Happy Family count (BSCT)</label>
              <input value={happyFamily} onChange={e => setHappyFamily(e.target.value)} placeholder="e.g. 4290" inputMode="numeric" maxLength={12} style={{ ...selectStyle, width: 150 }} />
            </div>
            <button className="eh-ra-generate" onClick={generateMonthly} disabled={monthlyLoading}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 3v18h18" /><rect x="7" y="11" width="3" height="7" rx="1" /><rect x="12" y="7" width="3" height="11" rx="1" /><rect x="17" y="4" width="3" height="14" rx="1" /></svg>
              {monthlyLoading ? 'Loading…' : 'Generate Monthly Report'}
            </button>
            {monthlyData && <>
              <button className="btn btn-sm" style={{ background: '#16a34a', color: '#fff', border: 'none' }} onClick={exportMonthlyPDF}>Download PDF</button>
              {/* <button className="btn btn-sm" style={{ background: '#16a34a', color: '#fff', border: 'none' }} onClick={exportMonthlyExcel}>Download Excel</button> */}
            </>}
          </div>
        </div>
      )}

      {/* ═══ MONTHLY REPORT (per NGO) ═══ */}
      {mode === 'monthly' && (
        <div className="card" style={{ background: '#fff', marginBottom: 20 }}>
          <div className="card-head" style={{ flexWrap: 'wrap', gap: 8 }}>
            <h3>Monthly Report <span style={{ fontSize: 12, color: '#6b7280', fontWeight: 500 }}>· by NGO</span></h3>
          </div>
          <div className="card-pad" style={{ paddingTop: 8 }}>
            {monthlyLoading && <div style={{ textAlign: 'center', padding: 24, color: 'var(--ink-soft)' }}>Loading monthly report…</div>}
            {!monthlyLoading && !monthlyData && (
              <div style={{ color: 'var(--ink-soft)', fontSize: 13, padding: 12 }}>
                Select a month{monthlyNgo ? ' and NGO' : ''} and click <b>Generate Monthly Report</b> to see per-NGO activity.
              </div>
            )}
            {!monthlyLoading && monthlyData && (
              <div>
                <div className="eh-ra-stats">
                  <div className="eh-ra-stat">
                    <div className="eh-ra-stat-ic" style={{ background: `${accent}1a`, color: accent }}>
                      <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" /><line x1="16" y1="2" x2="16" y2="6" /><line x1="8" y1="2" x2="8" y2="6" /><line x1="3" y1="10" x2="21" y2="10" /></svg>
                    </div>
                    <div>
                      <div className="eh-ra-stat-val">{monthlyMonthLabel} {monthlyYearLabel}</div>
                      <div className="eh-ra-stat-lbl">Report period</div>
                    </div>
                  </div>
                  <div className="eh-ra-stat">
                    <div className="eh-ra-stat-ic" style={{ background: '#e6f6ec', color: '#12a150' }}>
                      <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6L9 17l-5-5" /></svg>
                    </div>
                    <div>
                      <div className="eh-ra-stat-val">{monthlyData.summary.totalEvents}</div>
                      <div className="eh-ra-stat-lbl">Completed programme{monthlyData.summary.totalEvents === 1 ? '' : 's'}</div>
                    </div>
                  </div>
                  <div className="eh-ra-stat">
                    <div className="eh-ra-stat-ic" style={{ background: '#eef2ff', color: '#4f46e5' }}>
                      <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 21h18" /><path d="M5 21V7l7-4 7 4v14" /><path d="M9 21v-6h6v6" /></svg>
                    </div>
                    <div>
                      <div className="eh-ra-stat-val">{monthlyData.ngos.length}</div>
                      <div className="eh-ra-stat-lbl">NGO{monthlyData.ngos.length === 1 ? '' : 's'} covered</div>
                    </div>
                  </div>
                  
                  <div className="eh-ra-stat">
                    <div className="eh-ra-stat-ic" style={{ background: '#fdeaee', color: '#d92d4a' }}>
                      <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 3h12M6 8h12M6 13l6 8 6-8M6 13h12" /></svg>
                    </div>
                    <div>
                      <div className="eh-ra-stat-val">{money(monthlyData.summary.totalBudget)}</div>
                      <div className="eh-ra-stat-lbl">Budget</div>
                    </div>
                  </div>
                </div>

                {monthlyData.summary.totalEvents === 0 && (
                  <div style={{ color: '#9ca3af', fontSize: 13, padding: 12, marginBottom: 12 }}>
                    No completed programmes for this month.
                    {Number(monthlyData.summary.selectedSuggestions || 0) < Number(monthlyData.summary.suggestions || 0) && (
                      <div style={{ marginTop: 6 }}>
                        {Number(monthlyData.summary.suggestions || 0) - Number(monthlyData.summary.selectedSuggestions || 0)} programme
                        {Number(monthlyData.summary.suggestions || 0) - Number(monthlyData.summary.selectedSuggestions || 0) === 1 ? ' was' : 's were'}
                        {' '}generated for this month but not selected yet — select them in <b>Suggest Programmes</b>, and once they are completed they will be listed here.
                      </div>
                    )}
                  </div>
                )}

                <div ref={monthlyReportElRef} style={{ display: 'flex', flexDirection: 'column', gap: 18, padding: 4 }}>
                  {orderedNgos.map(n => {
                    const nameCode = codeForName(n.ngo_name)
                    const rawCode = String(n.code || '').toLowerCase()
                    const code = nameCode || (['aflf', 'bsct', 'mann'].includes(rawCode) ? rawCode : '')
                    const theme = ngoTheme({ ...n, code: code || rawCode || nameCode })
                    const cardRef = el => { ngoCardRefs.current[String(n.ngo_id)] = el }
                    const ngoKey = String(n.ngo_id ?? '')
                    return <FestivalProgrammeCard key={String(n.ngo_id)} cardRef={cardRef} n={n} theme={theme} code={code} monthLabel={monthlyMonthLabel} yearLabel={monthlyYearLabel} happyCount={happyFamily} onReorder={(keys) => handleCardReorder(ngoKey, keys)} />
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {createOpen && createEntry && (
        <Suspense fallback={<div />}>
          <CreateEventFromProgrammeModal
            entry={createEntry}
            ngos={ngos}
            activities={createActivities}
            onClose={() => { setCreateOpen(false); setCreateEntry(null); setEditingEventId(null) }}
            onSaved={({ event }) => {
              // Persist a durable row → event link so the Monthly Planner shows
              // the Download button for this programme after a reload / on another
              // device. The ActivityPlanner owns these links; creating the event
              // here (from the Monthly Report) must register one too.
              const entry = createEntry
              const obsDate = String(entry?.date || '').slice(0, 10)
              const festival = String(entry?.suggestion?.festival || entry?.name || '').trim()
              const ngoId = event?.ngo_id || entry?.ngoId || entry?.suggestion?.ngo_id
              if (event?.id && obsDate && festival) {
                setPlannerEventLink({
                  observance_date: obsDate,
                  festival,
                  ngo_id: ngoId || null,
                  event_id: event.id,
                }).catch(() => { })
              }
              loadEvents()
              setPlannerCardsReload((n) => n + 1)
              setCreateOpen(false)
              setCreateEntry(null)
              setEditingEventId(null)
            }}
          />
        </Suspense>
      )}

      {showPosterImage && (
        <div className="modal-overlay" style={{ zIndex: 9999 }} onClick={() => setShowPosterImage(null)}>
          <div className="modal" style={{ maxWidth: 820, width: '95%', maxHeight: '90vh', overflow: 'auto' }} onClick={e => e.stopPropagation()}>
            <div className="modal-header"><h3>Report Preview</h3></div>
            <div className="modal-body" style={{ padding: 12, textAlign: 'center' }}>
              <img src={showPosterImage} alt="report" style={{ maxWidth: '100%', height: 'auto', borderRadius: 8 }} />
            </div>
            <div className="modal-footer" style={{ padding: 12, display: 'flex', justifyContent: 'flex-end' }}>
              <button className="btn btn-sm" onClick={() => setShowPosterImage(null)}>Close</button>
            </div>
          </div>
        </div>
      )}

      <style>{`
        @page { margin: 10mm; }
        @media screen {
          .eh-print-brand { border-bottom: 3px solid #1d4ed8; padding-bottom: 10px; margin-bottom: 16px; }
          .eh-print-footer { margin-top: 20px; border-top: 1px solid #d1d5db; padding-top: 8px; text-align: right; color: #6b7280; font-size: 10px; }
          /* The Monthly Report's programme cards can be dragged into a new
             order. The handle sits on the photo, so it never shifts the card,
             and it is hidden from the PDF (data-html2canvas-ignore) and from
             the browser's own print (no-print). */
          .eh-drag-handle {
            position: absolute; top: 8px; left: 8px; z-index: 2;
            cursor: grab; user-select: none; -webkit-user-select: none;
            background: rgba(15, 23, 42, 0.55); color: #fff;
            border-radius: 6px; padding: 2px 6px; font-size: 12px; line-height: 1.1;
          }
          .eh-drag-handle:active { cursor: grabbing; }
          .eh-report-card.dragging { opacity: 0.45; }
          .eh-report-card.drag-over { outline: 2px dashed #2563eb; outline-offset: -3px; }
        }
        @media print {
          html, body { background:#fff !important; }

          /* Chrome is removed with display, not visibility. The old rule used
             'body * { visibility:hidden }', which still lays every box out, so
             the shell's own height produced pages of blank output around the
             report and the report landed on top of them. */
          .panel-event-head .sidebar,
          .panel-event-head .sidebar-overlay,
          .panel-event-head .topbar,
          .panel-event-head .user-menu,
          .panel-event-head .card-head,
          .no-print { display:none !important; }

          /* The shell is a fixed-height flex column whose content-body is a
             nested scroller; both clip printed output, so the chain is
             un-bounded here and the report flows as one document. */
          .panel-event-head .app,
          .panel-event-head .main,
          .panel-event-head .content-body {
            display:block !important; height:auto !important; max-height:none !important;
            min-height:0 !important; overflow:visible !important; flex:none !important;
          }
          .panel-event-head .content-body { padding:0 !important; }
          .panel-event-head .card { border:none !important; box-shadow:none !important; }
          .eh-print-root { position:static !important; width:auto !important; }

          /* The status pills and the banner header are colour blocks on a white
             page. Browsers drop backgrounds by default, so they printed
             white-on-white; this forces them to keep their fill. */
          * { -webkit-print-color-adjust:exact !important; print-color-adjust:exact !important; }

          .eh-print-root thead { display:table-header-group; }
          .eh-print-root tr { page-break-inside:avoid; break-inside:avoid; }
          /* The screen-side scroll wrapper (width:100% + overflow-x:auto + the
             table's inline min-width) would clip wide tables on paper, so it is
             disabled for print; the table then flows across the page normally. */
          .eh-print-root .eh-table-scroll { overflow: visible !important; }
          .eh-print-root .eh-table-scroll table { min-width: 0 !important; }
          .eh-report-body, .eh-print-brand, .eh-print-footer {
            page-break-inside:avoid; break-inside:avoid;
          }
          /* Each NGO report card starts on its own page. The NGO card may flow
             across pages (it can be taller than one), but an individual event
             card is never split and the header/footer are never orphaned. */
          .eh-ngo-card { page-break-inside: auto; break-inside: auto; }
          .eh-ngo-card + .eh-ngo-card { page-break-before: always; break-before: page; }
          .eh-activity-card { page-break-inside: avoid; break-inside: avoid; }
          .eh-ngo-card > *:first-child { page-break-after: avoid; break-after: avoid; }
          .eh-ngo-card > *:last-child { page-break-before: avoid; break-before: avoid; }
        }
      `}</style>
    </div>
  )
}
