import { useState, useEffect, useMemo, useRef, useCallback } from 'react'
import Linkify from 'linkify-react'
import { api, getUser } from '../../../api/auth'
import { toast } from '../../../components/Toast'
import { fetchSocialAccess } from '../../../api/socialAccess'
import EmailBuilder from '../../accounts/components/email-builder/EmailBuilder'
import '../../accounts/pages/bulkEmail.css'
import CampaignsDeliveryPanel from './CampaignsDeliveryPanel'
import { parseRecipientLines, parseRecipientSheetFile } from '../../accounts/utils/recipientList'
import { MAILBOX_CATEGORIES, EMPTY_MAILBOX_CATEGORY_COUNTS, mailboxCategoryLabel } from '../../accounts/utils/mailboxCategories'
import MailboxLabelsModal from '../../accounts/components/MailboxLabelsModal'
import MailboxSubscriptionsModal from '../../accounts/components/MailboxSubscriptionsModal'
import SocialBulkWhatsApp from './SocialBulkWhatsApp'
import SocialWhatsAppBulk from './SocialWhatsAppBulk'
import './socialBulk.css'

const apiGet = (p) => api(p, { _prefix: 'ucs' })
const apiPost = (p, b, timeout) => api(p, { method: 'POST', body: JSON.stringify(b ?? {}), _prefix: 'ucs', timeout })
const apiPut = (p, b, timeout) => api(p, { method: 'PUT', body: JSON.stringify(b ?? {}), _prefix: 'ucs', timeout })
const apiForm = (p, method, form) => api(p, { method, body: form, _prefix: 'ucs', timeout: 300000 })
const apiDelete = (p) => api(p, { method: 'DELETE', _prefix: 'ucs' })
const apiGetBlob = async (p) => {
  const res = await api(p, { _prefix: 'ucs', raw: true })
  return res.blob()
}

const EMAIL_MAIN_TABS = [
  { id: 'email', label: 'Bulk Email', icon: 'mail' },
  { id: 'templates', label: 'Templates', icon: 'template' },
  { id: 'mailbox', label: 'Mailbox', icon: 'inbox' },
]
const WA_MAIN_TABS = [
  { id: 'whatsapp-bulk', label: 'Bulk WhatsApp', icon: 'forum' },
  { id: 'whatsapp-templates', label: 'Templates', icon: 'template' },
  { id: 'whatsapp', label: 'Chat', icon: 'chat' },
]
const SOURCES = [
  { value: 'extractor', label: 'Saved Leads' },
  { value: 'donors', label: 'Donors' },
  { value: 'beneficiaries', label: 'Beneficiaries' },
  { value: 'all', label: 'Donors + Beneficiaries' },
  { value: 'manual', label: 'Manual emails' },
]
const SOURCE_LABEL = Object.fromEntries(SOURCES.map((s) => [s.value, s.label]))
const SENDER_PROVIDERS = [
  { id: 'gmail', label: 'Gmail / Google Workspace', host: 'smtp.gmail.com', port: 465, passwordLabel: 'App password', passwordPlaceholder: '16-character Google app password', hint: 'Google Account → Security → 2-Step Verification → App passwords.' },
  { id: 'hostinger', label: 'Hostinger email', host: 'smtp.hostinger.com', port: 465, passwordLabel: 'Mailbox password', passwordPlaceholder: 'Mailbox password (not an app password)', hint: 'Use the password set for this mailbox in hPanel → Emails. Port 465 (SSL), or 587 for STARTTLS.' },
  { id: 'custom', label: 'Other SMTP server', host: '', port: 587, passwordLabel: 'Password', passwordPlaceholder: 'SMTP password', hint: 'Copy the SMTP server, port and password from your email provider.' },
]
const senderProviderPreset = (id) => SENDER_PROVIDERS.find((p) => p.id === id) || SENDER_PROVIDERS[0]
const senderProviderFromHost = (host) => {
  const value = String(host || '').toLowerCase()
  if (value.includes('gmail') || value.includes('googlemail')) return 'gmail'
  if (value.includes('hostinger')) return 'hostinger'
  return 'custom'
}
const defaultSenderForm = () => ({
  company_id: '', display_name: '', email: '', app_password: '', provider: 'gmail', smtp_host: 'smtp.gmail.com', smtp_port: 465,
})
const fmtDateTime = (value) => {
  if (!value) return '—'
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}
const fmtFileSize = (bytes) => {
  const n = Number(bytes) || 0
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`
  return `${(n / (1024 * 1024)).toFixed(1)} MB`
}
const fmtTemplateDate = (value) => {
  if (!value) return '—'
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleString('en-US', { month: '2-digit', day: '2-digit', year: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' })
}
const fmtMailWhen = (value) => {
  if (!value) return ''
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return ''
  const now = new Date()
  const sameYear = d.getFullYear() === now.getFullYear()
  return d.toLocaleString('en-US', sameYear
    ? { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }
    : { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })
}
const fmtMailFull = (value) => {
  if (!value) return '—'
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleString('en-US', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })
}
const AVATAR_COLORS = ['#1a73e8', '#e37400', '#188038', '#9334e6', '#d93025', '#007b83', '#b06000', '#5f6368']
const avatarColor = (seed) => {
  const text = String(seed || '').toLowerCase()
  let hash = 0
  for (let i = 0; i < text.length; i += 1) hash = (hash * 31 + text.charCodeAt(i)) >>> 0
  return AVATAR_COLORS[hash % AVATAR_COLORS.length]
}
const MAIL_LINK_OPTIONS = {
  target: '_blank',
  rel: 'noopener noreferrer',
  defaultProtocol: 'https',
  truncate: 64,
}
const decodeMailEntities = (value) => {
  const el = document.createElement('textarea')
  el.innerHTML = String(value || '')
  return el.value
}
const normalizeMailText = (value) => decodeMailEntities(value)
  .replace(/\r\n?/g, '\n')
  .replace(/\n{3,}/g, '\n\n')
  .trim()
const buildMailHtmlDoc = (html) => `<!doctype html><html><head><meta charset="utf-8">
<meta name="referrer" content="no-referrer">
<base target="_blank">
<meta http-equiv="Content-Security-Policy" content="script-src 'none'; object-src 'none'; form-action 'none';">
<style>
  html, body { margin: 0; padding: 0; background: #ffffff; }
  body { font-family: Arial, "Segoe UI", sans-serif; font-size: 14px; line-height: 1.6; color: #202124; overflow-wrap: anywhere; word-wrap: break-word; }
  img { max-width: 100% !important; height: auto !important; }
  table, pre, code { max-width: 100% !important; overflow-wrap: anywhere; white-space: pre-wrap; }
  a { color: #1a73e8; }
</style></head><body>${String(html || '')}</body></html>`

function MailBody({ html, text, snippet }) {
  const hasHtml = Boolean(String(html || '').trim())
  const plain = useMemo(() => normalizeMailText(text || snippet || ''), [text, snippet])
  const [mode, setMode] = useState(hasHtml ? 'formatted' : 'plain')
  const [frameHeight, setFrameHeight] = useState(280)

  const fitFrame = (event) => {
    try {
      const height = event?.target?.contentDocument?.body?.scrollHeight
      if (height) setFrameHeight(Math.max(160, height + 20))
    } catch { /* keep default height */ }
  }

  return (
    <>
      {hasHtml && plain && (
        <div className="gmail-body-bar">
          <div className="gmail-body-toggle">
            <button type="button" className={mode === 'formatted' ? 'is-active' : ''} onClick={() => setMode('formatted')}>Formatted</button>
            <button type="button" className={mode === 'plain' ? 'is-active' : ''} onClick={() => setMode('plain')}>Plain text</button>
          </div>
        </div>
      )}
      {hasHtml && mode === 'formatted' ? (
        <iframe
          className="gmail-body-frame"
          title="Message content"
          sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
          referrerPolicy="no-referrer"
          srcDoc={buildMailHtmlDoc(html)}
          style={{ height: `${frameHeight}px` }}
          onLoad={fitFrame}
        />
      ) : (
        <div className="gmail-message-body">
          {plain
            ? (plain.length <= 20000 ? <Linkify options={MAIL_LINK_OPTIONS}>{plain}</Linkify> : plain)
            : 'No message content.'}
        </div>
      )}
    </>
  )
}

function Icon({ name, size = 17 }) {
  const c = { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.9, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true }
  switch (name) {
    case 'mail': return <svg {...c}><rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-9 6-9-6"/></svg>
    case 'forum': return <svg {...c}><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
    case 'receipt': return <svg {...c}><path d="M6 2h12a1 1 0 0 1 1 1v19l-3-2-2 2-2-2-2 2-2-2-3 2V3a1 1 0 0 1 1-1z"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="9" y1="12" x2="15" y2="12"/></svg>
    case 'send': return <svg {...c}><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>
    case 'history': return <svg {...c}><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><polyline points="3 3 3 8 8 8"/><polyline points="12 7 12 12 15 14"/></svg>
    case 'template': return <svg {...c}><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 21V9"/></svg>
    case 'edit': return <svg {...c}><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>
    case 'inbox': return <svg {...c}><polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.5 5h13L22 12v6a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-6z"/></svg>
    case 'refresh': return <svg {...c}><polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.5 9a9 9 0 0 1 14.9-3.4L23 10"/><path d="M20.5 15a9 9 0 0 1-14.9 3.4L1 14"/></svg>
    case 'download': return <svg {...c}><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
    case 'save': return <svg {...c}><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg>
    case 'folder': return <svg {...c}><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>
    case 'chat': return <svg {...c}><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
    case 'search': return <svg {...c}><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
    case 'add': return <svg {...c}><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
    case 'back': return <svg {...c}><polyline points="15 18 9 12 15 6"/></svg>
    case 'star': return <svg {...c}><polygon points="12 3 14.9 8.9 21.4 9.8 16.7 14.4 17.8 20.9 12 17.8 6.2 20.9 7.3 14.4 2.6 9.8 9.1 8.9 12 3"/></svg>
    case 'reply': return <svg {...c}><polyline points="9 17 4 12 9 7"/><path d="M20 18v-2a4 4 0 0 0-4-4H4"/></svg>
    case 'envelope': return <svg {...c}><rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-9 6-9-6"/></svg>
    case 'close': return <svg {...c}><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
    case 'trash': return <svg {...c}><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
    default: return null
  }
}

function initialsOf(value) {
  const text = String(value || '').trim()
  if (!text) return '?'
  const parts = text.split(/\s+/).filter(Boolean)
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase()
  return text.slice(0, 2).toUpperCase()
}

const SENDER_RECIPIENT_LIMIT = 180

/* ------------------------------ Bulk Message ------------------------------ */
function BulkEmailComposer({ prefill }) {
  const [source, setSource] = useState('extractor')
  const [sentFilter, setSentFilter] = useState('all')
  const [recipientsVersion, setRecipientsVersion] = useState(0)
  const [insights, setInsights] = useState({ accepted: 0, sent: 0, delivered: 0, read: 0, failed: 0, total: 0 })
  const [insightsVersion, setInsightsVersion] = useState(0)
  const [search, setSearch] = useState('')
  const [manualMode, setManualMode] = useState('write')
  const [manualText, setManualText] = useState('')
  const [manualSheetRecipients, setManualSheetRecipients] = useState([])
  const [manualFileName, setManualFileName] = useState('')
  const [manualSheetBusy, setManualSheetBusy] = useState(false)
  const [recipients, setRecipients] = useState([])
  const [selected, setSelected] = useState(new Set())
  const [loading, setLoading] = useState(false)
  const [senders, setSenders] = useState([])
  const [companies, setCompanies] = useState([])
  const [ngos, setNgos] = useState([])
  const [selectedCompanyId, setSelectedCompanyId] = useState('')
  const [senderIds, setSenderIds] = useState([])
  const [templates, setTemplates] = useState([])
  const [folders, setFolders] = useState([])
  const [folderId, setFolderId] = useState('')
  const [subcategories, setSubcategories] = useState([])
  const [subcategory, setSubcategory] = useState('')
  const [emailValidationStats, setEmailValidationStats] = useState(null)
  const [selectedTemplateId, setSelectedTemplateId] = useState('')
  const [templateLoading, setTemplateLoading] = useState(false)
  const [emailPreviewOpen, setEmailPreviewOpen] = useState(false)
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')
  const [htmlBody, setHtmlBody] = useState('')
  const [attachments, setAttachments] = useState([])
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [showSenderForm, setShowSenderForm] = useState(false)
  const [showSenderList, setShowSenderList] = useState(false)
  const [senderForm, setSenderForm] = useState(defaultSenderForm)
  const [editingSenderId, setEditingSenderId] = useState(null)
  const [senderSaving, setSenderSaving] = useState(false)
  const [senderError, setSenderError] = useState('')
  const [senderNotice, setSenderNotice] = useState('')
  const [senderTest, setSenderTest] = useState(null)
  const [showSenderPassword, setShowSenderPassword] = useState(false)
  const [canManageEmail, setCanManageEmail] = useState(false)
  const fileRef = useRef(null)
  const templateReqRef = useRef(0)
  const emailPreviewBodyRef = useRef(null)
  const emailPreviewFrameRef = useRef(null)
  const [emailPreviewFit, setEmailPreviewFit] = useState({ baseW: 760, baseH: 500, scale: 1, width: 760, height: 500 })
  const [emailPreviewZoom, setEmailPreviewZoom] = useState(1)

  useEffect(() => {
    let alive = true
    fetchSocialAccess()
      .then((res) => { if (alive) setCanManageEmail(Boolean(res?.can_manage)) })
      .catch(() => { if (alive) setCanManageEmail(false) })
    return () => { alive = false }
  }, [])

  const loadSenders = useCallback(async (preferId = null) => {
    try {
      const data = await apiGet('/accounts/bulk-email/senders')
      const rawList = Array.isArray(data?.senders) ? data.senders : Array.isArray(data) ? data : []
      // Disabled senders are managed from Social > Account Access; hide them
      // here so campaigns can never pick a switched-off mailbox.
      const list = rawList.filter((sender) => sender && sender.is_active !== false)
      setSenders(list)
      const validIds = list.map((sender) => String(sender.id))
      setSenderIds((prev) => {
        const kept = (Array.isArray(prev) ? prev : []).map(String).filter((id) => validIds.includes(id))
        if (preferId && validIds.includes(String(preferId)) && !kept.includes(String(preferId))) {
          kept.push(String(preferId))
        }
        return kept.length ? kept : validIds
      })
    } catch (e) {
      setSenderError(e?.message || 'Could not load sender emails.')
    }
  }, [])

  useEffect(() => {
    loadSenders()
    apiGet('/social-settings/companies').then((data) => {
      setCompanies(Array.isArray(data?.companies) ? data.companies : [])
    }).catch(() => {})
    apiGet('/social-settings/ngos').then((data) => {
      setNgos(Array.isArray(data?.ngos) ? data.ngos : [])
    }).catch(() => {})
    apiGet('/accounts/bulk-email/templates').then((data) => {
      setTemplates(Array.isArray(data?.templates) ? data.templates : [])
    }).catch(() => {})
    apiGet('/social/maps-scraper/emails/validate/status').then((data) => {
      setEmailValidationStats(data?.counts || null)
    }).catch(() => {})
    apiGet('/maps-folders').then((data) => {
      const list = Array.isArray(data?.folders) ? data.folders : []
      setFolders([...list].sort((a, b) => (Number(b.leadCount) || 0) - (Number(a.leadCount) || 0)))
    }).catch(() => {})
  }, [])

  useEffect(() => {
    if (source !== 'extractor') {
      setSubcategories([])
      setSubcategory('')
      return undefined
    }
    let cancelled = false
    const qs = folderId ? `?folderId=${encodeURIComponent(folderId)}` : ''
    apiGet(`/maps-folders/subcategories${qs}`)
      .then((data) => {
        if (!cancelled) setSubcategories(Array.isArray(data?.subcategories) ? data.subcategories : [])
      })
      .catch(() => { if (!cancelled) setSubcategories([]) })
    return () => { cancelled = true }
  }, [source, folderId])

  useEffect(() => {
    if (!prefill?.nonce) return
    setSubject(prefill.subject || '')
    setBody(prefill.body || '')
    setHtmlBody(prefill.html || '')
    setSelectedTemplateId(prefill.id ? String(prefill.id) : '')
    setTemplateLoading(false)
  }, [prefill?.nonce]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!emailPreviewOpen) return undefined
    const onKey = (e) => { if (e.key === 'Escape') setEmailPreviewOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [emailPreviewOpen])

  // Fit the full HTML email inside the modal without any scrollbars: measure
  // its natural content size, then scale the iframe down uniformly.
  const fitEmailPreviewFrame = () => {
    const frame = emailPreviewFrameRef.current
    const body = emailPreviewBodyRef.current
    if (!frame || !body) return
    let doc
    try { doc = frame.contentDocument } catch { return }
    if (!doc) return
    const docEl = doc.documentElement
    const docBody = doc.body
    const baseW = Math.max(720, docEl?.scrollWidth || 0, docBody?.scrollWidth || 0)
    const baseH = Math.max(260, docEl?.scrollHeight || 0, docBody?.scrollHeight || 0)
    const availW = Math.max(160, body.clientWidth - 24)
    const availH = Math.max(160, body.clientHeight - 20)
    const scale = Math.min(1, availW / baseW, availH / baseH)
    setEmailPreviewFit({
      baseW,
      baseH,
      scale,
      width: Math.max(1, Math.round(baseW * scale)),
      height: Math.max(1, Math.round(baseH * scale)),
    })
  }

  useEffect(() => {
    if (!emailPreviewOpen) return
    setEmailPreviewZoom(1)
  }, [emailPreviewOpen, selectedTemplateId])

  useEffect(() => {
    if (!emailPreviewOpen || !htmlBody) return undefined
    setEmailPreviewFit({ baseW: 760, baseH: 500, scale: 1, width: 760, height: 500 })
    const raf = window.requestAnimationFrame(fitEmailPreviewFrame)
    const timer = window.setTimeout(fitEmailPreviewFrame, 180)
    window.addEventListener('resize', fitEmailPreviewFrame)
    return () => {
      window.cancelAnimationFrame(raf)
      window.clearTimeout(timer)
      window.removeEventListener('resize', fitEmailPreviewFrame)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [emailPreviewOpen, htmlBody, templateLoading])

  const primarySenderId = senderIds.length === 1 ? senderIds[0] : ''

  useEffect(() => {
    let cancelled = false
    async function loadInsights() {
      try {
        const params = new URLSearchParams()
        if (primarySenderId) params.set('senderId', primarySenderId)
        const data = await apiGet(`/accounts/bulk-email/insights?${params.toString()}`)
        if (cancelled) return
        setInsights({
          accepted: Number(data?.accepted || 0),
          sent: Number(data?.sent || 0),
          delivered: Number(data?.delivered || 0),
          read: Number(data?.read || 0),
          failed: Number(data?.failed || 0),
          total: Number(data?.total || 0),
        })
      } catch { /* keep previous stats */ }
    }
    loadInsights()
    const timer = window.setInterval(loadInsights, 15000)
    return () => { cancelled = true; window.clearInterval(timer) }
  }, [primarySenderId, recipientsVersion, insightsVersion])

  const manualRecipients = useMemo(
    () => (manualMode === 'upload' ? manualSheetRecipients : parseRecipientLines(manualText)),
    [manualMode, manualSheetRecipients, manualText],
  )

  const handleManualSheetUpload = async (file) => {
    if (!file) return
    setManualSheetBusy(true)
    setError('')
    try {
      const list = await parseRecipientSheetFile(file)
      setManualSheetRecipients(list)
      setManualFileName(file.name || 'Uploaded sheet')
      setManualMode('upload')
    } catch (e) {
      setError(e?.message || 'Could not read the uploaded sheet.')
    } finally {
      setManualSheetBusy(false)
    }
  }

  useEffect(() => {
    if (source === 'manual') {
      setRecipients(manualRecipients)
      setSelected(new Set(manualRecipients.map((r) => r.email)))
      setLoading(false)
      return undefined
    }
    let cancelled = false
    setLoading(true)
    const timer = setTimeout(async () => {
      try {
        const params = new URLSearchParams({ source, limit: '500' })
        if (search.trim()) params.set('search', search.trim())
        if (source === 'extractor' && folderId) params.set('folderId', folderId)
        if (source === 'extractor' && subcategory) params.set('subcategory', subcategory)
        const data = await apiGet(`/accounts/bulk-email/recipients?${params.toString()}`)
        if (cancelled) return
        const list = Array.isArray(data?.recipients) ? data.recipients : []
        setRecipients(list)
        setSelected(new Set(list.map((r) => r.email)))
      } catch (e) {
        if (cancelled) return
        setRecipients([])
        setSelected(new Set())
        setError(e?.message || 'Could not load recipients.')
      } finally {
        if (!cancelled) setLoading(false)
      }
    }, 300)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [source, search, manualRecipients, folderId, subcategory, recipientsVersion])

  const sentCount = useMemo(() => recipients.filter((r) => r.sent).length, [recipients])
  const unsentCount = recipients.length - sentCount
  const visibleRecipients = useMemo(() => {
    if (sentFilter === 'sent') return recipients.filter((r) => r.sent)
    if (sentFilter === 'unsent') return recipients.filter((r) => !r.sent)
    return recipients
  }, [recipients, sentFilter])

  useEffect(() => {
    if (sentFilter === 'all') return
    if (sentFilter === 'sent' && sentCount === 0) setSentFilter('all')
    if (sentFilter === 'unsent' && unsentCount === 0 && sentCount > 0) setSentFilter('all')
  }, [sentFilter, sentCount, unsentCount])

  const applyTemplate = async (id) => {
    setSelectedTemplateId(id)
    const reqId = ++templateReqRef.current
    const summary = templates.find((t) => String(t.id) === String(id))
    if (!id || !summary) {
      setTemplateLoading(false)
      setHtmlBody('')
      return
    }
    setTemplateLoading(true)
    setError('')
    setSubject('')
    setBody('')
    setHtmlBody('')
    try {
      const template = summary.has_design || summary.has_html
        ? await apiGet(`/accounts/bulk-email/templates/${summary.id}`)
        : summary
      if (templateReqRef.current !== reqId) return
      setSubject(template.subject || '')
      setBody(template.body || '')
      setHtmlBody(template.has_design ? (template.html || '') : '')
      setAttachments([])
      if (template?.has_attachment || Number(template?.attachment_count) > 0) {
        try {
          const meta = await apiGet(`/accounts/bulk-email/templates/${template.id}/attachments`)
          const files = []
          for (const a of Array.isArray(meta?.attachments) ? meta.attachments : []) {
            const blob = await apiGetBlob(`/accounts/bulk-email/templates/${template.id}/attachments/${a.id}`)
            files.push(new File([blob], a.filename || 'attachment', { type: a.contentType || blob.type || 'application/octet-stream' }))
          }
          if (templateReqRef.current !== reqId) return
          setAttachments(files)
        } catch { /* template attachments load best-effort */ }
      }
    } catch (e) {
      if (templateReqRef.current === reqId) setError(e?.message || 'Could not load the template.')
    } finally {
      if (templateReqRef.current === reqId) setTemplateLoading(false)
    }
  }

  const resetSenderForm = () => {
    setSenderForm(defaultSenderForm())
    setEditingSenderId(null)
    setShowSenderPassword(false)
    setSenderError('')
    setShowSenderForm(false)
  }

  const closeSenderFormToList = () => {
    resetSenderForm()
    if (senders.length > 0) setShowSenderList(true)
  }

  const sendersForCompany = useMemo(
    () => (selectedCompanyId ? senders.filter((s) => String(s.company_id || '') === String(selectedCompanyId)) : senders),
    [senders, selectedCompanyId],
  )
  const selectedSenders = useMemo(
    () => sendersForCompany.filter((s) => senderIds.includes(String(s.id))),
    [sendersForCompany, senderIds],
  )
  const selectedRecipientCount = useMemo(
    () => recipients.filter((r) => selected.has(r.email)).length,
    [recipients, selected],
  )
  const senderAllocations = useMemo(() => {
    let remainingRecipients = selectedRecipientCount
    return selectedSenders.map((sender) => {
      const limit = Number(sender.daily_limit) || SENDER_RECIPIENT_LIMIT
      const used = Number(sender.used_today) || 0
      const remaining = Math.max(0, Number.isFinite(Number(sender.remaining_today)) ? Number(sender.remaining_today) : limit - used)
      const assigned = Math.min(remaining, remainingRecipients)
      remainingRecipients -= assigned
      return { sender, limit, used, remaining, assigned, projected: Math.min(limit, used + assigned) }
    })
  }, [selectedSenders, selectedRecipientCount])
  const senderAllocationById = useMemo(
    () => new Map(senderAllocations.map((allocation) => [String(allocation.sender.id), allocation])),
    [senderAllocations],
  )
  const senderCapacity = senderAllocations.reduce((sum, allocation) => sum + allocation.remaining, 0)
  const readyToSendCount = Math.min(selectedRecipientCount, senderCapacity)
  const unsentDueToLimit = Math.max(0, selectedRecipientCount - senderCapacity)

  const toggleSender = (id) => {
    const key = String(id)
    setSenderIds((prev) => (prev.includes(key) ? prev.filter((value) => value !== key) : [...prev, key]))
  }

  const entityOptions = useMemo(() => ([
    ...companies.map((c) => ({ id: c.id, name: c.name, email: c.email || '', kind: 'company' })),
    ...ngos.map((n) => ({ id: n.id, name: n.name, email: n.email || '', kind: 'ngo' })),
  ]), [companies, ngos])
  const companyName = (id) => entityOptions.find((c) => String(c.id) === String(id))?.name || ''

  const templatesForCompany = useMemo(
    () => (selectedCompanyId ? templates.filter((t) => String(t.company_id || '') === String(selectedCompanyId)) : templates),
    [templates, selectedCompanyId],
  )

  useEffect(() => {
    if (!selectedTemplateId) return
    if (!templatesForCompany.some((t) => String(t.id) === String(selectedTemplateId))) {
      setSelectedTemplateId('')
    }
  }, [templatesForCompany, selectedTemplateId])

  const startEditSender = (sender) => {
    setEditingSenderId(sender.id)
    setSenderForm({
      company_id: sender.company_id || '',
      display_name: sender.display_name || '',
      email: sender.email || '',
      app_password: sender.app_password || '',
      provider: senderProviderFromHost(sender.smtp_host),
      smtp_host: sender.smtp_host || 'smtp.gmail.com',
      smtp_port: sender.smtp_port || 465,
    })
    setShowSenderPassword(true)
    setSenderError('')
    setSenderNotice('')
    setShowSenderForm(true)
    setShowSenderList(false)
  }

  const saveSender = async () => {
    const email = senderForm.email.trim()
    const password = senderForm.app_password
    const host = senderForm.smtp_host.trim().toLowerCase()
    const port = Number(senderForm.smtp_port)
    const preset = senderProviderPreset(senderForm.provider)
    const isEdit = Boolean(editingSenderId)
    setSenderNotice(''); setSenderError('')
    if (!email) { setSenderError('Email address is required.'); return }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { setSenderError('Enter a valid email address.'); return }
    if (!isEdit && !password.trim()) { setSenderError(`${preset.passwordLabel} is required.`); return }
    if (!host) { setSenderError('SMTP server is required.'); return }
    if (!Number.isInteger(port) || port < 1 || port > 65535) { setSenderError('Enter a valid SMTP port, for example 465 or 587.'); return }
    setSenderSaving(true)
    try {
      const payload = {
        company_id: senderForm.company_id || null,
        display_name: senderForm.display_name.trim(),
        email,
        smtp_host: host,
        smtp_port: port,
      }
      const originalPassword = isEdit
        ? (senders.find((s) => String(s.id) === String(editingSenderId))?.app_password || '')
        : ''
      if (password.trim() && password.trim() !== originalPassword.trim()) payload.app_password = password
      const saved = isEdit
        ? await api('/accounts/bulk-email/senders/' + editingSenderId, { method: 'PUT', body: JSON.stringify(payload), _prefix: 'ucs', timeout: 120000 })
        : await apiPost('/accounts/bulk-email/senders', payload, 120000)
      resetSenderForm()
      if (saved?.company_id) setSelectedCompanyId(String(saved.company_id))
      await loadSenders(saved?.id)
      if (saved?.id) setSenderIds((prev) => (prev.includes(String(saved.id)) ? prev : [...prev, String(saved.id)]))
      setShowSenderList(true)
      toast('success', isEdit ? 'Sender updated.' : 'Sender added.')
    } catch (e) {
      setSenderError(e?.message || `Could not ${isEdit ? 'update' : 'add'} the sender.`)
    } finally { setSenderSaving(false) }
  }

  const testSender = async (sender) => {
    setSenderTest({ id: sender.id, status: 'testing', message: '' })
    try {
      const result = await apiPost(`/accounts/bulk-email/senders/${sender.id}/test`, {}, 120000)
      setSenderTest({ id: sender.id, status: result?.ok ? 'ok' : 'fail', message: result?.message || (result?.ok ? 'Login verified.' : 'Login failed.') })
    } catch (e) {
      setSenderTest({ id: sender.id, status: 'fail', message: e?.message || 'Login check failed.' })
    }
  }

  const removeSender = async (sender) => {
    if (!window.confirm(`Delete sender "${sender.email}"? Campaigns already sent from it stay in history.`)) return
    try {
      await apiDelete(`/accounts/bulk-email/senders/${sender.id}`)
      if (String(editingSenderId) === String(sender.id)) resetSenderForm()
      await loadSenders()
      toast('success', 'Sender removed.')
    } catch (e) { setSenderError(e?.message || 'Could not delete the sender.') }
  }

  const toggle = (email) => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(email)) next.delete(email)
      else next.add(email)
      return next
    })
  }

  const detachAttachment = (index) => {
    setAttachments((prev) => prev.filter((_, i) => i !== index))
  }

  const sendEmail = async () => {
    const chosen = recipients.filter((r) => selected.has(r.email))
    if (!selectedSenders.length) { setError('Select at least one sender email before sending.'); return }
    if (!subject.trim()) { setError('Subject is required.'); return }
    if (!body.trim() && !htmlBody) { setError('Message body is required.'); return }
    if (!chosen.length) { setError('Select at least one recipient.'); return }
    setSending(true); setError('')
    try {
      const form = new FormData()
      form.append('sender_id', selectedSenders[0].id)
      form.append('sender_ids', JSON.stringify(selectedSenders.map((s) => s.id)))
      form.append('subject', subject.trim())
      form.append('text', body)
      if (htmlBody) form.append('html', htmlBody)
      form.append('source', source)
      form.append('recipients', JSON.stringify(chosen))
      attachments.forEach((file) => form.append('attachments', file))
      const data = await apiForm('/accounts/bulk-email/send', 'POST', form)
      const unsent = Number(data?.unsent) || 0
      toast('success', `Bulk email queued for ${data?.total || chosen.length} recipient(s)${unsent > 0 ? ` · ${unsent} will stay unsent (180/email limit)` : ''}.`)
      setSelected(new Set())
      window.setTimeout(() => { setRecipientsVersion((v) => v + 1); setInsightsVersion((v) => v + 1); loadSenders() }, 1800)
    } catch (e) {
      setError(e?.message || 'Could not send the campaign.')
      toast('error', e?.message || 'Could not send the campaign.')
    } finally { setSending(false) }
  }

  const selectedFolder = folders.find((f) => String(f.id) === String(folderId))
  const selectedSender = selectedSenders[0] || null
  const insightsLabel = selectedSenders.length > 1
    ? `${selectedSenders.length} senders selected`
    : selectedSender
      ? (selectedSender.display_name || companyName(selectedSender.company_id) || selectedSender.email)
      : 'All email senders'

  return (
    <>
    <section className="bulk-card bulk-email-insights" aria-label="Email Delivery Insights">
      <div className="bulk-insights-left">
        <div className="bulk-insights-title">
          <strong>Delivery Insights</strong>
          <span>{insightsLabel}</span>
        </div>
        <div className="bulk-insight-pills">
          {[
            ['accepted', 'Accepted'],
            ['sent', 'Sent'],
            ['delivered', 'Delivered'],
            ['read', 'Read'],
            ['failed', 'Failed'],
          ].map(([key, label]) => (
            <span key={key} className={`bulk-stat-pill is-${key}`}>
              {label} <strong>{Number(insights[key] || 0).toLocaleString('en-IN')}</strong>
            </span>
          ))}
        </div>
      </div>
    </section>
    <div className="bulk-email-grid">
      <section className="bulk-card bulk-email-card" aria-label="Email Recipients">
        <div className="bulk-email-card-head">
          <div className="bulk-email-head-left">
            <span className="bulk-step-num">1</span>
            <div>
              <h2>Recipients</h2>
              <p>Pick a source or paste addresses manually.</p>
            </div>
          </div>
          <span className="bulk-selected-pill">{selected.size} selected</span>
        </div>
        <div className="bulk-email-source-row">
          <label className="bulk-field">
            <span>SOURCE</span>
            <select className="bulk-input bulk-select" value={source} onChange={(e) => { setSource(e.target.value); setSentFilter('all'); setSearch('') }}>
              {SOURCES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
          </label>
          {source === 'manual' ? (
            <div className="bulk-field bulk-manual-field">
              <div className="bulk-manual-head">
                <span>NAME &amp; EMAIL</span>
                <div className="bulk-manual-modes" role="tablist" aria-label="Manual recipient entry mode">
                  <button type="button" role="tab" aria-selected={manualMode === 'write'} className={`bulk-folder-chip${manualMode === 'write' ? ' is-active' : ''}`} onClick={() => setManualMode('write')}>Write manually</button>
                  <button type="button" role="tab" aria-selected={manualMode === 'upload'} className={`bulk-folder-chip${manualMode === 'upload' ? ' is-active' : ''}`} onClick={() => setManualMode('upload')}>Upload sheet</button>
                </div>
              </div>
              {manualMode === 'write' ? (
                <>
                  <textarea className="bulk-input bulk-textarea" rows={4} value={manualText} onChange={(e) => setManualText(e.target.value)} placeholder={'Riya Sharma, riya@example.com\nAmit Patel, amit@example.com'} />
                  <span className="bulk-sender-hint">One recipient per line with name and email — e.g. <strong>Name, email@example.com</strong> (email-only also works).</span>
                </>
              ) : (
                <div className="bulk-sheet-box">
                  <label className={`bulk-sheet-upload${manualSheetBusy ? ' is-busy' : ''}`}>
                    <input type="file" accept=".xlsx,.xls,.csv" hidden onChange={(e) => { handleManualSheetUpload(e.target.files?.[0]); e.target.value = '' }} />
                    <strong>{manualSheetBusy ? 'Reading sheet…' : manualFileName ? 'Replace sheet' : 'Choose Excel / CSV sheet'}</strong>
                  </label>
                  {manualFileName ? (
                    <span className="bulk-sheet-file">
                      {manualFileName} · {manualSheetRecipients.length} recipient{manualSheetRecipients.length === 1 ? '' : 's'}
                      <button type="button" className="bulk-link-btn" onClick={() => { setManualSheetRecipients([]); setManualFileName('') }}>Remove</button>
                    </span>
                  ) : null}
                  <span className="bulk-sender-hint">Upload Excel or CSV with <strong>Name</strong> and <strong>Email</strong> columns.</span>
                </div>
              )}
            </div>
          ) : source === 'extractor' ? (
            <>
              <label className="bulk-field">
                <span>FOLDER</span>
                <select
                  className="bulk-input bulk-select"
                  value={folderId}
                  onChange={(e) => { setFolderId(e.target.value); setSubcategory('') }}
                >
                  <option value="">All folders</option>
                  {folders.map((f) => (
                    <option key={f.id} value={f.id}>{f.name}</option>
                  ))}
                </select>
              </label>
              <label className="bulk-field">
                <span>SUBCATEGORY</span>
                <select
                  className="bulk-input bulk-select"
                  value={subcategory}
                  onChange={(e) => setSubcategory(e.target.value)}
                >
                  <option value="">All subcategories</option>
                  {subcategories.map((s) => (
                    <option key={s.name} value={s.name}>{s.name} ({s.count})</option>
                  ))}
                </select>
              </label>
            </>
          ) : (
            <label className="bulk-field">
              <span>SEARCH</span>
              <input className="bulk-input" type="search" placeholder="Name, email or phone" value={search} onChange={(e) => setSearch(e.target.value)} />
            </label>
          )}
        </div>
        <div className="bulk-status-filters" role="tablist" aria-label="Sent status filter">
          <button type="button" role="tab" aria-selected={sentFilter === 'all'} className={`bulk-folder-chip${sentFilter === 'all' ? ' is-active' : ''}`} onClick={() => setSentFilter('all')}>
            All ({recipients.length})
          </button>
          <button type="button" role="tab" aria-selected={sentFilter === 'unsent'} className={`bulk-folder-chip${sentFilter === 'unsent' ? ' is-active' : ''}`} onClick={() => setSentFilter('unsent')}>
            Unsent ({unsentCount})
          </button>
          <button type="button" role="tab" aria-selected={sentFilter === 'sent'} className={`bulk-folder-chip${sentFilter === 'sent' ? ' is-active' : ''}`} onClick={() => setSentFilter('sent')}>
            Sent ({sentCount})
          </button>
          <button type="button" className="bulk-link-btn" onClick={() => setRecipientsVersion((v) => v + 1)} disabled={loading}>
            <Icon name="refresh" size={13} /> Refresh
          </button>
        </div>
        <div className="bulk-email-list-head">
          <span>
            {loading ? 'Loading recipients…' : `${visibleRecipients.length}${sentFilter === 'all' ? ` of ${recipients.length}` : ''} ${source === 'extractor' ? 'valid ' : ''}recipient${visibleRecipients.length === 1 ? '' : 's'}${selectedFolder ? ` · ${selectedFolder.name}` : ''}${subcategory ? ` / ${subcategory}` : ''}`}
            {!loading && recipients.length > 0 && (
              <> · <strong>{sentCount} sent</strong> · {unsentCount} unsent</>
            )}
            {source === 'extractor' && emailValidationStats && (
              <em className="bulk-email-valid-note">
                SMTP-valid only · {Number(emailValidationStats.valid || 0).toLocaleString('en-IN')} valid, {Number(emailValidationStats.invalid || 0).toLocaleString('en-IN')} invalid excluded
              </em>
            )}
          </span>
          <div>
            <button type="button" className="bulk-link-btn" onClick={() => setSelected((prev) => new Set([...prev, ...visibleRecipients.map((r) => r.email)]))} disabled={!visibleRecipients.length}>Select all</button>
            <button type="button" className="bulk-link-btn" onClick={() => setSelected(new Set())} disabled={!selected.size}>Clear</button>
          </div>
        </div>
        <div className="bulk-email-recipients">
          {loading && <div className="bulk-empty-note">Loading recipients…</div>}
          {!loading && recipients.length === 0 && <div className="bulk-empty-note">No recipients with email addresses found.</div>}
          {!loading && recipients.length > 0 && visibleRecipients.length === 0 && (
            <div className="bulk-empty-note">
              {sentFilter === 'sent' ? 'No sent recipients in this list yet.' : sentFilter === 'unsent' ? 'All recipients in this list have already been sent.' : 'No recipients match this filter.'}
            </div>
          )}
          {!loading && visibleRecipients.map((r) => (
            <label key={r.email} className={`bulk-email-recipient${selected.has(r.email) ? ' is-selected' : ''}`}>
              <input type="checkbox" checked={selected.has(r.email)} onChange={() => toggle(r.email)} />
              <span className="bulk-avatar">{initialsOf(r.name || r.email)}</span>
              <span className="bulk-email-recipient-text">
                <strong>{r.name || r.email}</strong>
                <span>{r.email}</span>
              </span>
              <span className={`bulk-recipient-status ${r.sent ? 'is-sent' : 'is-unsent'}`}>{r.sent ? 'Sent' : 'Unsent'}</span>
            </label>
          ))}
        </div>
      </section>

      <section className="bulk-card bulk-email-card" aria-label="Email Message">
        <div className="bulk-email-card-head">
          <div className="bulk-email-head-left">
            <span className="bulk-step-num">2</span>
            <div>
              <h2>Message</h2>
              <p>Write the email and add optional attachments.</p>
            </div>
          </div>
        </div>
        {error && <div className="bulk-inline-error">{error}</div>}
        <div className="bulk-field">
          <span>COMPANY / NGO</span>
          <select
            className="bulk-input bulk-select"
            value={selectedCompanyId}
            onChange={(e) => {
              const next = e.target.value
              setSelectedCompanyId(next)
              const eligible = next
                ? senders.filter((s) => String(s.company_id || '') === String(next))
                : senders
              setSenderIds(eligible.map((s) => String(s.id)))
            }}
          >
            <option value="">All companies &amp; NGOs</option>
            {companies.length > 0 && (
              <optgroup label="Companies">
                {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </optgroup>
            )}
            {ngos.length > 0 && (
              <optgroup label="NGOs">
                {ngos.map((n) => <option key={n.id} value={n.id}>{n.name}{n.code ? ` (${n.code})` : ''}</option>)}
              </optgroup>
            )}
          </select>
          {selectedCompanyId && sendersForCompany.length === 0 && (
            <span className="bulk-sender-hint">
              {canManageEmail
                ? 'No sender added for this company / NGO yet. Use + Add sender to add its email.'
                : 'No email account assigned to you yet — ask the Digital Head.'}
            </span>
          )}
        </div>
        <div className="bulk-field">
          <div className="bulk-label-row">
            <span>SEND FROM</span>
            <div className="bulk-sender-links">
              {canManageEmail && (
                <button
                  type="button"
                  className="bulk-link-btn"
                  onClick={() => {
                    if (showSenderForm) resetSenderForm()
                    else {
                      setSenderForm({
                        ...defaultSenderForm(),
                        company_id: selectedCompanyId || '',
                        display_name: entityOptions.find((c) => String(c.id) === String(selectedCompanyId))?.name || '',
                        email: entityOptions.find((c) => String(c.id) === String(selectedCompanyId))?.email || '',
                      })
                      setEditingSenderId(null)
                      setShowSenderForm(true)
                      setShowSenderList(false)
                      setSenderError('')
                      setSenderNotice('')
                    }
                  }}
                >
                  {showSenderForm ? 'Close' : '+ Add sender'}
                </button>
              )}
              {canManageEmail && senders.length > 0 && (
                <button
                  type="button"
                  className="bulk-link-btn"
                  onClick={() => {
                    if (showSenderList) { setShowSenderList(false); return }
                    resetSenderForm()
                    setShowSenderList(true)
                  }}
                >
                  {showSenderList ? 'Hide list' : `Manage (${senders.length})`}
                </button>
              )}
            </div>
          </div>
          {sendersForCompany.length === 0 ? (
            <span className="bulk-sender-hint">{selectedCompanyId ? 'No sender for this company' : (canManageEmail ? 'No sender configured' : 'No email account assigned to you')}</span>
          ) : (
            <div className="bulk-sender-picker">
              <div className="bulk-sender-picker-top">
                <span>{selectedSenders.length} of {sendersForCompany.length} email{sendersForCompany.length === 1 ? '' : 's'} selected</span>
                <div className="bulk-sender-picker-links">
                  <button type="button" className="bulk-link-btn" onClick={() => setSenderIds(sendersForCompany.map((s) => String(s.id)))}>Select all</button>
                  <button type="button" className="bulk-link-btn" onClick={() => setSenderIds([])}>Unselect all</button>
                </div>
              </div>
              <div className="bulk-sender-options">
                {sendersForCompany.map((s) => {
                  const checked = senderIds.includes(String(s.id))
                  const allocation = senderAllocationById.get(String(s.id))
                  const limit = allocation?.limit || Number(s.daily_limit) || SENDER_RECIPIENT_LIMIT
                  const projected = allocation ? allocation.projected : Math.min(limit, Number(s.used_today) || 0)
                  const full = projected >= limit
                  return (
                    <label key={s.id} className={`bulk-sender-option${checked ? ' is-selected' : ''}`}>
                      <input type="checkbox" checked={checked} onChange={() => toggleSender(s.id)} />
                      <span className="bulk-sender-option-text">
                        <strong>{s.email}</strong>
                        <span className={full ? 'is-limit' : ''} title={`Sent today: ${allocation?.used ?? (Number(s.used_today) || 0)}${allocation?.assigned ? ` · in this send: ${allocation.assigned}` : ''}`}>
                          {s.display_name || companyName(s.company_id) || 'No company'} · <strong>{projected}/{limit}</strong> emails{allocation?.assigned ? ` · ${allocation.assigned} in this send` : ''}{full ? ' · limit reached' : ''}
                        </span>
                      </span>
                    </label>
                  )
                })}
              </div>
              <div className="bulk-sender-hint">
                {SENDER_RECIPIENT_LIMIT} emails per sender per day · remaining today: {senderCapacity} across {selectedSenders.length} sender{selectedSenders.length === 1 ? '' : 's'}
              </div>
              <div className={`bulk-send-ready${unsentDueToLimit > 0 ? ' is-limit' : ''}`}>
                <strong>{readyToSendCount}</strong> ready to send
                {selectedRecipientCount > 0 ? <span> from {selectedRecipientCount} selected recipient{selectedRecipientCount === 1 ? '' : 's'}</span> : null}
                {unsentDueToLimit > 0 ? <em> · {unsentDueToLimit} will remain unsent (limit reached)</em> : null}
              </div>
            </div>
          )}
          {senderError && <div className="bulk-inline-error">{senderError}</div>}
          {senderNotice && <div className="bulk-sender-notice">{senderNotice}</div>}

          {showSenderList && senders.length > 0 && (
            <div className="bulk-mail-modal-overlay" onClick={() => setShowSenderList(false)}>
              <div
                className="bulk-mail-modal"
                style={{ width: 'min(720px, 94vw)' }}
                role="dialog"
                aria-modal="true"
                aria-label="Manage email senders"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="bulk-mail-modal-head">
                  <div>
                    <h3>Manage email senders</h3>
                    <p style={{ margin: '1px 0 0', fontSize: 11, color: 'var(--bk-ink-soft)' }}>{senders.length} sender{senders.length === 1 ? '' : 's'} configured across all companies</p>
                  </div>
                  <button type="button" className="bulk-btn-soft" onClick={() => setShowSenderList(false)}>Close</button>
                </div>
                <div className="bulk-mail-modal-body">
                  <div className="bulk-sender-list" style={{ marginTop: 0 }}>
              {!canManageEmail && (
                <div className="bulk-sender-hint">Your assigned email accounts. Only the Digital Head can change them.</div>
              )}
              {senders.map((sender) => {
                const test = senderTest?.id === sender.id ? senderTest : null
                return (
                  <div key={sender.id} className="bulk-sender-row">
                    <div className="bulk-sender-row-text">
                      <strong>{sender.email}</strong>
                      <span>Company: {companyName(sender.company_id) || 'No company'}</span>
                    </div>
                    {canManageEmail && (
                      <div className="bulk-sender-row-actions">
                        <button type="button" className="bulk-link-btn" onClick={() => startEditSender(sender)}>Edit</button>
                        <button type="button" className="bulk-link-btn" onClick={() => testSender(sender)} disabled={test?.status === 'testing'}>{test?.status === 'testing' ? 'Testing…' : 'Test'}</button>
                        <button type="button" className="bulk-link-btn bulk-danger-link" onClick={() => removeSender(sender)}>Delete</button>
                      </div>
                    )}
                    {test && test.status !== 'testing' && (
                      <div className={`bulk-sender-test ${test.status === 'ok' ? 'is-ok' : 'is-fail'}`}>{test.message}</div>
                    )}
                  </div>
                )
              })}
                  </div>
                </div>
              </div>
            </div>
          )}

          {canManageEmail && showSenderForm && (
            <div className="bulk-mail-modal-overlay" onClick={() => closeSenderFormToList()}>
              <div
                className="bulk-mail-modal"
                style={{ width: 'min(720px, 94vw)' }}
                role="dialog"
                aria-modal="true"
                aria-label={editingSenderId ? 'Edit email sender' : 'Add email sender'}
                onClick={(e) => e.stopPropagation()}
              >
                <div className="bulk-mail-modal-head">
                  <div>
                    <h3>{editingSenderId ? 'Edit email sender' : 'Add email sender'}</h3>
                    <p style={{ margin: '1px 0 0', fontSize: 11, color: 'var(--bk-ink-soft)' }}>
                      {editingSenderId
                        ? `Editing ${senderForm.email}. Current password is shown below; edit it to change it.`
                        : 'Add a sender email account for bulk campaigns.'}
                    </p>
                  </div>
                  <button type="button" className="bulk-btn-soft" onClick={closeSenderFormToList}>Close</button>
                </div>
                <div className="bulk-mail-modal-body">
                  <div className="bulk-sender-panel" style={{ marginTop: 0, padding: 0, border: 'none', background: 'transparent' }}>
                <label className="bulk-field">
                  <span>COMPANY / NGO</span>
                <select
                  className="bulk-input bulk-select"
                  value={senderForm.company_id}
                  onChange={(e) => {
                    const next = e.target.value
                    const company = entityOptions.find((c) => String(c.id) === String(next))
                    setSenderForm((f) => ({
                      ...f,
                      company_id: next,
                      display_name: company ? (company.name || f.display_name) : f.display_name,
                      email: company?.email ? company.email : f.email,
                    }))
                  }}
                >
                  <option value="">No company / NGO</option>
                  {companies.length > 0 && (
                    <optgroup label="Companies">
                      {companies.map((c) => <option key={c.id} value={c.id}>{c.name}{c.email ? ` (${c.email})` : ''}</option>)}
                    </optgroup>
                  )}
                  {ngos.length > 0 && (
                    <optgroup label="NGOs">
                      {ngos.map((n) => <option key={n.id} value={n.id}>{n.name}{n.code ? ` (${n.code})` : ''}</option>)}
                    </optgroup>
                  )}
                </select>
                {companies.length === 0 && ngos.length === 0 && <span className="bulk-sender-hint">Add companies or NGOs in Settings → Companies &amp; NGOs to link a sender.</span>}
              </label>
              <label className="bulk-field">
                <span>EMAIL PROVIDER</span>
                <select
                  className="bulk-input bulk-select"
                  value={senderForm.provider}
                  onChange={(e) => {
                    const preset = senderProviderPreset(e.target.value)
                    setSenderForm((prev) => ({ ...prev, provider: preset.id, smtp_host: preset.host || prev.smtp_host, smtp_port: preset.port }))
                  }}
                >
                  {SENDER_PROVIDERS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
                </select>
              </label>
              <div className="bulk-sender-grid">
                <label className="bulk-field">
                  <span>DISPLAY NAME (OPTIONAL)</span>
                  <input className="bulk-input" value={senderForm.display_name} onChange={(e) => setSenderForm((f) => ({ ...f, display_name: e.target.value }))} placeholder="Being Sevak Charitable Trust" />
                </label>
                <label className="bulk-field">
                  <span>EMAIL ADDRESS</span>
                  <input className="bulk-input" value={senderForm.email} onChange={(e) => setSenderForm((f) => ({ ...f, email: e.target.value }))} placeholder="you@example.com" />
                </label>
                <label className="bulk-field bulk-sender-host">
                  <span>SMTP SERVER</span>
                  <input className="bulk-input" value={senderForm.smtp_host} onChange={(e) => setSenderForm((f) => ({ ...f, smtp_host: e.target.value }))} placeholder="smtp.gmail.com" />
                </label>
                <label className="bulk-field bulk-sender-port">
                  <span>PORT</span>
                  <input className="bulk-input" type="number" value={senderForm.smtp_port} onChange={(e) => setSenderForm((f) => ({ ...f, smtp_port: e.target.value }))} placeholder="465" />
                </label>
              </div>
              <label className="bulk-field">
                <span className="bulk-label-row">
                  <span>{senderProviderPreset(senderForm.provider).passwordLabel.toUpperCase()}</span>
                  <button type="button" className="bulk-link-btn" onClick={() => setShowSenderPassword((v) => !v)}>{showSenderPassword ? 'Hide' : 'Show'}</button>
                </span>
                <input
                  className="bulk-input"
                  type={showSenderPassword ? 'text' : 'password'}
                  value={senderForm.app_password}
                  onChange={(e) => setSenderForm((f) => ({ ...f, app_password: e.target.value }))}
                  placeholder={editingSenderId ? 'Leave blank to keep current password' : senderProviderPreset(senderForm.provider).passwordPlaceholder}
                  autoComplete="new-password"
                />
              </label>
              <div className="bulk-sender-hint">{senderProviderPreset(senderForm.provider).hint}</div>
              <div className="bulk-sender-form-foot">
                <button type="button" className="bulk-btn-primary" onClick={saveSender} disabled={senderSaving}>{senderSaving ? 'Saving…' : editingSenderId ? 'Update sender' : 'Save sender'}</button>
                <button type="button" className="bulk-btn-soft" onClick={closeSenderFormToList}>Cancel</button>
              </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
        <div className="bulk-field">
          <span>READY-MADE TEMPLATE</span>
          <select className="bulk-input bulk-select" value={selectedTemplateId} onChange={(e) => applyTemplate(e.target.value)}>
            <option value="">{selectedCompanyId && templatesForCompany.length === 0 ? 'No templates for this company / NGO' : 'Choose a template...'}</option>
            {templatesForCompany.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
          {selectedCompanyId && templatesForCompany.length > 0 && (
            <span className="bulk-sender-hint">Showing templates linked to {companyName(selectedCompanyId) || 'this company / NGO'}.</span>
          )}
        </div>
        {selectedTemplateId ? (
          <div className="bulk-email-preview-wrap">
            <div className="bulk-label-row">
              <span>TEMPLATE PREVIEW</span>
              <div className="bulk-preview-head-actions">
                <span className="bulk-tag">{htmlBody ? 'HTML DESIGN' : 'PLAIN TEXT'}</span>
                <button
                  type="button"
                  className="bulk-btn-soft bulk-preview-open-btn"
                  disabled={templateLoading}
                  onClick={() => setEmailPreviewOpen(true)}
                >Full preview</button>
              </div>
            </div>
            <div className="bulk-email-preview-body">
              {templateLoading ? (
                <div className="bulk-email-preview-loading" role="status" aria-live="polite">
                  Loading template preview…
                </div>
              ) : (
                <div className="bulk-email-preview-viewport">
                  <div className={`bulk-email-paper${htmlBody ? ' is-html' : ''}`}>
                    {htmlBody ? (
                      <iframe
                        className="bulk-email-paper-frame"
                        title="Selected template preview"
                        srcDoc={htmlBody}
                        sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
                        tabIndex={-1}
                        aria-hidden="true"
                      />
                    ) : (
                      <>
                        <div className="bulk-email-paper-subject">{subject || 'No subject'}</div>
                        <div className="bulk-email-paper-text">{body || 'No body text in this template.'}</div>
                      </>
                    )}
                  </div>
                </div>
              )}
              <div className="bulk-email-preview-fade" />
              <button
                type="button"
                className="bulk-email-preview-more"
                disabled={templateLoading}
                onClick={() => setEmailPreviewOpen(true)}
              >View full template preview →</button>
            </div>
          </div>
        ) : (
          <>
            <div className="bulk-field">
              <span>SUBJECT</span>
              <input className="bulk-input" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="e.g. An update from Being Sevak" />
            </div>
            <div className="bulk-field">
              <span>BODY</span>
              <textarea className="bulk-input bulk-textarea bulk-email-body" rows={5} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Write your message..." />
            </div>
          </>
        )}
        {attachments.length > 0 && (
          <div className="bulk-email-attach-list" aria-label="Attached files">
            {attachments.map((file, index) => (
              <span className="bulk-email-attach-chip" key={`${file.name}-${index}`}>
                <span className="bulk-email-attach-name" title={file.name}>{file.name}</span>
                <span className="bulk-email-attach-size">{fmtFileSize(file.size)}</span>
                <button
                  type="button"
                  className="bulk-email-attach-remove"
                  onClick={() => detachAttachment(index)}
                  aria-label={`Detach ${file.name}`}
                  title="Detach file"
                >×</button>
              </span>
            ))}
          </div>
        )}
        <div className="bulk-email-actions">
          <input ref={fileRef} type="file" multiple hidden onChange={(e) => { const list = Array.from(e.target.files || []); if (list.length) setAttachments((prev) => [...prev, ...list]); e.target.value = '' }} />
          <button type="button" className="bulk-btn-soft" onClick={() => fileRef.current?.click()}>Attach files{attachments.length ? ` (${attachments.length})` : ''}</button>
          <button type="button" className="bulk-btn-primary" onClick={sendEmail} disabled={sending || !selected.size || !readyToSendCount}>
            <Icon name="send" size={15} /> {sending ? 'Sending…' : `Send ${readyToSendCount}`}
          </button>
        </div>
      </section>
    </div>

    {emailPreviewOpen && selectedTemplateId && (
      <div className="bulk-email-preview-overlay" onClick={() => setEmailPreviewOpen(false)}>
        <div className="bulk-email-preview-modal" role="dialog" aria-modal="true" aria-label="Template full preview" onClick={(e) => e.stopPropagation()}>
          <div className="bulk-email-preview-modal-head">
            <div>
              <h3>Template Preview</h3>
              <p>{templates.find((t) => String(t.id) === String(selectedTemplateId))?.name || 'Email template'}</p>
            </div>
            <div className="bulk-email-preview-head-actions">
              {htmlBody && !templateLoading && (
                <div className="bulk-email-preview-zoom" role="group" aria-label="Preview zoom controls">
                  <button
                    type="button"
                    className="bulk-email-preview-zoombtn"
                    onClick={() => setEmailPreviewZoom((z) => Math.max(0.5, Math.round((z - 0.25) * 100) / 100))}
                    disabled={emailPreviewZoom <= 0.5}
                    aria-label="Zoom out"
                    title="Zoom out"
                  >−</button>
                  <button
                    type="button"
                    className="bulk-email-preview-zoomval"
                    onClick={() => setEmailPreviewZoom(1)}
                    title="Reset zoom to fit"
                  >{Math.round(emailPreviewZoom * 100)}%</button>
                  <button
                    type="button"
                    className="bulk-email-preview-zoombtn"
                    onClick={() => setEmailPreviewZoom((z) => Math.min(3, Math.round((z + 0.25) * 100) / 100))}
                    disabled={emailPreviewZoom >= 3}
                    aria-label="Zoom in"
                    title="Zoom in"
                  >+</button>
                </div>
              )}
              <button type="button" className="bulk-btn-soft" onClick={() => setEmailPreviewOpen(false)}>Close</button>
            </div>
          </div>
          <div className="bulk-email-preview-modal-body" ref={emailPreviewBodyRef}>
            {templateLoading ? (
              <div className="bulk-email-preview-loading">Loading template preview…</div>
            ) : htmlBody ? (
              <div className="bulk-email-preview-stage">
                <div
                  className="bulk-email-preview-fit"
                  style={{
                    width: Math.max(1, Math.round(emailPreviewFit.baseW * emailPreviewFit.scale * emailPreviewZoom)),
                    height: Math.max(1, Math.round(emailPreviewFit.baseH * emailPreviewFit.scale * emailPreviewZoom)),
                  }}
                >
                  <iframe
                    ref={emailPreviewFrameRef}
                    className="bulk-email-preview-modal-frame"
                    title="Full template preview"
                    srcDoc={htmlBody}
                    sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
                    onLoad={fitEmailPreviewFrame}
                    style={{
                      width: emailPreviewFit.baseW,
                      height: emailPreviewFit.baseH,
                      transform: `scale(${emailPreviewFit.scale * emailPreviewZoom})`,
                    }}
                  />
                </div>
              </div>
            ) : (
              <div className="bulk-email-paper is-full">
                <div className="bulk-email-paper-subject">{subject || 'No subject'}</div>
                <div className="bulk-email-paper-text">{body || 'No body text in this template.'}</div>
              </div>
            )}
          </div>
        </div>
      </div>
    )}
    </>
  )
}

/* ------------------------------ Email History ------------------------------ */
const LOG_STATUS_LABEL = {
  queued: 'Queued',
  processing: 'Sending',
  completed: 'Completed',
  partial: 'Partial',
  failed: 'Failed',
  cancelled: 'Cancelled',
  interrupted: 'Interrupted',
}

function logSenders(log) {
  const plan = Array.isArray(log?.sender_plan) ? log.sender_plan : []
  const emails = plan.map((item) => item?.email).filter(Boolean)
  if (emails.length) return [...new Set(emails)]
  return log?.sender_email ? [log.sender_email] : []
}

function logUnsent(log) {
  const total = Number(log?.total_recipients) || 0
  const sent = Number(log?.sent_count) || 0
  const failed = Number(log?.failed_count) || 0
  return Math.max(0, total - sent - failed)
}

function EmailHistoryPanel() {
  const [logs, setLogs] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [selectedLog, setSelectedLog] = useState(null)
  const [detailFilter, setDetailFilter] = useState('all')
  const [detailQuery, setDetailQuery] = useState('')
  const [exporting, setExporting] = useState(false)
  const [retrying, setRetrying] = useState(false)
  const retryTimerRef = useRef(null)

  useEffect(() => () => {
    if (retryTimerRef.current) window.clearInterval(retryTimerRef.current)
  }, [])

  const load = useCallback(async () => {
    setLoading(true); setError('')
    try {
      const data = await apiGet('/accounts/bulk-email/logs?limit=25')
      setLogs(Array.isArray(data?.logs) ? data.logs : [])
    } catch (e) { setError(e?.message || 'Could not load email history.') } finally { setLoading(false) }
  }, [])
  useEffect(() => { load() }, [load])

  const openLog = async (log) => {
    setSelectedLog({ ...log, recipients: [], loading: true })
    setDetailFilter('all')
    setDetailQuery('')
    try {
      const data = await apiGet(`/accounts/bulk-email/logs/${log.id}`)
      setSelectedLog({ ...data, loading: false })
    } catch (e) {
      setSelectedLog({ ...log, recipients: [], loading: false, detailError: e?.message || 'Could not load recipient details.' })
    }
  }

  useEffect(() => {
    if (!selectedLog) return undefined
    const onKey = (e) => { if (e.key === 'Escape') setSelectedLog(null) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selectedLog])

  const recipients = Array.isArray(selectedLog?.recipients) ? selectedLog.recipients : []
  const listSent = recipients.filter((r) => r?.ok === true).length
  const listFailed = recipients.filter((r) => r?.ok === false).length
  const listPending = recipients.filter((r) => r?.ok !== true && r?.ok !== false).length
  const statTotal = Number(selectedLog?.total_recipients ?? recipients.length) || 0
  const statSent = Number(selectedLog?.sent_count ?? listSent) || 0
  const statFailed = Number(selectedLog?.failed_count ?? listFailed) || 0
  const statPending = Math.max(0, statTotal - statSent - statFailed)
  const planSenders = Array.isArray(selectedLog?.sender_plan) ? selectedLog.sender_plan : []
  const senderBreakdown = planSenders.map((plan) => {
    const rowsForSender = recipients.filter((r) => String(r?.sender_email || '').toLowerCase() === String(plan.email || '').toLowerCase())
    return {
      ...plan,
      total: rowsForSender.length,
      sent: rowsForSender.filter((r) => r?.ok === true).length,
      failed: rowsForSender.filter((r) => r?.ok === false).length,
      pending: rowsForSender.filter((r) => r?.ok !== true && r?.ok !== false).length,
    }
  })
  const dq = detailQuery.trim().toLowerCase()
  const visibleRecipients = recipients.filter((r) => {
    if (detailFilter === 'sent' && r?.ok !== true) return false
    if (detailFilter === 'failed' && r?.ok !== false) return false
    if (detailFilter === 'pending' && (r?.ok === true || r?.ok === false)) return false
    if (!dq) return true
    return String(r?.email || '').toLowerCase().includes(dq)
      || String(r?.name || '').toLowerCase().includes(dq)
      || String(r?.error || '').toLowerCase().includes(dq)
  })

  const retryFailed = async () => {
    if (!selectedLog?.id || retrying) return
    const id = selectedLog.id
    setRetrying(true)
    try {
      await apiPost(`/accounts/bulk-email/logs/${id}/resume`, {})
      toast('success', 'Retry started — failed and pending recipients are being processed.')
      setSelectedLog((prev) => (prev?.id === id ? { ...prev, status: 'processing' } : prev))
      if (retryTimerRef.current) window.clearInterval(retryTimerRef.current)
      retryTimerRef.current = window.setInterval(async () => {
        try {
          const data = await apiGet(`/accounts/bulk-email/logs/${id}`)
          setSelectedLog((prev) => (prev?.id === id ? { ...data, loading: false } : prev))
          if (data?.status !== 'processing' && data?.status !== 'queued') {
            window.clearInterval(retryTimerRef.current)
            retryTimerRef.current = null
            setRetrying(false)
            load()
          }
        } catch { /* keep polling until the campaign finishes */ }
      }, 3000)
    } catch (e) {
      toast('error', e?.message || 'Could not retry the campaign.')
      setRetrying(false)
    }
  }

  const exportFiltered = async () => {
    if (exporting || visibleRecipients.length === 0) return
    setExporting(true)
    try {
      const XLSX = await import('xlsx')
      const rows = visibleRecipients.map((r) => {
        const status = r?.ok === true ? 'Sent' : r?.ok === false ? 'Failed' : 'Pending'
        const reason = r?.ok === false
          ? (r?.error || 'Unknown delivery error')
          : r?.ok !== true && selectedLog?.last_error ? selectedLog.last_error : ''
        return {
          Email: r?.email || '',
          Name: r?.name || '',
          Status: status,
          'Failure Reason': reason,
          Subject: selectedLog?.subject || '',
          Sender: r?.sender_email || selectedLog?.sender_email || '',
          'Sent At': fmtDateTime(selectedLog?.created_at),
        }
      })
      const ws = XLSX.utils.json_to_sheet(rows)
      const wb = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(wb, ws, `${detailFilter === 'all' ? 'All' : detailFilter[0].toUpperCase() + detailFilter.slice(1)} Recipients`.slice(0, 31))
      const subjectSlug = String(selectedLog?.subject || 'email-campaign').replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'email-campaign'
      const stamp = new Date().toISOString().slice(0, 10)
      XLSX.writeFile(wb, `${subjectSlug}-${detailFilter}-${stamp}.xlsx`)
      toast('success', `Exported ${rows.length} ${detailFilter === 'all' ? '' : `${detailFilter} `}recipient${rows.length === 1 ? '' : 's'}.`)
    } catch (e) {
      toast('error', e?.message || 'Could not export recipients.')
    } finally {
      setExporting(false)
    }
  }

  return (
    <>
      <section className="bulk-card bulk-email-history-card" aria-label="Email Send History">
        <div className="bulk-email-section-head">
          <div>
            <h2>Email Send History</h2>
            <p>Recent bulk email dispatches, sender accounts, and delivery counts. Click a row to see every recipient and failure reason.</p>
          </div>
          <div className="bulk-email-section-actions">
            <span className="bulk-selected-pill">{logs.length} batches</span>
            <button type="button" className="bulk-btn-soft" onClick={load} disabled={loading}><Icon name="refresh" size={14} /> Refresh</button>
          </div>
        </div>
        {error && <div className="bulk-inline-error">{error}</div>}
        <div className="bulk-table-scroll">
          <table className="bulk-clean-table">
            <thead>
              <tr>
                <th>Subject</th>
                <th>Employee</th>
                <th>Sender</th>
                <th>Template</th>
                <th className="num">Delivered</th>
                <th className="num">Bounced</th>
                <th className="num">Unsent</th>
                <th className="num">Sent At</th>
              </tr>
            </thead>
            <tbody>
              {loading && <tr><td colSpan={8} className="bulk-table-empty">Loading email history...</td></tr>}
              {!loading && logs.length === 0 && <tr><td colSpan={8} className="bulk-table-empty">No email campaigns sent yet.</td></tr>}
              {!loading && logs.map((log) => (
                <tr
                  key={log.id}
                  className="bulk-log-row"
                  role="button"
                  tabIndex={0}
                  title="Click to view sent and failed recipients"
                  onClick={() => openLog(log)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openLog(log) }
                  }}
                >
                  <td className="bulk-ct-strong">{log.subject || '—'}</td>
                  <td className="bulk-ct-soft">{log.created_by || '—'}</td>
                  <td className="bulk-ct-soft" title={logSenders(log).join(', ')}>{logSenders(log).join(', ') || '—'}</td>
                  <td><span className="bulk-soft-pill">{SOURCE_LABEL[log.source] || log.source || '—'}</span></td>
                  <td className="num bulk-ct-delivered">{Number(log.sent_count || 0)} / {Number(log.total_recipients || 0)}</td>
                  <td className={`num ${Number(log.failed_count || 0) > 0 ? 'bulk-ct-bounced' : 'bulk-ct-soft'}`}>{Number(log.failed_count || 0)}</td>
                  <td className={`num ${logUnsent(log) > 0 ? 'bulk-ct-bounced' : 'bulk-ct-soft'}`}>{logUnsent(log)}</td>
                  <td className="num bulk-ct-soft">{fmtDateTime(log.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {selectedLog && (
        <div className="bulk-mail-modal-overlay" onClick={() => setSelectedLog(null)}>
          <div className="bulk-mail-modal bulk-log-modal" role="dialog" aria-modal="true" aria-label="Email send details" onClick={(e) => e.stopPropagation()}>
            <div className="bulk-mail-modal-head bulk-log-modal-head">
              <div className="bulk-log-head-text">
                <h3>{selectedLog.subject || 'Email campaign'}</h3>
                <div className="bulk-log-sub">
                  <span>Sent by: {selectedLog.created_by || '—'}</span>
                  <span>·</span>
                  <span title={logSenders(selectedLog).join(', ')}>{logSenders(selectedLog).join(', ') || '—'}</span>
                  <span>·</span>
                  <span>{SOURCE_LABEL[selectedLog.source] || selectedLog.source || '—'}</span>
                  <span>·</span>
                  <span>{fmtDateTime(selectedLog.created_at)}</span>
                  {selectedLog.status && (
                    <span className={`bulk-log-status is-${selectedLog.status}`}>{LOG_STATUS_LABEL[selectedLog.status] || selectedLog.status}</span>
                  )}
                </div>
              </div>
              <button type="button" className="bulk-log-close" onClick={() => setSelectedLog(null)} aria-label="Close details">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
              </button>
            </div>

            <div className="bulk-mail-modal-body bulk-log-modal-body">
              <div className="bulk-log-stats">
                <div className="bulk-log-stat">
                  <span>Total recipients</span>
                  <strong>{statTotal.toLocaleString('en-IN')}</strong>
                </div>
                <div className="bulk-log-stat is-sent">
                  <span>Sent</span>
                  <strong>{statSent.toLocaleString('en-IN')}</strong>
                </div>
                <div className="bulk-log-stat is-failed">
                  <span>Failed</span>
                  <strong>{statFailed.toLocaleString('en-IN')}</strong>
                </div>
                <div className="bulk-log-stat is-pending">
                  <span>Unsent / Pending</span>
                  <strong>{statPending.toLocaleString('en-IN')}</strong>
                </div>
              </div>

              {senderBreakdown.length > 0 && (
                <div className="bulk-log-senders">
                  {senderBreakdown.map((plan) => (
                    <div key={plan.id || plan.email} className="bulk-log-sender-pill">
                      <strong>{plan.email}</strong>
                      <span>{plan.sent} sent{plan.failed > 0 ? ` · ${plan.failed} failed` : ''}{plan.pending > 0 ? ` · ${plan.pending} unsent` : ''} / {plan.limit || SENDER_RECIPIENT_LIMIT} limit</span>
                    </div>
                  ))}
                </div>
              )}

              {selectedLog.last_error && (
                <div className="bulk-log-banner is-error">
                  <strong>Campaign error:</strong> {selectedLog.last_error}
                </div>
              )}
              {selectedLog.detailError && <div className="bulk-inline-error">{selectedLog.detailError}</div>}

              <div className="bulk-log-toolbar">
                <div className="bulk-log-filters" role="tablist" aria-label="Recipient status filter">
                  {[
                    ['all', `All ${recipients.length}`],
                    ['sent', `Sent ${listSent}`],
                    ['failed', `Failed ${listFailed}`],
                    ['pending', `Unsent / Pending ${listPending}`],
                  ].map(([key, label]) => (
                    <button key={key} type="button" role="tab" aria-selected={detailFilter === key}
                      className={`bulk-log-filter${detailFilter === key ? ' is-active' : ''}${key === 'failed' ? ' is-failed' : ''}`}
                      onClick={() => setDetailFilter(key)}>
                      {label}
                    </button>
                  ))}
                </div>
                <div className="bulk-log-tools">
                  {(statFailed > 0 || statPending > 0 || listFailed > 0) && selectedLog?.status !== 'processing' && selectedLog?.status !== 'queued' && (
                    <button type="button" className="bulk-log-export" onClick={retryFailed}
                      disabled={retrying || selectedLog?.loading}
                      title="Send again to failed recipients and assign/process pending recipients">
                      <Icon name="refresh" size={14} />
                      <span>{retrying ? 'Retrying...' : `Retry failed / pending (${Math.max(statFailed, listFailed) + statPending})`}</span>
                    </button>
                  )}
                  <label className="bulk-log-search">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" /></svg>
                    <input type="search" value={detailQuery} onChange={(e) => setDetailQuery(e.target.value)}
                      placeholder="Search email or reason..." aria-label="Search recipients" />
                  </label>
                  <button type="button" className="bulk-log-export" onClick={exportFiltered}
                    disabled={exporting || selectedLog.loading || visibleRecipients.length === 0}
                    title={`Export ${detailFilter === 'all' ? 'all' : detailFilter} recipients${detailQuery.trim() ? ' matching the search' : ''} as Excel`}>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" /></svg>
                    <span>{exporting ? 'Exporting...' : `Export (${visibleRecipients.length})`}</span>
                  </button>
                </div>
              </div>

              {selectedLog.loading ? (
                <div className="bulk-log-empty">Loading recipient details...</div>
              ) : recipients.length === 0 ? (
                <div className="bulk-log-empty">No recipient-level details were stored for this campaign.</div>
              ) : visibleRecipients.length === 0 ? (
                <div className="bulk-log-empty">No recipients match this filter.</div>
              ) : (
                <div className="bulk-log-list">
                  {visibleRecipients.map((r, i) => {
                    const status = r?.ok === true ? 'sent' : r?.ok === false ? 'failed' : 'pending'
                    const reason = r?.error || (status === 'failed' ? 'Unknown delivery error' : '')
                    return (
                      <div key={`${r?.email || 'row'}-${i}`} className={`bulk-log-rowitem is-${status}`}>
                        <div className="bulk-log-recipient">
                          <div className="bulk-log-email">{r?.email || '—'}</div>
                          {r?.name && <div className="bulk-log-name">{r.name}</div>}
                          {r?.sender_email && <div className="bulk-log-name">From {r.sender_email}</div>}
                        </div>
                        <span className={`bulk-log-pill is-${status}`}>
                          {status === 'sent' ? 'Sent' : status === 'failed' ? 'Failed' : 'Pending'}
                        </span>
                        {status === 'failed' && (
                          <div className="bulk-log-reason">
                            <strong>Reason:</strong> {reason}
                          </div>
                        )}
                        {status === 'pending' && (r?.error || selectedLog.last_error) && (
                          <div className="bulk-log-reason is-muted">
                            <strong>Not sent:</strong> {r?.error || selectedLog.last_error}
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  )
}

/* ------------------------------ Email Templates ------------------------------ */
function EmailTemplatesPanel({ onUse, onOpenBuilder, refreshKey, canManage = false }) {
  const me = getUser('ucs') || {}
  const myNames = [me.name, me.email, me.login_id]
    .map((value) => String(value ?? '').trim().toLowerCase())
    .filter(Boolean)
  const canEditTemplate = () => true
  const [templates, setTemplates] = useState([])
  const [companies, setCompanies] = useState([])
  const [ngos, setNgos] = useState([])
  const [filterCompanyId, setFilterCompanyId] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [form, setForm] = useState({ company_id: '', name: '', subject: '', body: '' })
  const [editingId, setEditingId] = useState(null)
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    setLoading(true); setError('')
    try {
      const data = await apiGet('/accounts/bulk-email/templates')
      setTemplates(Array.isArray(data?.templates) ? data.templates : [])
    } catch (e) { setError(e?.message || 'Could not load templates.') } finally { setLoading(false) }
  }, [])
  useEffect(() => { load() }, [load, refreshKey])
  useEffect(() => {
    apiGet('/social-settings/companies').then((d) => setCompanies(Array.isArray(d?.companies) ? d.companies : [])).catch(() => {})
    apiGet('/social-settings/ngos').then((d) => setNgos(Array.isArray(d?.ngos) ? d.ngos : [])).catch(() => {})
  }, [])

  const entityOptions = useMemo(() => ([
    ...companies.map((c) => ({ id: c.id, name: c.name, kind: 'company' })),
    ...ngos.map((n) => ({ id: n.id, name: n.name, code: n.code || '', kind: 'ngo' })),
  ]), [companies, ngos])
  const entityName = (id) => entityOptions.find((e) => String(e.id) === String(id))?.name || ''
  const visibleTemplates = useMemo(
    () => (filterCompanyId ? templates.filter((t) => String(t.company_id || '') === String(filterCompanyId)) : templates),
    [templates, filterCompanyId],
  )

  const resetForm = () => { setEditingId(null); setForm({ company_id: '', name: '', subject: '', body: '' }); setError('') }
  const editTemplate = async (t) => {
    setError('')
    try {
      const full = (!t.body || t.has_design || t.has_html)
        ? await apiGet(`/accounts/bulk-email/templates/${t.id}`)
        : t
      setEditingId(t.id)
      setForm({
        company_id: full.company_id || t.company_id || '',
        name: full.name || t.name || '',
        subject: full.subject || t.subject || '',
        body: full.body || t.body || '',
      })
    } catch (e) {
      setError(e?.message || 'Could not load the template for editing.')
    }
  }

  const save = async () => {
    const name = form.name.trim(); const subject = form.subject.trim(); const body = form.body
    if (!name) { setError('Template name is required.'); return }
    if (!subject) { setError('Template subject is required.'); return }
    if (!body.trim()) { setError('Template body is required.'); return }
    setSaving(true); setError('')
    try {
      const fd = new FormData()
      fd.append('company_id', form.company_id || '')
      fd.append('name', name); fd.append('subject', subject); fd.append('body', body)
      if (editingId) await apiForm(`/accounts/bulk-email/templates/${editingId}`, 'PUT', fd)
      else await apiForm('/accounts/bulk-email/templates', 'POST', fd)
      resetForm()
      await load()
      toast('success', editingId ? 'Template updated.' : 'Template saved.')
    } catch (e) { setError(e?.message || 'Could not save template.') } finally { setSaving(false) }
  }

  const remove = async (t) => {
    if (!window.confirm(`Delete template "${t.name}"?`)) return
    try { await apiDelete(`/accounts/bulk-email/templates/${t.id}`); await load(); toast('success', 'Template deleted.') }
    catch (e) { setError(e?.message || 'Could not delete template.') }
  }

  const renameTemplate = async (t) => {
    const next = window.prompt('Rename template', t.name)
    if (next == null) return
    const name = next.trim()
    if (!name || name === t.name) return
    try {
      const full = await apiGet(`/accounts/bulk-email/templates/${t.id}`)
      const fd = new FormData()
      fd.append('name', name)
      fd.append('subject', full.subject || '')
      fd.append('body', full.body || '')
      await apiForm(`/accounts/bulk-email/templates/${t.id}`, 'PUT', fd)
      await load()
      toast('success', 'Template renamed.')
    } catch (e) { setError(e?.message || 'Could not rename template.') }
  }

  const duplicateTemplate = async (t) => {
    try {
      const created = await apiPost(`/accounts/bulk-email/templates/${t.id}/duplicate`, {})
      await load()
      toast('success', `Template duplicated as "${created?.name || `${t.name} (Copy)`}".`)
    } catch (e) { setError(e?.message || 'Could not duplicate template.') }
  }

  const use = async (t) => {
    try {
      const full = t.has_design || t.has_html ? await apiGet(`/accounts/bulk-email/templates/${t.id}`) : t
      onUse(full)
    } catch (e) { setError(e?.message || 'Could not load the template.') }
  }

  return (
    <>
      <section className="bulk-card bulk-templates-card" aria-label="Add Email Template">
        <div className="bulk-email-section-head">
          <div>
            <h2>Add template</h2>
            <p>Create a quick plain-text template or jump into the visual Email Builder.</p>
          </div>
          <button type="button" className="bulk-pill-btn" onClick={() => onOpenBuilder(editingId ? String(editingId) : null)}>
            <Icon name="edit" size={15} /> {editingId ? 'Open in Builder' : 'Open builder'}
          </button>
        </div>
        {error && <div className="bulk-inline-error">{error}</div>}
        <label className="bulk-field">
          <span>COMPANY / NGO</span>
          <select className="bulk-input bulk-select" value={form.company_id} onChange={(e) => setForm((f) => ({ ...f, company_id: e.target.value }))}>
            <option value="">No company / NGO</option>
            {companies.length > 0 && (
              <optgroup label="Companies">
                {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </optgroup>
            )}
            {ngos.length > 0 && (
              <optgroup label="NGOs">
                {ngos.map((n) => <option key={n.id} value={n.id}>{n.name}{n.code ? ` (${n.code})` : ''}</option>)}
              </optgroup>
            )}
          </select>
        </label>
        <div className="bulk-template-form-grid">
          <label className="bulk-field">
            <span>TEMPLATE NAME</span>
            <input className="bulk-input" placeholder="e.g. Monthly update" value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
          </label>
          <label className="bulk-field">
            <span>SUBJECT</span>
            <input className="bulk-input" placeholder="e.g. A quick thank you from Being Sevak" value={form.subject} onChange={(e) => setForm((f) => ({ ...f, subject: e.target.value }))} />
          </label>
        </div>
        <label className="bulk-field">
          <span>BODY</span>
          <textarea className="bulk-input bulk-textarea" rows={4} placeholder="Hi {{name}}, ..." value={form.body} onChange={(e) => setForm((f) => ({ ...f, body: e.target.value }))} />
        </label>
        <div className="bulk-template-form-foot">
          {editingId && <button type="button" className="bulk-btn-soft" onClick={resetForm}>Cancel edit</button>}
          {editingId && <button type="button" className="bulk-btn-soft" onClick={() => onOpenBuilder(String(editingId))}>Edit in Builder</button>}
          <button type="button" className="bulk-btn-primary" onClick={save} disabled={saving}><Icon name="save" size={16} /> {saving ? 'Saving…' : editingId ? 'Update template' : 'Save template'}</button>
        </div>
      </section>

      <section className="bulk-card bulk-templates-card" aria-label="Saved Email Templates">
        <div className="bulk-email-section-head">
          <div>
            <h2>Saved templates</h2>
            <p>{visibleTemplates.length} template{visibleTemplates.length === 1 ? '' : 's'} available{filterCompanyId ? ` for ${entityName(filterCompanyId)}` : ''} — anyone on the team can create, edit, update or delete templates</p>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
            <select className="bulk-input bulk-select" style={{ minWidth: 210 }} value={filterCompanyId} onChange={(e) => setFilterCompanyId(e.target.value)} aria-label="Filter templates by company or NGO">
              <option value="">All companies &amp; NGOs</option>
              {companies.length > 0 && (
                <optgroup label="Companies">
                  {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </optgroup>
              )}
              {ngos.length > 0 && (
                <optgroup label="NGOs">
                  {ngos.map((n) => <option key={n.id} value={n.id}>{n.name}{n.code ? ` (${n.code})` : ''}</option>)}
                </optgroup>
              )}
            </select>
            <button type="button" className="bulk-btn-soft" onClick={load} disabled={loading}><Icon name="refresh" size={14} /> Refresh</button>
          </div>
        </div>
        <div className="bulk-table-scroll">
          <table className="bulk-clean-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Company / NGO</th>
                <th>Subject</th>
                <th>Type</th>
                <th>Attachments</th>
                <th>Updated</th>
                <th className="right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading && <tr><td colSpan={7} className="bulk-table-empty">Loading templates…</td></tr>}
              {!loading && visibleTemplates.length === 0 && <tr><td colSpan={7} className="bulk-table-empty">{filterCompanyId ? 'No templates for this company / NGO yet.' : 'No templates yet.'}</td></tr>}
              {!loading && visibleTemplates.map((t) => {
                const attachmentLabel = (t.attachment_count || (t.has_attachment ? 1 : 0)) > 0
                  ? `${t.attachment_count || 1} file${(t.attachment_count || 1) === 1 ? '' : 's'}` : '-'
                return (
                  <tr key={t.id}>
                    <td className="bulk-ct-strong">{t.name}</td>
                    <td className="bulk-ct-soft">{entityName(t.company_id) || '—'}</td>
                    <td>{t.subject || '—'}</td>
                    <td><span className={`bulk-soft-pill${t.has_design ? ' is-primary' : ''}`}>{t.has_design ? 'Builder' : 'Simple'}</span></td>
                    <td className="bulk-ct-soft">{attachmentLabel}</td>
                    <td className="bulk-ct-soft">{fmtTemplateDate(t.updated_at)}</td>
                    <td className="right">
                      <div className="bulk-template-actions">
                        <button type="button" className="bulk-mini-btn is-primary" onClick={() => use(t)}>Use</button>
                        {canEditTemplate(t) && (
                          <>
                            <button type="button" className="bulk-mini-btn" onClick={() => editTemplate(t)} title="Edit name, subject and body">Edit</button>
                            <button type="button" className="bulk-mini-btn" onClick={() => renameTemplate(t)} title="Rename this template">Rename</button>
                            <button type="button" className="bulk-mini-btn" onClick={() => duplicateTemplate(t)} title="Duplicate this template">Duplicate</button>
                            <button type="button" className="bulk-mini-btn" onClick={() => onOpenBuilder(String(t.id))} title="Edit this template in Email Builder">Builder</button>
                            <button type="button" className="bulk-mini-btn is-danger" onClick={() => remove(t)}>Delete</button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>
    </>
  )
}

/* ------------------------------ Email Template Library ------------------------------ */
function EmailTemplateLibrary({ refreshKey, activeId, canManage, onEdit, onNew, onUse }) {
  const me = getUser('ucs') || {}
  const myNames = [me.name, me.email, me.login_id]
    .map((value) => String(value ?? '').trim().toLowerCase())
    .filter(Boolean)
  const canEditTemplate = () => true
  const [templates, setTemplates] = useState([])
  const [companies, setCompanies] = useState([])
  const [ngos, setNgos] = useState([])
  const [query, setQuery] = useState('')
  const [companyFilter, setCompanyFilter] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const data = await apiGet('/accounts/bulk-email/templates')
      setTemplates(Array.isArray(data?.templates) ? data.templates : [])
    } catch (e) {
      setError(e?.message || 'Could not load templates.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load, refreshKey])
  useEffect(() => {
    apiGet('/social-settings/companies').then((d) => setCompanies(Array.isArray(d?.companies) ? d.companies : [])).catch(() => {})
    apiGet('/social-settings/ngos').then((d) => setNgos(Array.isArray(d?.ngos) ? d.ngos : [])).catch(() => {})
  }, [])

  const entityOptions = useMemo(() => ([
    ...companies.map((c) => ({ id: c.id, name: c.name })),
    ...ngos.map((n) => ({ id: n.id, name: n.name })),
  ]), [companies, ngos])
  const entityName = (id) => entityOptions.find((e) => String(e.id) === String(id))?.name || ''

  const visibleTemplates = useMemo(() => {
    const q = query.trim().toLowerCase()
    return templates.filter((t) => {
      if (companyFilter && String(t.company_id || '') !== String(companyFilter)) return false
      if (!q) return true
      return `${t.name || ''} ${t.subject || ''} ${entityName(t.company_id)}`.toLowerCase().includes(q)
    })
  }, [templates, query, companyFilter, entityOptions])

  const remove = async (template) => {
    if (!window.confirm(`Delete template "${template.name}"?`)) return
    try {
      await apiDelete(`/accounts/bulk-email/templates/${template.id}`)
      await load()
      toast('success', 'Template deleted.')
    } catch (e) { setError(e?.message || 'Could not delete the template.') }
  }

  const renameTemplate = async (template) => {
    const next = window.prompt('Rename template', template.name)
    if (next == null) return
    const name = next.trim()
    if (!name || name === template.name) return
    try {
      const full = await apiGet(`/accounts/bulk-email/templates/${template.id}`)
      const fd = new FormData()
      fd.append('name', name)
      fd.append('subject', full.subject || '')
      fd.append('body', full.body || '')
      await apiForm(`/accounts/bulk-email/templates/${template.id}`, 'PUT', fd)
      await load()
      toast('success', 'Template renamed.')
    } catch (e) { setError(e?.message || 'Could not rename the template.') }
  }

  const duplicateTemplate = async (template) => {
    try {
      const created = await apiPost(`/accounts/bulk-email/templates/${template.id}/duplicate`, {})
      await load()
      toast('success', `Template duplicated as "${created?.name || `${template.name} (Copy)`}".`)
    } catch (e) { setError(e?.message || 'Could not duplicate the template.') }
  }

  const use = async (template) => {
    try {
      const full = template.has_design || template.has_html
        ? await apiGet(`/accounts/bulk-email/templates/${template.id}`)
        : template
      onUse?.(full)
    } catch (e) { setError(e?.message || 'Could not load the template.') }
  }

  return (
    <section className="bulk-card bulk-tpl-library" aria-label="Saved Email Templates">
      <div className="bulk-tpl-library-head">
        <div className="bulk-tpl-library-title">
          <h2>Saved templates</h2>
          <p>{visibleTemplates.length} template{visibleTemplates.length === 1 ? '' : 's'} available — pick one to edit in the builder</p>
        </div>
        <div className="bulk-tpl-library-tools">
          <label className="bulk-tpl-library-search">
            <Icon name="search" size={14} />
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search templates..." aria-label="Search templates" />
          </label>
          <select className="bulk-input bulk-select" value={companyFilter} onChange={(e) => setCompanyFilter(e.target.value)} aria-label="Filter templates by company or NGO">
            <option value="">All companies &amp; NGOs</option>
            {companies.length > 0 && (
              <optgroup label="Companies">
                {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </optgroup>
            )}
            {ngos.length > 0 && (
              <optgroup label="NGOs">
                {ngos.map((n) => <option key={n.id} value={n.id}>{n.name}{n.code ? ` (${n.code})` : ''}</option>)}
              </optgroup>
            )}
          </select>
          <button type="button" className="bulk-btn-soft" onClick={load} disabled={loading}><Icon name="refresh" size={14} /> Refresh</button>
          <button type="button" className="bulk-btn-primary" onClick={onNew}><Icon name="add" size={15} /> New template</button>
        </div>
      </div>
      {error && <div className="bulk-inline-error">{error}</div>}
      {loading ? (
        <div className="bulk-tpl-library-empty">Loading templates...</div>
      ) : visibleTemplates.length === 0 ? (
        <div className="bulk-tpl-library-empty">{templates.length === 0 ? 'No templates yet. Create your first one in the builder below.' : 'No templates match this filter.'}</div>
      ) : (
        <div className="bulk-table-scroll">
          <table className="bulk-clean-table bulk-tpl-table">
            <thead>
              <tr>
                <th>Template</th>
                <th>Company / NGO</th>
                <th className="right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {visibleTemplates.map((t) => {
                const active = activeId && String(t.id) === String(activeId)
                const editable = canEditTemplate(t)
                return (
                  <tr key={t.id} className={active ? 'is-active' : ''}>
                    <td>
                      <div className="bulk-tpl-namecell">
                        <span className="bulk-tpl-item-ico"><Icon name="template" size={16} /></span>
                        <div>
                          <strong title={t.name}>{t.name}</strong>
                          <span title={t.subject || ''}>{t.subject || 'No subject'}</span>
                        </div>
                      </div>
                    </td>
                    <td className="bulk-ct-soft">{entityName(t.company_id) || 'No company / NGO'}</td>
                    <td className="right">
                      <div className="bulk-template-actions">
                        <button type="button" className="bulk-mini-btn is-primary" onClick={() => onEdit(t.id)}>Edit</button>
                        <button type="button" className="bulk-mini-btn" onClick={() => renameTemplate(t)}>Rename</button>
                        <button type="button" className="bulk-mini-btn" onClick={() => duplicateTemplate(t)}>Duplicate</button>
                        <button type="button" className="bulk-mini-btn" onClick={() => use(t)}>Use</button>
                        {editable && (
                          <button type="button" className="bulk-mini-btn is-danger" onClick={() => remove(t)}>Delete</button>
                        )}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

/* ------------------------------ Email Builder ------------------------------ */
function EmailBuilderPanel({ builderTemplateId, onCancel, onSaved, resetKey = 0 }) {
  return (
    <div className="bulk-card bulk-builder-card" id="bulk-email-builder">
      <EmailBuilder
        key={`${builderTemplateId || 'new'}-${resetKey}`}
        templateId={builderTemplateId}
        onCancel={onCancel}
        onSaved={onSaved}
      />
    </div>
  )
}

/* ------------------------------ Mailbox ------------------------------ */
function EmailMailboxPanel() {
  const [senders, setSenders] = useState([])
  const [companies, setCompanies] = useState([])
  const [ngos, setNgos] = useState([])
  const [companyFilter, setCompanyFilter] = useState('')
  const [mailbox, setMailbox] = useState('')
  const [folder, setFolder] = useState('INBOX')
  const [messages, setMessages] = useState([])
  const [total, setTotal] = useState(0)
  const [inboxTotal, setInboxTotal] = useState(0)
  const [sentTotal, setSentTotal] = useState(0)
  const [failedTotal, setFailedTotal] = useState(0)
  const [unread, setUnread] = useState(0)
  const [failedUnread, setFailedUnread] = useState(0)
  const [starredTotal, setStarredTotal] = useState(0)
  const [importantTotal, setImportantTotal] = useState(0)
  const [scheduledTotal, setScheduledTotal] = useState(0)
  const [allTotal, setAllTotal] = useState(0)
  const [spamTotal, setSpamTotal] = useState(0)
  const [binTotal, setBinTotal] = useState(0)
  const [category, setCategory] = useState('all')
  const [categoryCounts, setCategoryCounts] = useState(EMPTY_MAILBOX_CATEGORY_COUNTS)
  const [categoryUnread, setCategoryUnread] = useState(EMPTY_MAILBOX_CATEGORY_COUNTS)
  const [labelId, setLabelId] = useState(null)
  const [labelName, setLabelName] = useState('')
  const [labels, setLabels] = useState([])
  const [labelsModalOpen, setLabelsModalOpen] = useState(false)
  const [labelsBusy, setLabelsBusy] = useState(false)
  const [subsOpen, setSubsOpen] = useState(false)
  const [subsData, setSubsData] = useState({ senders: [], muted: [] })
  const [subsLoading, setSubsLoading] = useState(false)
  const [subsBusy, setSubsBusy] = useState('')
  const [composeScheduledAt, setComposeScheduledAt] = useState('')
  const [readFilter, setReadFilter] = useState('all')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [selectedIds, setSelectedIds] = useState(new Set())
  const [detail, setDetail] = useState(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [downloadingAttachment, setDownloadingAttachment] = useState(-1)
  const [composeOpen, setComposeOpen] = useState(false)
  const [compose, setCompose] = useState({ to: '', cc: '', subject: '', text: '' })
  const [composeSending, setComposeSending] = useState(false)
  const [composeError, setComposeError] = useState('')
  const [syncing, setSyncing] = useState(false)
  const [replyOpen, setReplyOpen] = useState(false)
  const [replyTo, setReplyTo] = useState('')
  const [replyText, setReplyText] = useState('')
  const [replySending, setReplySending] = useState(false)
  const [replyError, setReplyError] = useState('')
  const [actionBusy, setActionBusy] = useState(false)
  const PAGE_SIZE = 50

  useEffect(() => {
    apiGet('/accounts/bulk-email/senders').then((data) => {
      const rawList = Array.isArray(data?.senders) ? data.senders : Array.isArray(data) ? data : []
      // Disabled mailboxes stay hidden from Mailbox, same as Bulk Email.
      const list = rawList.filter((sender) => sender && sender.is_active !== false)
      setSenders(list)
      setMailbox((prev) => (list.some((s) => s.email === prev) ? prev : (list[0]?.email || '')))
    }).catch(() => {})
    apiGet('/social-settings/companies').then((data) => {
      setCompanies(Array.isArray(data?.companies) ? data.companies : [])
    }).catch(() => {})
    apiGet('/social-settings/ngos').then((data) => {
      setNgos(Array.isArray(data?.ngos) ? data.ngos : [])
    }).catch(() => {})
  }, [])

  const filteredSenders = companyFilter
    ? senders.filter((s) => String(s.company_id || '') === String(companyFilter))
    : senders

  const applyCompanyFilter = (next) => {
    setCompanyFilter(next)
    setPage(1)
    setDetail(null)
    setSelectedIds(new Set())
    const eligible = next
      ? senders.filter((s) => String(s.company_id || '') === String(next))
      : senders
    if (!eligible.some((s) => s.email === mailbox)) {
      const nextEmail = eligible[0]?.email || ''
      setMailbox(nextEmail)
      if (!nextEmail) {
        setMessages([])
        setTotal(0)
        setInboxTotal(0)
        setSentTotal(0)
        setFailedTotal(0)
        setUnread(0)
        setFailedUnread(0)
      }
    }
    setReadFilter('all')
    setCategory('all')
    setFolder('INBOX')
    setLabelId(null)
    setLabelName('')
  }

  const loadLabels = useCallback(async () => {
    if (!mailbox) { setLabels([]); return }
    try {
      const data = await apiGet(`/accounts/bulk-email/mailbox/labels?email=${encodeURIComponent(mailbox)}`)
      setLabels(Array.isArray(data?.labels) ? data.labels : [])
    } catch {
      setLabels([])
    }
  }, [mailbox])

  useEffect(() => { loadLabels() }, [loadLabels])

  const loadMessages = useCallback(async ({ silent = false } = {}) => {
    if (!mailbox) return
    if (!silent) setLoading(true)
    setError('')
    try {
      const params = new URLSearchParams({ email: mailbox, folder, page: String(page), limit: String(PAGE_SIZE) })
      if (search.trim()) params.set('search', search.trim())
      if (folder === 'INBOX' && category) params.set('category', category)
      if (folder === 'Label' && labelId) params.set('labelId', String(labelId))
      if (readFilter === 'unread') params.set('unread', '1')
      if (readFilter === 'read') params.set('read', '1')
      const data = await apiGet(`/accounts/bulk-email/mailbox/messages?${params.toString()}`)
      setMessages(Array.isArray(data?.messages) ? data.messages : [])
      setTotal(Number(data?.total) || 0)
      setInboxTotal(Number(data?.inbox_total) || 0)
      setSentTotal(Number(data?.sent_total) || 0)
      setFailedTotal(Number(data?.failed_total) || 0)
      setUnread(Number(data?.unread) || 0)
      setFailedUnread(Number(data?.failed_unread) || 0)
      setStarredTotal(Number(data?.starred_total) || 0)
      setImportantTotal(Number(data?.important_total) || 0)
      setScheduledTotal(Number(data?.scheduled_total) || 0)
      setAllTotal(Number(data?.all_total) || 0)
      setSpamTotal(Number(data?.spam_total) || 0)
      setBinTotal(Number(data?.bin_total) || 0)
      setLabelName(data?.label_name || '')
      setCategoryCounts(data?.category_counts ? { ...EMPTY_MAILBOX_CATEGORY_COUNTS, ...data.category_counts } : EMPTY_MAILBOX_CATEGORY_COUNTS)
      setCategoryUnread(data?.category_unread ? { ...EMPTY_MAILBOX_CATEGORY_COUNTS, ...data.category_unread } : EMPTY_MAILBOX_CATEGORY_COUNTS)
      if (data?.last_error) setError(data.last_error)
    } catch (e) {
      setError(e?.message || 'Could not load the mailbox.')
      setMessages([])
    } finally { if (!silent) setLoading(false) }
  }, [mailbox, folder, search, page, readFilter, category, labelId])

  useEffect(() => {
    if (!mailbox) return undefined
    const timer = setTimeout(() => { loadMessages() }, search.trim() ? 350 : 0)
    return () => clearTimeout(timer)
  }, [loadMessages, search, mailbox])

  const syncMailbox = async () => {
    if (!mailbox) return
    setSyncing(true)
    try {
      await apiPost('/accounts/bulk-email/mailbox/sync', { email: mailbox }, 120000)
      await loadMessages({ silent: true })
    } catch (e) { setError(e?.message || 'Could not sync mailbox.') } finally { setSyncing(false) }
  }

  const openFolder = (next) => {
    setFolder(next)
    setLabelId(null)
    setCategory('all')
    setPage(1)
    setReadFilter('all')
    setDetail(null)
    setSelectedIds(new Set())
  }

  const createLabel = async (name) => {
    setLabelsBusy(true)
    try {
      await apiPost('/accounts/bulk-email/mailbox/labels', { email: mailbox, name })
      toast('success', `Label "${name}" created.`)
      await loadLabels()
    } catch (e) {
      toast('error', e?.message || 'Could not create label.')
    } finally { setLabelsBusy(false) }
  }

  const renameLabel = async (id, name) => {
    setLabelsBusy(true)
    try {
      await apiPut(`/accounts/bulk-email/mailbox/labels/${id}`, { name })
      toast('success', 'Label renamed.')
      await loadLabels()
    } catch (e) {
      toast('error', e?.message || 'Could not rename label.')
    } finally { setLabelsBusy(false) }
  }

  const deleteLabel = async (label) => {
    if (!window.confirm(`Delete label "${label.name}"? Mail stays in the mailbox.`)) return
    setLabelsBusy(true)
    try {
      await apiDelete(`/accounts/bulk-email/mailbox/labels/${label.id}`)
      toast('success', 'Label deleted.')
      if (folder === 'Label' && String(labelId) === String(label.id)) openFolder('INBOX')
      await loadLabels()
    } catch (e) {
      toast('error', e?.message || 'Could not delete label.')
    } finally { setLabelsBusy(false) }
  }

  const loadSubscriptions = useCallback(async () => {
    if (!mailbox) return
    setSubsLoading(true)
    try {
      const data = await apiGet(`/accounts/bulk-email/mailbox/subscriptions?email=${encodeURIComponent(mailbox)}`)
      setSubsData({
        senders: Array.isArray(data?.senders) ? data.senders : [],
        muted: Array.isArray(data?.muted) ? data.muted : [],
      })
    } catch (e) {
      toast('error', e?.message || 'Could not load subscriptions.')
    } finally { setSubsLoading(false) }
  }, [mailbox])

  const openSubscriptions = () => {
    setSubsOpen(true)
    loadSubscriptions()
  }

  const muteSender = async (senderEmail) => {
    if (!senderEmail) return
    setSubsBusy(senderEmail)
    try {
      await apiPost('/accounts/bulk-email/mailbox/subscriptions/mute', { email: mailbox, sender_email: senderEmail })
      toast('success', `${senderEmail} unsubscribed — future mail goes to Spam.`)
      await Promise.all([loadSubscriptions(), loadMessages({ silent: true })])
    } catch (e) {
      toast('error', e?.message || 'Could not unsubscribe this sender.')
    } finally { setSubsBusy('') }
  }

  const assignDetailLabels = async (nextLabelIds) => {
    if (!detail?.id) return
    try {
      const res = await apiPost(`/accounts/bulk-email/mailbox/messages/${detail.id}/labels`, { label_ids: nextLabelIds })
      setDetail((prev) => (prev ? { ...prev, labels: Array.isArray(res?.labels) ? res.labels : [] } : prev))
      await Promise.all([loadLabels(), loadMessages({ silent: true })])
    } catch (e) {
      toast('error', e?.message || 'Could not update labels.')
    }
  }

  const openMessage = async (row) => {
    setDetail({ ...row, loading: true })
    setDetailLoading(true)
    setReplyOpen(false); setReplyTo(row.from_email || ''); setReplyText(''); setReplyError('')
    try {
      const data = await apiGet(`/accounts/bulk-email/mailbox/messages/${row.id}`)
      const full = data?.message || data || {}
      setDetail({ ...row, ...full })
      if (full.from_email) setReplyTo(full.from_email)
      if (!row.is_read) {
        apiPost(`/accounts/bulk-email/mailbox/messages/${row.id}/read`, { read: true })
          .then(() => {
            setMessages((prev) => prev.map((m) => (m.id === row.id ? { ...m, is_read: true } : m)))
            if (folder === 'INBOX') setUnread((n) => Math.max(0, n - 1))
            if (folder === 'Failed') setFailedUnread((n) => Math.max(0, n - 1))
            if (readFilter === 'unread') loadMessages({ silent: true })
          })
          .catch(() => {})
      }
    } catch (e) { setDetail({ ...row, error: e?.message || 'Could not load this message.' }) }
    finally { setDetailLoading(false) }
  }

  const runDetailAction = async (action) => {
    if (!detail?.id || actionBusy) return
    setActionBusy(true)
    setError('')
    try {
      await apiPost('/accounts/bulk-email/mailbox/messages/bulk', { ids: [detail.id], action })
      if (action === 'unread' || action === 'read') {
        const read = action === 'read'
        setDetail((prev) => prev ? { ...prev, is_read: read } : prev)
        setMessages((prev) => prev.map((m) => (m.id === detail.id ? { ...m, is_read: read } : m)))
        if (folder === 'INBOX') setUnread((n) => Math.max(0, n + (read ? -1 : 1)))
        if (folder === 'Failed') setFailedUnread((n) => Math.max(0, n + (read ? -1 : 1)))
        if (!read) setDetail(null)
        await loadMessages({ silent: true })
      } else if (action === 'star' || action === 'unstar') {
        const starred = action === 'star'
        setDetail((prev) => prev ? { ...prev, is_starred: starred } : prev)
        setMessages((prev) => prev.map((m) => (m.id === detail.id ? { ...m, is_starred: starred } : m)))
      } else if (action === 'important' || action === 'unimportant') {
        const important = action === 'important'
        setDetail((prev) => prev ? { ...prev, is_important: important } : prev)
        setMessages((prev) => prev.map((m) => (m.id === detail.id ? { ...m, is_important: important } : m)))
        await loadMessages({ silent: true })
      } else if (['spam', 'notspam', 'delete', 'restore', 'delete_forever'].includes(action)) {
        const messagesByAction = {
          spam: 'Moved to Spam.',
          notspam: 'Moved back to Inbox.',
          delete: 'Moved to Bin.',
          restore: 'Restored from Bin.',
          delete_forever: 'Deleted forever.',
        }
        toast('success', messagesByAction[action] || 'Updated.')
        setDetail(null)
        setSelectedIds(new Set())
        await Promise.all([loadMessages({ silent: true }), loadLabels()])
      }
    } catch (e) {
      setError(e?.message || 'Could not update this message.')
    } finally { setActionBusy(false) }
  }

  const sendReply = async () => {
    if (!detail?.id || replySending) return
    if (!replyText.trim()) { setReplyError('Write a reply before sending.'); return }
    setReplySending(true); setReplyError('')
    try {
      const fd = new FormData()
      if (replyTo.trim()) fd.append('to', replyTo.trim())
      fd.append('text', replyText.trim())
      await apiForm(`/accounts/bulk-email/mailbox/messages/${detail.id}/reply`, 'POST', fd)
      toast('success', 'Reply sent.')
      setReplyOpen(false); setReplyText('')
      await loadMessages({ silent: true })
    } catch (e) {
      setReplyError(e?.message || 'Could not send reply.')
    } finally { setReplySending(false) }
  }

  const downloadMailAttachment = async (attachment, index, messageId = detail?.id) => {
    if (!messageId || downloadingAttachment !== -1) return
    setDownloadingAttachment(index)
    setError('')
    try {
      const blob = await apiGetBlob(`/accounts/bulk-email/mailbox/messages/${messageId}/attachments/${index}`)
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = attachment?.filename || `attachment-${index + 1}`
      document.body.appendChild(link)
      link.click()
      link.remove()
      setTimeout(() => URL.revokeObjectURL(url), 4000)
    } catch (e) {
      setError(e?.message || 'Could not download this attachment.')
    } finally {
      setDownloadingAttachment(-1)
    }
  }

  const sendCompose = async (schedule = false) => {
    if (!mailbox) { setComposeError('Select a mailbox first.'); return }
    if (!compose.to.trim()) { setComposeError('To address is required.'); return }
    if (!compose.subject.trim()) { setComposeError('Subject is required.'); return }
    if (!compose.text.trim()) { setComposeError('Message is required.'); return }
    let scheduledIso = ''
    if (schedule) {
      if (!composeScheduledAt) { setComposeError('Pick a date and time to schedule this email.'); return }
      const when = new Date(composeScheduledAt)
      if (Number.isNaN(when.getTime()) || when.getTime() <= Date.now()) {
        setComposeError('Pick a future date and time.')
        return
      }
      scheduledIso = when.toISOString()
    }
    setComposeSending(true); setComposeError('')
    try {
      const fd = new FormData()
      fd.append('email', mailbox); fd.append('to', compose.to.trim()); fd.append('cc', compose.cc.trim()); fd.append('subject', compose.subject.trim()); fd.append('text', compose.text)
      if (scheduledIso) fd.append('scheduled_at', scheduledIso)
      await apiForm('/accounts/bulk-email/mailbox/compose', 'POST', fd)
      toast('success', scheduledIso ? 'Email scheduled.' : 'Email sent.')
      setComposeOpen(false); setCompose({ to: '', cc: '', subject: '', text: '' }); setComposeScheduledAt('')
      await loadMessages({ silent: true })
    } catch (e) { setComposeError(e?.message || 'Could not send email.') } finally { setComposeSending(false) }
  }

  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const startRow = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1
  const endRow = Math.min(total, page * PAGE_SIZE)
  const allChecked = messages.length > 0 && selectedIds.size === messages.length
  const senderLabel = (row) => row.from_name || row.from_email || row.from || 'Unknown'
  const activeCategoryTotal = folder === 'INBOX' ? (category === 'all' ? inboxTotal : Number(categoryCounts[category] || 0)) : 0
  const activeCategoryUnread = folder === 'INBOX' ? (category === 'all' ? unread : Number(categoryUnread[category] || 0)) : 0
  const folderRead = folder === 'Sent' ? sentTotal : folder === 'Failed' ? Math.max(0, failedTotal - failedUnread) : Math.max(0, activeCategoryTotal - activeCategoryUnread)
  const folderUnread = folder === 'Sent' ? 0 : folder === 'Failed' ? failedUnread : activeCategoryUnread
  const folderAll = folderRead + folderUnread
  const activeFolderLabel = folder === 'Sent' ? 'Sent' : folder === 'Failed' ? 'Failed' : folder === 'INBOX' ? 'Inbox' : folder === 'Label' ? (labelName || 'Label') : folder === 'All' ? 'All Mail' : folder
  const detailFolderLabel = folder === 'Sent' ? 'Sent' : folder === 'Failed' ? 'Failed' : folder === 'INBOX' ? 'Inbox' : (labelName && folder === 'Label' ? labelName : activeFolderLabel)
  const savedDetailLabelIds = (detail?.labels || []).map((l) => l.id)

  return (
    <section className="bulk-card bulk-mailbox-card" aria-label="Mailbox Workspace">
      <div className="bulk-mailbox-top">
        <div className="bulk-mailbox-top-left">
          <input type="checkbox" aria-label="Select all mail" checked={allChecked} onChange={(e) => setSelectedIds(e.target.checked ? new Set(messages.map((m) => m.id)) : new Set())} />
          <button type="button" className="bulk-icon-btn" onClick={syncMailbox} disabled={syncing || !mailbox} aria-label="Refresh mailbox" title="Sync mailbox"><Icon name="refresh" size={16} /></button>
          <input className="bulk-input bulk-mailbox-search" type="search" placeholder="Search mail" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1) }} />
        </div>
        <div className="bulk-mailbox-top-right">
          <select
            className="bulk-input bulk-select bulk-mailbox-account"
            value={companyFilter}
            onChange={(e) => applyCompanyFilter(e.target.value)}
            aria-label="Filter mailboxes by company or NGO"
          >
            <option value="">All companies</option>
            {companies.length > 0 && (
              <optgroup label="Companies">
                {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </optgroup>
            )}
            {ngos.length > 0 && (
              <optgroup label="NGOs">
                {ngos.map((n) => <option key={n.id} value={n.id}>{n.name}{n.code ? ` (${n.code})` : ''}</option>)}
              </optgroup>
            )}
          </select>
          <select className="bulk-input bulk-select bulk-mailbox-account" value={mailbox} onChange={(e) => { setMailbox(e.target.value); openFolder('INBOX') }}>
            {filteredSenders.length === 0 && <option value="">{companyFilter ? 'No sender for this company' : 'No sender configured'}</option>}
            {filteredSenders.map((s) => <option key={s.id} value={s.email}>{s.email}</option>)}
          </select>
          <span className="bulk-mailbox-range">{total === 0 ? '0' : `${startRow}–${endRow}`} of {total}</span>
          <div className="bulk-mailbox-pager">
            <button type="button" className="bulk-icon-btn" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page <= 1} aria-label="Previous page">‹</button>
            <button type="button" className="bulk-icon-btn" onClick={() => setPage((p) => Math.min(pageCount, p + 1))} disabled={page >= pageCount} aria-label="Next page">›</button>
          </div>
        </div>
      </div>
      {error && <div className="bulk-inline-error bulk-mailbox-error">{error}</div>}
      <div className="bulk-mailbox-grid">
        <aside className="bulk-mailbox-side">
          <button type="button" className="bulk-btn-primary bulk-mailbox-compose" onClick={() => { setComposeOpen(true); setComposeError(''); setComposeScheduledAt('') }}><Icon name="edit" size={15} /> Compose</button>
          <span className="bulk-mailbox-side-label">MAILBOX</span>
          <button type="button" className={`bulk-mailbox-folder${folder === 'INBOX' && category === 'all' ? ' is-active' : ''}`} onClick={() => openFolder('INBOX')}>
            <span>Inbox</span><span className="bulk-mailbox-folder-counts"><strong>{inboxTotal}</strong>{unread > 0 && <em className="is-unread">{unread} unread</em>}</span>
          </button>
          <button type="button" className={`bulk-mailbox-folder${folder === 'Starred' ? ' is-active' : ''}`} onClick={() => openFolder('Starred')}>
            <span>Starred</span><em>{starredTotal}</em>
          </button>
          <button type="button" className={`bulk-mailbox-folder${folder === 'Important' ? ' is-active' : ''}`} onClick={() => openFolder('Important')}>
            <span>Important</span><em>{importantTotal}</em>
          </button>
          <button type="button" className={`bulk-mailbox-folder${folder === 'Scheduled' ? ' is-active' : ''}`} onClick={() => openFolder('Scheduled')}>
            <span>Scheduled</span><em>{scheduledTotal}</em>
          </button>
          <button type="button" className={`bulk-mailbox-folder${folder === 'Sent' ? ' is-active' : ''}`} onClick={() => openFolder('Sent')}>
            <span>Sent</span><em>{sentTotal}</em>
          </button>
          <button type="button" className={`bulk-mailbox-folder${folder === 'Failed' ? ' is-active' : ''}`} onClick={() => openFolder('Failed')}>
            <span>Failed</span><span className="bulk-mailbox-folder-counts"><strong>{failedTotal}</strong>{failedUnread > 0 && <em className="is-unread">{failedUnread} unread</em>}</span>
          </button>
          <button type="button" className={`bulk-mailbox-folder${folder === 'All' ? ' is-active' : ''}`} onClick={() => openFolder('All')}>
            <span>All Mail</span><em>{allTotal}</em>
          </button>
          <button type="button" className={`bulk-mailbox-folder${folder === 'Spam' ? ' is-active' : ''}`} onClick={() => openFolder('Spam')}>
            <span>Spam</span><em>{spamTotal}</em>
          </button>
          <button type="button" className={`bulk-mailbox-folder${folder === 'Bin' ? ' is-active' : ''}`} onClick={() => openFolder('Bin')}>
            <span>Bin</span><em>{binTotal}</em>
          </button>
          <span className="bulk-mailbox-side-label">CATEGORIES</span>
          {MAILBOX_CATEGORIES.map((tab) => (
            <button
              key={tab.id}
              type="button"
              className={`bulk-mailbox-folder bulk-mailbox-category${folder === 'INBOX' && category === tab.id ? ' is-active' : ''}`}
              onClick={() => { setFolder('INBOX'); setLabelId(null); setCategory(tab.id); setPage(1); setReadFilter('all'); setDetail(null); setSelectedIds(new Set()) }}
            >
              <span>{tab.label}</span>
              <em>{Number(categoryCounts[tab.id] || 0).toLocaleString('en-IN')}</em>
            </button>
          ))}
          <span className="bulk-mailbox-side-label is-row">
            <span>LABELS</span>
            <button type="button" className="bulk-mailbox-side-add" title="Create new label" aria-label="Create new label" onClick={() => setLabelsModalOpen(true)}>+</button>
          </span>
          {labels.map((label) => (
            <button
              key={label.id}
              type="button"
              className={`bulk-mailbox-folder bulk-mailbox-label-item${folder === 'Label' && String(labelId) === String(label.id) ? ' is-active' : ''}`}
              onClick={() => { setFolder('Label'); setLabelId(label.id); setCategory('all'); setPage(1); setReadFilter('all'); setDetail(null); setSelectedIds(new Set()) }}
            >
              <span className="bulk-mailbox-label-dot" />
              <span>{label.name}</span>
              <em>{Number(label.total || 0).toLocaleString('en-IN')}</em>
            </button>
          ))}
          {labels.length === 0 && <span className="bulk-muted" style={{ padding: '2px 12px', fontSize: 11 }}>No labels yet</span>}
          <button type="button" className="bulk-mailbox-tool-link" onClick={openSubscriptions}>Manage subscriptions</button>
          <button type="button" className="bulk-mailbox-tool-link" onClick={() => setLabelsModalOpen(true)}>Manage labels</button>
          <button type="button" className="bulk-mailbox-tool-link" onClick={() => setLabelsModalOpen(true)}>Create new label</button>
        </aside>
        <div className="bulk-mailbox-list">
          {!detail && ['INBOX', 'Sent', 'Failed'].includes(folder) && (
          <div className="bulk-mailbox-read-tabs" role="tablist" aria-label="Filter mail by read status">
            {[
              ['all', 'All', folderAll],
              ['unread', 'Unread', folderUnread],
              ['read', 'Read', folderRead],
            ].map(([key, label, count]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={readFilter === key}
                className={`bulk-mailbox-read-tab is-${key}${readFilter === key ? ' is-active' : ''}`}
                onClick={() => { setReadFilter(key); setPage(1); setDetail(null) }}
              >
                {label}<span>{count}</span>
              </button>
            ))}
          </div>
          )}
          {detail ? (
            <div className="gmail-view">
              <div className="gmail-toolbar">
                <button type="button" className="gmail-icon-btn" onClick={() => { setDetail(null); loadMessages({ silent: true }) }} title={`Back to ${detailFolderLabel}`} aria-label="Back to messages"><Icon name="back" size={18} /></button>
                {folder !== 'Sent' && folder !== 'Scheduled' && (
                  <button type="button" className="gmail-icon-btn" disabled={actionBusy} onClick={() => runDetailAction(detail.is_read ? 'unread' : 'read')} title={detail.is_read ? 'Mark as unread' : 'Mark as read'} aria-label={detail.is_read ? 'Mark as unread' : 'Mark as read'}>{detail.is_read ? <Icon name="envelope" size={17} /> : <Icon name="mail" size={17} />}</button>
                )}
                <button type="button" className={`gmail-icon-btn${detail.is_starred ? ' is-starred' : ''}`} disabled={actionBusy} onClick={() => runDetailAction(detail.is_starred ? 'unstar' : 'star')} title={detail.is_starred ? 'Remove star' : 'Star'} aria-label={detail.is_starred ? 'Remove star' : 'Star'}><Icon name="star" size={17} /></button>
                <span className="gmail-toolbar-spacer" />
                {folder === 'Spam' ? (
                  <button type="button" className="gmail-reply-btn" disabled={actionBusy} onClick={() => runDetailAction('notspam')}>Not spam</button>
                ) : folder === 'Bin' ? (
                  <>
                    <button type="button" className="gmail-reply-btn" disabled={actionBusy} onClick={() => runDetailAction('restore')}>Restore</button>
                    <button type="button" className="gmail-reply-btn" disabled={actionBusy} onClick={() => runDetailAction('delete_forever')}>Delete forever</button>
                  </>
                ) : (
                  <>
                    {folder !== 'Sent' && folder !== 'Scheduled' && (
                      <button type="button" className="gmail-reply-btn" disabled={actionBusy} onClick={() => runDetailAction(detail.is_important ? 'unimportant' : 'important')}>{detail.is_important ? 'Not important' : 'Important'}</button>
                    )}
                    {folder !== 'Sent' && folder !== 'Scheduled' && (
                      <button type="button" className="gmail-reply-btn" disabled={actionBusy} onClick={() => runDetailAction('spam')}>Spam</button>
                    )}
                    {folder !== 'Sent' && (
                      <button type="button" className="gmail-reply-btn" disabled={actionBusy} onClick={() => runDetailAction('delete')}>Bin</button>
                    )}
                    {folder !== 'Sent' && folder !== 'Scheduled' && (
                      <button type="button" className="gmail-reply-btn" onClick={() => setReplyOpen((v) => !v)}><Icon name="reply" size={15} /> Reply</button>
                    )}
                  </>
                )}
              </div>
              {detailLoading ? (
                <div className="bulk-table-empty">Loading message…</div>
              ) : (
                <div className="gmail-message-wrap">
                  <div className="gmail-subject-row">
                    <h2 className="gmail-subject">{detail.subject || '(no subject)'}</h2>
                    <div className="gmail-labels">
                      <span className="gmail-label">{detailFolderLabel}</span>
                      {folder === 'INBOX' && detail.category && detail.category !== 'primary' && (
                        <span className="gmail-label">{mailboxCategoryLabel(detail.category)}</span>
                      )}
                      <span className={`gmail-label is-${detail.is_read ? 'read' : 'unread'}`}>{detail.is_read ? 'Read' : 'Unread'}</span>
                    </div>
                  </div>
                  {folder === 'Scheduled' && detail.scheduled_at && (
                    <div className="bulk-muted">
                      Scheduled for {fmtMailFull(detail.scheduled_at)}
                      {detail.scheduled_error ? ` · Could not send: ${detail.scheduled_error}` : ''}
                    </div>
                  )}
                  {!['Sent', 'Scheduled', 'Failed'].includes(folder) && (
                    <div className="gmail-detail-labels">
                      {(detail.labels || []).map((label) => (
                        <span key={label.id} className="gmail-label">
                          {label.name}
                          <button
                            type="button"
                            onClick={() => assignDetailLabels(savedDetailLabelIds.filter((id) => id !== label.id))}
                            aria-label={`Remove label ${label.name}`}
                          >×</button>
                        </span>
                      ))}
                      <select
                        value=""
                        onChange={(e) => {
                          const nextId = Number(e.target.value)
                          if (nextId) assignDetailLabels([...savedDetailLabelIds, nextId])
                        }}
                        aria-label="Add label"
                      >
                        <option value="">+ Add label</option>
                        {labels.filter((label) => !savedDetailLabelIds.includes(label.id)).map((label) => (
                          <option key={label.id} value={label.id}>{label.name}</option>
                        ))}
                      </select>
                    </div>
                  )}
                  {detail.error && <div className="bulk-inline-error">{detail.error}</div>}
                  <article className="gmail-message-card">
                    <div className="gmail-message-head">
                      <div className="gmail-avatar" style={{ background: avatarColor(detail.from_name || detail.from_email) }}>
                        {initialsOf(folder === 'Sent' ? (detail.to_name || detail.to_email || mailbox) : (detail.from_name || detail.from_email))}
                      </div>
                      <div className="gmail-message-from">
                        <div className="gmail-sender-line">
                          <strong>{folder === 'Sent' ? 'me' : (detail.from_name || detail.from_email || 'Unknown sender')}</strong>
                          {folder !== 'Sent' && detail.from_name && detail.from_email && <span className="gmail-sender-email">&lt;{detail.from_email}&gt;</span>}
                        </div>
                        <div className="gmail-to-line">
                          to {folder === 'Sent' ? (detail.to_name || detail.to_email || 'recipients') : 'me'}
                          {folder !== 'Sent' && detail.to_email && <span className="gmail-to-detail"> · {detail.to_email}</span>}
                        </div>
                      </div>
                      <div className="gmail-message-date" title={fmtMailFull(detail.received_at || detail.sent_at || detail.created_at)}>
                        {fmtMailWhen(detail.received_at || detail.sent_at || detail.created_at)}
                      </div>
                      {folder !== 'Sent' && (
                        <button type="button" className="gmail-icon-btn gmail-head-reply" onClick={() => setReplyOpen(true)} title="Reply" aria-label="Reply"><Icon name="reply" size={15} /></button>
                      )}
                    </div>
                    <MailBody key={detail.id} html={detail.body_html} text={detail.body_text || detail.text || detail.body} snippet={detail.snippet} />
                    {Array.isArray(detail.attachments) && detail.attachments.length > 0 && (
                      <div className="gmail-attachments">
                        {detail.attachments.map((a, i) => {
                          const idx = Number.isInteger(a?.index) ? a.index : i
                          const busy = downloadingAttachment === idx
                          return (
                            <button
                              key={idx}
                              type="button"
                              className="gmail-attachment"
                              onClick={() => downloadMailAttachment(a, idx, detail.id)}
                              disabled={downloadingAttachment !== -1}
                              title={`Download ${a?.filename || `attachment ${idx + 1}`}`}
                            >
                              <span className="gmail-attachment-icon"><Icon name="download" size={15} /></span>
                              <span className="gmail-attachment-meta">
                                <strong>{a?.filename || `Attachment ${idx + 1}`}</strong>
                                {a?.size_bytes ? <em>{fmtFileSize(a.size_bytes)}</em> : null}
                              </span>
                            </button>
                          )
                        })}
                      </div>
                    )}
                  </article>
                  {replyOpen && folder !== 'Sent' && (
                    <div className="gmail-reply-box">
                      <div className="gmail-reply-head">
                        <strong>Reply to {detail.from_name || detail.from_email || 'sender'}</strong>
                        <button type="button" className="gmail-icon-btn" onClick={() => setReplyOpen(false)} aria-label="Close reply"><Icon name="close" size={15} /></button>
                      </div>
                      <label className="gmail-reply-field"><span>To</span><input className="bulk-input" value={replyTo} onChange={(e) => setReplyTo(e.target.value)} placeholder="recipient@example.com" /></label>
                      <textarea className="bulk-input bulk-textarea" rows={5} value={replyText} onChange={(e) => setReplyText(e.target.value)} placeholder="Write your reply..." />
                      {replyError && <div className="bulk-inline-error">{replyError}</div>}
                      <div className="gmail-reply-actions">
                        <button type="button" className="gmail-icon-btn" onClick={() => setReplyOpen(false)} aria-label="Discard reply"><Icon name="trash" size={16} /></button>
                        <button type="button" className="bulk-btn-primary" onClick={sendReply} disabled={replySending}><Icon name="send" size={15} /> {replySending ? 'Sending…' : 'Send reply'}</button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : (
            <>
              {loading && <div className="bulk-table-empty">Loading mailbox…</div>}
              {!loading && messages.length === 0 && (
                <div className="bulk-table-empty">
                  {search.trim()
                    ? 'No mail matches this search.'
                    : folder === 'Sent' ? 'Nothing sent from this mailbox yet.'
                      : folder === 'Failed' ? 'No failed emails.'
                        : folder === 'Starred' ? 'No starred emails.'
                          : folder === 'Important' ? 'No important emails.'
                            : folder === 'Scheduled' ? 'No scheduled emails.'
                              : folder === 'All' ? 'No mail in this mailbox yet.'
                                : folder === 'Spam' ? 'No spam emails.'
                                  : folder === 'Bin' ? 'Bin is empty.'
                                    : folder === 'Label' ? `No mail with label "${labelName || 'Label'}".`
                                      : category === 'all' ? 'No messages yet. Refresh to check the inbox.'
                                        : `No ${mailboxCategoryLabel(category)} mail.`}
                </div>
              )}
              {!loading && messages.map((row) => {
                const files = Array.isArray(row.attachments) ? row.attachments : []
                const unreadRow = !row.is_read
                return (
                  <div
                    key={row.id}
                    className={`bulk-mail-row${unreadRow ? ' is-unread' : ''}${selectedIds.has(row.id) ? ' is-selected' : ''}`}
                    onClick={() => openMessage(row)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => { if (e.key === 'Enter') openMessage(row) }}
                  >
                    <input
                      type="checkbox"
                      checked={selectedIds.has(row.id)}
                      onClick={(e) => e.stopPropagation()}
                      onChange={() => setSelectedIds((prev) => {
                        const next = new Set(prev)
                        if (next.has(row.id)) next.delete(row.id)
                        else next.add(row.id)
                        return next
                      })}
                      aria-label={`Select ${row.subject || 'message'}`}
                    />
                    <div className="bulk-mail-row-main">
                      <div className="bulk-mail-row-head">
                        <strong className={unreadRow ? 'is-unread-sender' : ''}>
                          {folder === 'Sent' ? (row.to_name || row.to_email || 'Recipients') : senderLabel(row)}
                        </strong>
                        <span className={`bulk-mail-read-tag is-${unreadRow ? 'unread' : 'read'}`}>{unreadRow ? 'Unread' : 'Read'}</span>
                        <span>{row.subject || '(no subject)'}</span>
                      </div>
                      {files.length > 0 && (
                        <div className="bulk-mail-attachments">
                          {files.slice(0, 3).map((file, i) => {
                            const idx = Number.isInteger(file?.index) ? file.index : i
                            const busy = downloadingAttachment === idx
                            return (
                              <button
                                key={idx}
                                type="button"
                                className="bulk-mail-chip is-download"
                                title={`Download ${file?.filename || `attachment ${idx + 1}`}`}
                                disabled={downloadingAttachment !== -1}
                                onClick={(e) => { e.stopPropagation(); downloadMailAttachment(file, idx, row.id) }}
                              >
                                {busy ? <span className="bulk-chip-spin" aria-hidden="true" /> : <Icon name="download" size={12} />}
                                <span>{file.filename || `Attachment ${idx + 1}`}</span>
                              </button>
                            )
                          })}
                        </div>
                      )}
                    </div>
                    <span className="bulk-mail-row-date">{fmtMailWhen(row.received_at || row.sent_at || row.created_at)}</span>
                  </div>
                )
              })}
            </>
          )}
        </div>
      </div>

      {composeOpen && (
        <div className="bulk-mail-modal-overlay" onClick={() => setComposeOpen(false)}>
          <div className="bulk-mail-modal" onClick={(e) => e.stopPropagation()}>
            <div className="bulk-mail-modal-head">
              <h3>Compose email</h3>
              <button type="button" className="bulk-btn-soft" onClick={() => setComposeOpen(false)}>Close</button>
            </div>
            <div className="bulk-mail-modal-body">
              {composeError && <div className="bulk-inline-error">{composeError}</div>}
              <label className="bulk-field"><span>FROM</span><input className="bulk-input" value={mailbox} disabled /></label>
              <label className="bulk-field"><span>TO</span><input className="bulk-input" value={compose.to} onChange={(e) => setCompose((c) => ({ ...c, to: e.target.value }))} placeholder="recipient@example.com" /></label>
              <label className="bulk-field"><span>CC</span><input className="bulk-input" value={compose.cc} onChange={(e) => setCompose((c) => ({ ...c, cc: e.target.value }))} placeholder="cc@example.com, another@example.com (optional)" /></label>
              <label className="bulk-field"><span>SUBJECT</span><input className="bulk-input" value={compose.subject} onChange={(e) => setCompose((c) => ({ ...c, subject: e.target.value }))} placeholder="Subject" /></label>
              <label className="bulk-field"><span>MESSAGE</span><textarea className="bulk-input bulk-textarea" rows={5} value={compose.text} onChange={(e) => setCompose((c) => ({ ...c, text: e.target.value }))} placeholder="Write your message..." /></label>
              <label className="bulk-field gmail-schedule-field">
                <span>SCHEDULE SEND (OPTIONAL)</span>
                <input type="datetime-local" className="bulk-input" value={composeScheduledAt} onChange={(e) => setComposeScheduledAt(e.target.value)} />
              </label>
              <div className="bulk-mail-modal-foot gmail-schedule-actions">
                <button type="button" className="bulk-btn-soft" onClick={() => sendCompose(true)} disabled={composeSending || !composeScheduledAt}>Schedule send</button>
                <button type="button" className="bulk-btn-primary" onClick={() => sendCompose(false)} disabled={composeSending}><Icon name="send" size={15} /> {composeSending ? 'Sending…' : 'Send email'}</button>
              </div>
            </div>
          </div>
        </div>
      )}

      <MailboxLabelsModal
        open={labelsModalOpen}
        labels={labels}
        busy={labelsBusy}
        onCreate={createLabel}
        onRename={renameLabel}
        onDelete={deleteLabel}
        onClose={() => setLabelsModalOpen(false)}
      />
      <MailboxSubscriptionsModal
        open={subsOpen}
        data={subsData}
        loading={subsLoading}
        busy={subsBusy}
        onMute={muteSender}
        onRefresh={loadSubscriptions}
        onClose={() => setSubsOpen(false)}
      />
    </section>
  )
}

/* ------------------------------ Bulk root ------------------------------ */
export default function SocialBulk({ channel = 'email' }) {
  const isWhatsApp = channel === 'whatsapp'
  const [tab, setTab] = useState(isWhatsApp ? 'whatsapp-bulk' : 'email')
  const [templatePrefill, setTemplatePrefill] = useState(null)
  const [builderTemplateId, setBuilderTemplateId] = useState(null)
  const [builderNonce, setBuilderNonce] = useState(0)
  const [templatesVersion, setTemplatesVersion] = useState(0)
  const [canManageBulk, setCanManageBulk] = useState(false)

  useEffect(() => {
    let alive = true
    fetchSocialAccess()
      .then((res) => { if (alive) setCanManageBulk(Boolean(res?.can_manage)) })
      .catch(() => { if (alive) setCanManageBulk(false) })
    return () => { alive = false }
  }, [])

  useEffect(() => {
    setTab(isWhatsApp ? 'whatsapp-bulk' : 'email')
    setBuilderTemplateId(null)
  }, [isWhatsApp])

  const channelTabs = isWhatsApp ? WA_MAIN_TABS : EMAIL_MAIN_TABS

  const renderTab = (t) => (
    <button
      key={t.id}
      type="button"
      role="tab"
      aria-selected={tab === t.id}
      className={`bulk-main-tab${tab === t.id ? ' is-active' : ''}`}
      onClick={() => {
        setTab(t.id)
        if (t.id !== 'templates') setBuilderTemplateId(null)
      }}
    >
      <Icon name={t.icon} size={18} />
      <span>{t.label}</span>
    </button>
  )

  return (
    <div className="social-bulk">
      <header className="bulk-header">
        <div className="bulk-header-top">
          <div>
            <h1>{isWhatsApp ? 'Bulk WhatsApp' : 'Bulk Email'}</h1>
            <p>{isWhatsApp
              ? 'Send WhatsApp template broadcasts and manage donor chats from one place.'
              : 'Send bulk email campaigns, manage templates, mailbox and delivery logs.'}</p>
          </div>
          <span className="bulk-ready-pill"><span className="bulk-dot" /> {isWhatsApp ? 'WhatsApp ready' : 'Email ready'}</span>
        </div>
        <div className="bulk-main-tabs" role="tablist" aria-label={isWhatsApp ? 'WhatsApp Bulk Sections' : 'Email Bulk Sections'}>
          {channelTabs.map(renderTab)}
        </div>
      </header>

      {!isWhatsApp && tab === 'email' && (
        <div className="bulk-email-panel">
          <BulkEmailComposer prefill={templatePrefill} />
          <EmailHistoryPanel />
        </div>
      )}

      {!isWhatsApp && tab === 'templates' && (
        <div className="bulk-email-panel">
          <EmailTemplateLibrary
            refreshKey={templatesVersion}
            activeId={builderTemplateId}
            canManage={canManageBulk}
            onEdit={(id) => {
              setBuilderTemplateId(String(id))
              setBuilderNonce((n) => n + 1)
              window.setTimeout(() => document.getElementById('bulk-email-builder')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60)
            }}
            onNew={() => {
              setBuilderTemplateId(null)
              setBuilderNonce((n) => n + 1)
              window.setTimeout(() => document.getElementById('bulk-email-builder')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60)
            }}
            onUse={(template) => {
              setTemplatePrefill({ id: template.id, subject: template.subject, body: template.body, html: template.has_design ? (template.html || '') : '', nonce: Date.now() })
              setTab('email')
            }}
          />
          <EmailBuilderPanel
            builderTemplateId={builderTemplateId}
            resetKey={builderNonce}
            onSaved={() => {
              setTemplatesVersion((v) => v + 1)
              toast('success', 'Template saved.')
            }}
          />
        </div>
      )}

      {!isWhatsApp && tab === 'mailbox' && (
        <div className="bulk-email-panel">
          <EmailMailboxPanel />
        </div>
      )}

      {isWhatsApp && tab === 'whatsapp-bulk' && (
        <>
          <SocialBulkWhatsApp />
          <CampaignsDeliveryPanel />
        </>
      )}

      {isWhatsApp && (tab === 'whatsapp' || tab === 'whatsapp-templates') && (
        <SocialWhatsAppBulk
          view={tab === 'whatsapp-templates' ? 'templates' : 'chat'}
          onViewChange={(next) => setTab(next === 'templates' ? 'whatsapp-templates' : 'whatsapp')}
        />
      )}
    </div>
  )
}
