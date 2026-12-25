import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../../../api/auth'
import './socialWhatsAppBulk.css'

const apiGet = (p) => api(p, { _prefix: 'ucs' })
const apiPost = (p, b) => api(p, { method: 'POST', body: JSON.stringify(b), _prefix: 'ucs' })
const apiPut = (p, b) => api(p, { method: 'PUT', body: JSON.stringify(b), _prefix: 'ucs' })
const apiUpload = (p, fd) => api(p, { method: 'POST', body: fd, _prefix: 'ucs' })
const apiDelete = (p) => api(p, { method: 'DELETE', _prefix: 'ucs' })

const QUICK_REPLIES = [
  'Sharing 80G PDF shortly',
  'Confirm email ID',
  'Thank you for donating!',
]

function Icon({ name, size = 18 }) {
  const common = {
    width: size, height: size, viewBox: '0 0 24 24', fill: 'none',
    stroke: 'currentColor', strokeWidth: 1.9, strokeLinecap: 'round', strokeLinejoin: 'round',
    'aria-hidden': true,
  }
  switch (name) {
    case 'forum': return <svg {...common}><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
    case 'manage_accounts': return <svg {...common}><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg>
    case 'send': return <svg {...common}><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>
    case 'campaign': return <svg {...common}><path d="m3 11 18-5v12L3 14v-3z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/></svg>
    case 'receipt_long': return <svg {...common}><path d="M4 2h16v20l-3-2-3 2-3-2-3 2-3-2-1 .7z" opacity="0"/><path d="M6 2h12a1 1 0 0 1 1 1v19l-3-2-2 2-2-2-2 2-2-2-3 2V3a1 1 0 0 1 1-1z"/><line x1="9" y1="9" x2="15" y2="9"/><line x1="9" y1="13" x2="15" y2="13"/><line x1="9" y1="17" x2="12" y2="17"/></svg>
    case 'ads_click': return <svg {...common}><path d="m9 9 5 12 2-5 5-2z"/><path d="M5 4v3M4 5h3M19 3v2M18 4h2"/></svg>
    case 'search': return <svg {...common} width="15" height="15"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
    case 'plus_chat': return <svg {...common}><path d="M21 11.5a8.4 8.4 0 0 1-8.5 8.5 8.5 8.5 0 0 1-3.8-.9L3 21l1.9-5.7a8.5 8.5 0 1 1 16.1-3.8z"/><line x1="12" y1="8" x2="12" y2="14"/><line x1="9" y1="11" x2="15" y2="11"/></svg>
    case 'refresh': return <svg {...common}><polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.5 9a9 9 0 0 1 14.9-3.4L23 10"/><path d="M20.5 15a9 9 0 0 1-14.9 3.4L1 14"/></svg>
    case 'download': return <svg {...common} width="15" height="15"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
    case 'chat': return <svg {...common} width="32" height="32"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
    case 'close': return <svg {...common}><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
    case 'attach': return <svg {...common}><path d="m21.4 11.6-8.8 8.8a6 6 0 0 1-8.5-8.5l9.4-9.4a4 4 0 0 1 5.7 5.7l-9.4 9.4a2 2 0 0 1-2.8-2.8l8.4-8.4"/></svg>
    case 'template': return <svg {...common}><rect x="3" y="3" width="18" height="18" rx="3"/><line x1="8" y1="9" x2="16" y2="9"/><line x1="8" y1="13" x2="14" y2="13"/><line x1="8" y1="17" x2="11" y2="17"/></svg>
    case 'back': return <svg {...common}><polyline points="15 18 9 12 15 6"/></svg>
    case 'zap': return <svg {...common}><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>
    case 'done_all': return <svg {...common} width="14" height="14"><polyline points="2 12 6 16 14 7"/><polyline points="9 13 11 16 20 5"/></svg>
    case 'tick': return <svg {...common} width="13" height="13"><polyline points="5 13 9.5 17.5 19 7"/></svg>
    case 'clock': return <svg {...common} width="13" height="13"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15.5 14"/></svg>
    case 'edit': return <svg {...common} width="13" height="13"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>
    default: return null
  }
}

const ACCOUNT_COLORS = ['bg-sage', 'bg-blue', 'bg-amber', 'bg-purple', 'bg-teal']
const colorFor = (value) => {
  let hash = 0
  const s = String(value || 'wa')
  for (let i = 0; i < s.length; i++) hash = (hash * 31 + s.charCodeAt(i)) >>> 0
  return ACCOUNT_COLORS[hash % ACCOUNT_COLORS.length]
}
const initialsOf = (name, phone) => {
  const source = String(name || '').trim()
  if (source) {
    const parts = source.split(/\s+/).filter(Boolean)
    if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase()
    return [...source].slice(0, 2).join('').toUpperCase()
  }
  const digits = String(phone || '').replace(/\D/g, '')
  return digits.slice(-2) || 'WA'
}
const formatPhone = (phone) => {
  const digits = String(phone || '').replace(/\D/g, '')
  if (!digits) return ''
  if (digits.length > 10) {
    const cc = digits.slice(0, digits.length - 10)
    const rest = digits.slice(-10)
    return `+${cc} ${rest.slice(0, 5)} ${rest.slice(5)}`
  }
  return `+${digits}`
}
const chatTime = (iso) => {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const now = new Date()
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const target = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const diff = Math.round((today - target) / 86400000)
  if (diff === 0) return d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true }).toLowerCase()
  if (diff === 1) return 'Yesterday'
  if (diff > 1 && diff < 7) return d.toLocaleDateString('en-IN', { weekday: 'short' })
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })
}
const fmtMsgTime = (iso) => {
  if (!iso) return ''
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true }).toLowerCase()
}
const dayKeyOf = (iso) => {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return 'unknown'
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`
}
const dayLabelOf = (iso) => {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const now = new Date()
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const target = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const diff = Math.round((today - target) / 86400000)
  if (diff === 0) return 'Today'
  if (diff === 1) return 'Yesterday'
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })
}
const statusChipOf = (thread) => {
  const reply = String(thread?.replyText || thread?.lastMessage || '').toLowerCase()
  if (thread?.hasReply) return /80g|pan|receipt/.test(reply) ? '80G Request' : 'Replied'
  if (Number(thread?.unreadCount) > 0) return 'New Donor'
  const st = String(thread?.status || '').toLowerCase()
  if (st === 'accepted' || st === 'sent') return 'Sent'
  if (st === 'read') return 'Read'
  if (st === 'delivered') return 'Delivered'
  if (st) return st.charAt(0).toUpperCase() + st.slice(1)
  return thread?.direction === 'outbound' ? 'Sent' : 'Replied'
}
const chipClass = (chip) => {
  if (chip === 'Replied' || chip === 'Read') return 'is-replied'
  if (chip === '80G Request' || chip === 'New Donor') return 'is-request'
  if (chip === 'Sent' || chip === 'Delivered') return 'is-sent'
  return ''
}

const templatePartOf = (template, type) =>
  (Array.isArray(template?.components) ? template.components : [])
    .find((c) => String(c?.type || '').toUpperCase() === type) || null

const templateHeaderOf = (template) => templatePartOf(template, 'HEADER')
const templateBodyOf = (template) => templatePartOf(template, 'BODY')?.text || ''
const templateFooterOf = (template) => templatePartOf(template, 'FOOTER')?.text || ''
const templateButtonsOf = (template) => {
  const buttons = templatePartOf(template, 'BUTTONS')?.buttons
  return Array.isArray(buttons) ? buttons : []
}

const handleUrl = (header) => {
  const handle = header?.example?.header_handle
  const value = Array.isArray(handle) ? handle[0] : handle
  return typeof value === 'string' ? value : ''
}

const templateMediaPreviewUrl = (template) => {
  const header = templateHeaderOf(template)
  const format = String(header?.format || '').toUpperCase()
  const url = handleUrl(header)
  return ['IMAGE', 'VIDEO', 'DOCUMENT'].includes(format) && /^https?:\/\//i.test(url) ? url : ''
}

const templateVariables = (template) => {
  const tokens = [...templateBodyOf(template).matchAll(/{{\s*([A-Za-z0-9_]+)\s*}}/g)].map((m) => m[1])
  const named = [...new Set(tokens.filter((token) => !/^\d+$/.test(token)))]
  if (named.length) return named.map((name) => ({ key: `name:${name}`, label: name, name }))
  const numbers = tokens.filter((token) => /^\d+$/.test(token)).map(Number)
  if (!numbers.length) return []
  return Array.from({ length: Math.max(...numbers) }, (_, i) => ({
    key: `pos:${i + 1}`,
    label: String(i + 1),
    name: null,
  }))
}

const dynamicUrlButtonsFor = (template) => templateButtonsOf(template)
  .map((button, index) => ({ ...(button || {}), index }))
  .filter((button) => String(button.type || '').toUpperCase() === 'URL' && /\{\{\s*\d+\s*\}\}/.test(String(button.url || '')))

function TemplateHeaderMedia({ header }) {
  if (!header) return null
  const format = String(header.format || '').toUpperCase()
  const url = handleUrl(header)
  if (format === 'IMAGE' && url) {
    return (
      <div className="wa-bubble-media">
        <a href={url} target="_blank" rel="noreferrer" title="Open template image">
          <img
            src={url}
            alt="Template header"
            loading="lazy"
            onError={(e) => { const box = e.currentTarget.closest('.wa-bubble-media'); if (box) box.style.display = 'none' }}
          />
        </a>
      </div>
    )
  }
  if (format === 'VIDEO' && url) {
    return <div className="wa-bubble-media"><video src={url} controls preload="metadata" /></div>
  }
  if (format === 'DOCUMENT' && url) {
    return <a className="wa-media-link" href={url} target="_blank" rel="noreferrer">View document</a>
  }
  if (format === 'TEXT' && header.text) {
    return <p className="wa-template-heading">{header.text}</p>
  }
  return null
}

function MessageMedia({ message }) {
  const url = message.media_url
  if (!url) return null
  const type = String(message.message_type || '').toLowerCase()
  if (type === 'image' || type === 'sticker') {
    return (
      <div className="wa-bubble-media">
        <a href={url} target="_blank" rel="noreferrer" title="Open image">
          <img
            src={url}
            alt=""
            loading="lazy"
            onError={(e) => { const box = e.currentTarget.closest('.wa-bubble-media'); if (box) box.style.display = 'none' }}
          />
        </a>
      </div>
    )
  }
  if (type === 'video') {
    return <div className="wa-bubble-media"><video src={url} controls preload="metadata" /></div>
  }
  if (type === 'audio') {
    return <audio className="wa-bubble-audio" src={url} controls preload="metadata" />
  }
  return <a className="wa-media-link" href={url} target="_blank" rel="noreferrer">View {type || 'attachment'}</a>
}

function TemplatePreviewBubble({ template, params, mediaUrlOverride = '' }) {
  const header = templateHeaderOf(template)
  const format = String(header?.format || '').toUpperCase()
  const mediaUrl = mediaUrlOverride || templateMediaPreviewUrl(template)
  const bodyText = templateBodyOf(template)
  const footerText = templateFooterOf(template)
  const buttons = templateButtonsOf(template)
  const namedVariables = templateVariables(template).filter((v) => v.name)
  const fill = (text) => String(text || '').replace(/{{\s*([A-Za-z0-9_]+)\s*}}/g, (match, key) => {
    const index = /^\d+$/.test(key) ? Number(key) - 1 : namedVariables.findIndex((v) => v.name === key)
    const value = params[index]
    return value !== undefined && String(value).trim() !== '' ? String(value) : match
  })
  return (
    <div className="wa-template-preview-bubble">
      {format === 'TEXT' && header?.text ? <div className="wa-template-preview-heading">{fill(header.text)}</div> : null}
      {format === 'IMAGE' && mediaUrl ? (
        <div className="wa-template-preview-media">
          <img src={mediaUrl} alt="" loading="lazy" onError={(e) => { const box = e.currentTarget.parentElement; if (box) box.style.display = 'none' }} />
        </div>
      ) : null}
      {format === 'VIDEO' && mediaUrl ? (
        <div className="wa-template-preview-media"><video src={mediaUrl} controls preload="metadata" /></div>
      ) : null}
      {format === 'DOCUMENT' && mediaUrl ? (
        <a className="wa-media-link" href={mediaUrl} target="_blank" rel="noreferrer">View document</a>
      ) : null}
      {['IMAGE', 'VIDEO', 'DOCUMENT'].includes(format) && !mediaUrl ? (
        <div className="wa-template-media-note">{format.charAt(0) + format.slice(1).toLowerCase()} header</div>
      ) : null}
      <p>{fill(bodyText) || 'No body text in this template.'}</p>
      {footerText ? <div className="wa-template-preview-footer">{fill(footerText)}</div> : null}
      {buttons.length > 0 ? (
        <div className="wa-template-preview-buttons">
          {buttons.slice(0, 3).map((button, i) => <span key={i}>{button.text || button.type || 'Button'}</span>)}
        </div>
      ) : null}
    </div>
  )
}

const TEMPLATE_CATEGORIES = ['UTILITY', 'MARKETING', 'AUTHENTICATION']
const UTILITY_SUBCATEGORIES = [
  { value: 'DEFAULT', label: 'Default', description: 'Send messages with media and customized buttons to engage your customers.' },
  { value: 'CATALOG', label: 'Catalog', description: 'Send messages that drive sales by connecting your product catalog.' },
  { value: 'FLOWS', label: 'Flows', description: 'Send a form to capture customer interests, appointment requests or run surveys.' },
  { value: 'ORDER_DETAILS', label: 'Order Details', description: 'Send messages through which customers can pay you.' },
  { value: 'CALLING_PERMISSIONS_REQUEST', label: 'Calling permissions request', description: 'Ask customers if you can call them on WhatsApp.' },
  { value: 'CAROUSEL', label: 'Carousel', description: 'Send a single text message accompanied by a set of up to 10 media cards in a horizontally scrollable view.' },
]
const HEADER_TYPES = ['NONE', 'TEXT', 'IMAGE', 'VIDEO', 'DOCUMENT']
const BODY_VARIABLE_LIMIT = 1024
const BODY_EMOJIS = ['😀', '😊', '🙏', '❤️', '👍', '🎉', '🎁', '✅', '📄', '📞', '💰', '⏰']
const BUTTON_TYPES = [
  { value: 'QUICK_REPLY', label: 'Custom' },
  { value: 'URL', label: 'Visit website' },
  { value: 'VOICE_CALL', label: 'Call on WhatsApp' },
  { value: 'PHONE_NUMBER', label: 'Call phone number' },
  { value: 'FLOW', label: 'Complete Flow' },
  { value: 'COPY_CODE', label: 'Copy offer code' },
  { value: 'PAYMENT_REQUEST', label: 'Request payment' },
  { value: 'REQUEST_CONTACT_INFO', label: 'Share Contact Info' },
]
const PAYMENT_TYPES = [
  { value: 'payment_link', label: 'Payment link', placeholder: 'https://pay.example.com/order' },
  { value: 'pix_dynamic_code', label: 'Pix code', placeholder: 'Pix dynamic code' },
  { value: 'boleto', label: 'Boleto code', placeholder: 'Boleto digitable line' },
  { value: 'offsite_card_pay', label: 'One-click payment (review)' },
]
const PAYMENT_BUTTON_TEXT = {
  payment_link: 'Open payment link',
  pix_dynamic_code: 'Copy Pix code',
  boleto: 'Copy Boleto code',
  offsite_card_pay: 'Review payment',
}
const buttonTypeLabel = (type) => BUTTON_TYPES.find((t) => t.value === type)?.label || String(type || '')
const buttonNeedsText = (type) => ['QUICK_REPLY', 'URL', 'VOICE_CALL', 'PHONE_NUMBER', 'FLOW'].includes(String(type || '').toUpperCase())
const defaultButton = (type = 'QUICK_REPLY') => ({
  type,
  text: '',
  url: '',
  phone: '',
  example: '',
  flowId: '',
  flowName: '',
  paymentType: 'payment_link',
  paymentValue: '',
})
const defaultButtonLabel = (type) => ({
  URL: 'Visit website',
  VOICE_CALL: 'Call on WhatsApp',
  PHONE_NUMBER: 'Call phone number',
  FLOW: 'Complete Flow',
}[type] || '')
const buttonLabelOf = (btn) => {
  const type = String(btn?.type || 'QUICK_REPLY').toUpperCase()
  if (type === 'REQUEST_CONTACT_INFO') return 'Share Contact Info'
  if (type === 'PAYMENT_REQUEST') return PAYMENT_BUTTON_TEXT[btn?.paymentType || 'payment_link'] || 'Request payment'
  if (type === 'COPY_CODE') return String(btn?.text || '').trim() || 'Copy offer code'
  return String(btn?.text || '').trim()
}
const buildButtonPayload = (b) => {
  const type = String(b?.type || 'QUICK_REPLY').toUpperCase()
  const text = String(b?.text || '').trim()
  const example = String(b?.example || '').trim()
  if (type === 'URL') return { type, text, url: String(b?.url || '').trim(), example: example || undefined }
  if (type === 'VOICE_CALL') return { type, text }
  if (type === 'PHONE_NUMBER') return { type, text, phone_number: String(b?.phone || '').trim() }
  if (type === 'FLOW') return {
    type,
    text,
    flowId: String(b?.flowId || '').trim() || undefined,
    flowName: String(b?.flowName || '').trim() || undefined,
  }
  if (type === 'COPY_CODE') return { type, example }
  if (type === 'PAYMENT_REQUEST') return {
    type,
    paymentType: b?.paymentType || 'payment_link',
    paymentValue: String(b?.paymentValue || '').trim() || undefined,
  }
  if (type === 'REQUEST_CONTACT_INFO') return { type }
  return { type: 'QUICK_REPLY', text }
}

const defaultTemplateForm = (accountId = '') => ({
  accountId,
  name: '',
  language: 'en',
  category: 'UTILITY',
  subCategory: 'DEFAULT',
  headerType: 'NONE',
  headerText: '',
  headerHandle: '',
  headerFileName: '',
  headerPreview: '',
  headerChanged: false,
  addSecurityRecommendation: true,
  codeExpirationMinutes: '',
  body: '',
  bodyExamples: [],
  footer: '',
  buttons: [],
})

const EDITABLE_TEMPLATE_STATUSES = new Set(['APPROVED', 'REJECTED', 'PAUSED'])
const TEMPLATE_FORM_COMPONENT_TYPES = new Set(['HEADER', 'BODY', 'FOOTER', 'BUTTONS'])

const isTemplateEditableInForm = (template) => {
  const components = Array.isArray(template?.components) ? template.components : []
  if (!components.length) return false
  return components.every((component) => TEMPLATE_FORM_COMPONENT_TYPES.has(String(component?.type || '').toUpperCase()))
}

const templateButtonToForm = (button) => {
  const type = String(button?.type || 'QUICK_REPLY').toUpperCase()
  const setting = button?.payment_setting || null
  const paymentType = String(setting?.type || 'payment_link')
  let paymentValue = ''
  if (paymentType === 'payment_link') paymentValue = String(setting?.payment_link?.uri || '')
  else if (paymentType === 'pix_dynamic_code') paymentValue = String(setting?.pix_dynamic_code?.code || '')
  else if (paymentType === 'boleto') paymentValue = String(setting?.boleto?.digitable_line || '')
  return {
    ...defaultButton(type),
    type,
    text: String(button?.text || '').trim(),
    url: String(button?.url || '').trim(),
    phone: String(button?.phone_number || button?.phone || '').trim(),
    example: Array.isArray(button?.example) ? String(button.example[0] || '').trim() : String(button?.example || '').trim(),
    flowId: String(button?.flow_id || button?.flowId || '').trim(),
    flowName: String(button?.flow_name || button?.flowName || '').trim(),
    paymentType,
    paymentValue,
  }
}

const templateToForm = (template, accountId = '') => {
  const header = templateHeaderOf(template)
  const headerFormat = String(header?.format || '').toUpperCase()
  const headerType = ['TEXT', 'IMAGE', 'VIDEO', 'DOCUMENT'].includes(headerFormat) ? headerFormat : 'NONE'
  const headerUrl = handleUrl(header)
  const category = TEMPLATE_CATEGORIES.includes(String(template?.category || '').toUpperCase())
    ? String(template.category).toUpperCase()
    : 'UTILITY'
  const bodyComponent = templatePartOf(template, 'BODY')
  const footerComponent = templatePartOf(template, 'FOOTER')
  const rawExamples = bodyComponent?.example?.body_text
  const bodyExamples = Array.isArray(rawExamples)
    ? (Array.isArray(rawExamples[0]) ? rawExamples[0] : rawExamples).map((value) => String(value ?? ''))
    : []
  let expiry = footerComponent?.code_expiration_minutes
  if (expiry === null || expiry === undefined) {
    const urlMatch = templateButtonsOf(template).map((button) => String(button?.url || '')).find((url) => /whatsapp\.com\/otp\/code/i.test(url))
    const match = String(urlMatch || '').match(/code_expiration_minutes=(\d+)/i) || String(footerComponent?.text || '').match(/(\d+)\s*minutes?/i)
    if (match) expiry = Number(match[1])
  }
  return {
    ...defaultTemplateForm(accountId),
    name: String(template?.name || ''),
    language: String(template?.language || 'en'),
    category,
    headerType,
    headerText: String(header?.text || ''),
    headerHandle: ['IMAGE', 'VIDEO', 'DOCUMENT'].includes(headerType) ? headerUrl : '',
    headerFileName: ['IMAGE', 'VIDEO', 'DOCUMENT'].includes(headerType) && headerUrl ? 'Current header (keep or replace)' : '',
    headerPreview: headerType === 'IMAGE' && /^https?:\/\//i.test(headerUrl) ? headerUrl : '',
    addSecurityRecommendation: bodyComponent?.add_security_recommendation !== false,
    codeExpirationMinutes: expiry === null || expiry === undefined ? '' : String(expiry),
    body: templateBodyOf(template),
    bodyExamples,
    footer: templateFooterOf(template),
    buttons: templateButtonsOf(template).map(templateButtonToForm),
  }
}

const bodyVariableCount = (body) => {
  const numbers = [...String(body || '').matchAll(/\{\{\s*(\d+)\s*\}\}/g)].map((m) => Number(m[1]))
  return numbers.length ? Math.max(...numbers) : 0
}

const statusLabelOf = (status) => {
  const s = String(status || '').toUpperCase()
  if (s === 'APPROVED') return 'Approved'
  if (s === 'PENDING') return 'Pending'
  if (s === 'REJECTED') return 'Rejected'
  if (s === 'PAUSED' || s === 'DISABLED') return 'Paused'
  return s || 'Unknown'
}

const rejectionReasonOf = (reason) => {
  if (!reason) return ''
  if (typeof reason === 'string') return reason.trim()
  return String(reason?.reason || reason?.message || JSON.stringify(reason) || '').trim()
}

const statusClassOf = (status) => {
  const s = String(status || '').toUpperCase()
  if (s === 'APPROVED') return 'is-approved'
  if (s === 'PENDING') return 'is-pending'
  if (s === 'REJECTED') return 'is-rejected'
  return 'is-paused'
}

function CreateTemplateModal({ accounts, defaultAccountId, onClose, onSubmitted, mode = 'create', template = null, onUpdated }) {
  const isEdit = mode === 'edit'
  const originalStatus = String(template?.status || '').toUpperCase()
  const originalCategory = String(template?.category || '').toUpperCase()
  const isAuthTemplate = isEdit && originalCategory === 'AUTHENTICATION'
  const categoryLocked = isEdit && (originalStatus === 'APPROVED' || isAuthTemplate)
  const authHasButton = isAuthTemplate && templateButtonsOf(template).length > 0
  const [form, setForm] = useState(() => (isEdit && template ? templateToForm(template, defaultAccountId) : defaultTemplateForm(defaultAccountId)))
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [emojiOpen, setEmojiOpen] = useState(false)
  const headerFileRef = useRef(null)
  const bodyRef = useRef(null)

  const varCount = bodyVariableCount(form.body)
  const examples = Array.from({ length: varCount }, (_, i) => String(form.bodyExamples?.[i] ?? ''))
  const utilitySubcategory = UTILITY_SUBCATEGORIES.find((s) => s.value === form.subCategory) || UTILITY_SUBCATEGORIES[0]

  const bodyValidation = useMemo(() => {
    const raw = String(form.body || '')
    if (!raw.trim()) return ''
    const varMatches = [...raw.matchAll(/\{\{\s*(\d+)\s*\}\}/g)]
    if (!varMatches.length) return ''
    const fixedText = raw.replace(/\{\{\s*\d+\s*\}\}/g, ' ').trim()
    const fixedWords = fixedText ? fixedText.split(/\s+/).filter(Boolean).length : 0
    if (fixedWords < (2 * varMatches.length + 1)) {
      return 'This template has too many variables for its length. Reduce the number of variables or increase the message length.'
    }
    if (/^\s*\{\{\s*\d+\s*\}\}/.test(raw) || /\{\{\s*\d+\s*\}\}\s*[.!?,;:]*\s*$/.test(raw)) {
      return "Variables can't be at the start or end of the template."
    }
    return ''
  }, [form.body])

  const setField = (key, value) => setForm((prev) => ({ ...prev, [key]: value }))

  const setExample = (index, value) => setForm((prev) => {
    const next = [...(prev.bodyExamples || [])]
    next[index] = value
    return { ...prev, bodyExamples: next }
  })

  const insertBodyText = (text, selectionStart = null, selectionEnd = null) => {
    const el = bodyRef.current
    const start = selectionStart ?? el?.selectionStart ?? form.body.length
    const end = selectionEnd ?? el?.selectionEnd ?? form.body.length
    const next = form.body.slice(0, start) + text + form.body.slice(end)
    setField('body', next)
    requestAnimationFrame(() => {
      if (!el) return
      el.focus()
      const pos = start + text.length
      el.setSelectionRange(pos, pos)
    })
  }

  const wrapBodySelection = (prefix, suffix = prefix) => {
    const el = bodyRef.current
    const start = el?.selectionStart ?? form.body.length
    const end = el?.selectionEnd ?? form.body.length
    const selected = form.body.slice(start, end) || 'text'
    insertBodyText(`${prefix}${selected}${suffix}`, start, end)
    // Keep the selected sample text highlighted so formatting can be layered.
    requestAnimationFrame(() => {
      if (el) el.setSelectionRange(start + prefix.length, start + prefix.length + selected.length)
    })
  }

  const addBodyVariable = () => {
    insertBodyText(`{{${varCount + 1}}}`)
  }

  const onHeaderFile = async (event) => {
    const file = event.target.files?.[0]
    if (event.target) event.target.value = ''
    if (!file || !form.accountId) return
    setError('')
    setUploading(true)
    try {
      const fd = new FormData()
      fd.append('file', file)
      const res = await apiUpload(`/whatsapp/accounts/${encodeURIComponent(form.accountId)}/templates/upload-media`, fd)
      if (!res?.handle) throw new Error('Meta did not return a media handle')
      const preview = file.type.startsWith('image/') ? URL.createObjectURL(file) : ''
      setForm((prev) => ({
        ...prev,
        headerHandle: res.handle,
        headerFileName: file.name,
        headerPreview: preview,
        headerChanged: true,
      }))
    } catch (e) {
      setError(e?.message || 'Could not upload header media to Meta.')
    } finally {
      setUploading(false)
    }
  }

  const clearHeaderMedia = () => setForm((prev) => ({
    ...prev,
    headerHandle: '',
    headerFileName: '',
    headerPreview: '',
    headerChanged: true,
  }))

  const addButton = () => {
    if (form.buttons.length >= 3) return
    setField('buttons', [...form.buttons, defaultButton('QUICK_REPLY')])
  }

  const changeButtonType = (index, type) => updateButton(index, {
    ...defaultButton(type),
    text: defaultButtonLabel(type),
  })

  const updateButton = (index, patch) => setForm((prev) => ({
    ...prev,
    buttons: prev.buttons.map((b, i) => (i === index ? { ...b, ...patch } : b)),
  }))

  const removeButton = (index) => setForm((prev) => ({ ...prev, buttons: prev.buttons.filter((_, i) => i !== index) }))

  const previewTemplate = useMemo(() => {
    const components = []
    const headerType = String(form.headerType || 'NONE').toUpperCase()
    if (!isAuthTemplate) {
      if (headerType === 'TEXT' && form.headerText.trim()) {
        components.push({ type: 'HEADER', format: 'TEXT', text: form.headerText.trim() })
      } else if (['IMAGE', 'VIDEO', 'DOCUMENT'].includes(headerType)) {
        components.push({ type: 'HEADER', format: headerType })
      }
    }
    let bodyText = form.body
    if (isAuthTemplate && !form.addSecurityRecommendation) {
      bodyText = bodyText.replace(/\s*For your security, do not share this code\.?/i, '').trim()
    }
    components.push({ type: 'BODY', text: bodyText })
    let footerText = form.footer.trim()
    if (isAuthTemplate) {
      const minutes = Number(form.codeExpirationMinutes)
      footerText = String(form.codeExpirationMinutes ?? '').trim() !== '' && Number.isFinite(minutes) && minutes > 0
        ? `Expires in ${minutes} minutes.`
        : ''
    }
    if (footerText) components.push({ type: 'FOOTER', text: footerText })
    const buttons = form.buttons
      .map((b) => ({ type: b.type, text: buttonLabelOf(b) }))
      .filter((b) => b.text)
    if (buttons.length) components.push({ type: 'BUTTONS', buttons })
    return { components }
  }, [
    isAuthTemplate, form.headerType, form.headerText, form.body, form.footer, form.buttons,
    form.addSecurityRecommendation, form.codeExpirationMinutes,
  ])

  const previewParams = examples.map((value, i) => value.trim() || `sample${i + 1}`)

  const submit = async () => {
    const name = form.name.trim().toLowerCase().replace(/\s+/g, '_')
    const body = form.body.trim()
    if (isEdit && !template?.id) { setError('Template ID is missing. Refresh and try again.'); return }
    if (!form.accountId) { setError('Select a WhatsApp account first.'); return }
    if (!name) { setError('Template name is required.'); return }
    if (!/^[a-z0-9_]+$/.test(name)) { setError('Name must use lowercase letters, numbers and underscores only.'); return }
    const headerType = String(form.headerType || 'NONE').toUpperCase()
    if (!isAuthTemplate) {
      if (!body) { setError('Template body is required.'); return }
      if (bodyValidation) { setError(bodyValidation); return }
      if (['IMAGE', 'VIDEO', 'DOCUMENT'].includes(headerType) && !form.headerHandle) {
        setError('Upload the header image/video/document to Meta first.'); return
      }
      if (varCount && examples.some((v) => !v.trim())) {
        setError('Fill every sample value so Meta can approve the template.'); return
      }
      for (const button of form.buttons) {
        const type = String(button.type || 'QUICK_REPLY').toUpperCase()
        if (buttonNeedsText(type) && !String(button.text || '').trim()) {
          setError(`Enter button text for the ${buttonTypeLabel(type)} button.`); return
        }
        if (type === 'URL') {
          if (!/^https:\/\//i.test(String(button.url || '').trim())) {
            setError('URL button links must start with https://'); return
          }
          if (/\{\{\d+\}\}/.test(String(button.url || '')) && !String(button.example || '').trim()) {
            setError('Enter a sample URL for each dynamic URL button.'); return
          }
        }
        if (type === 'PHONE_NUMBER' && !String(button.phone || '').trim()) {
          setError('Enter a phone number for the Call phone number button.'); return
        }
        if (type === 'FLOW' && !String(button.flowId || '').trim() && !String(button.flowName || '').trim()) {
          setError('Enter a Flow ID or Flow name for the Complete Flow button.'); return
        }
        if (type === 'COPY_CODE' && !String(button.example || '').trim()) {
          setError('Enter an example offer code for the Copy offer code button.'); return
        }
        if (type === 'PAYMENT_REQUEST' && button.paymentType !== 'offsite_card_pay' && !String(button.paymentValue || '').trim()) {
          setError('Enter payment details for the Request payment button.'); return
        }
      }
    } else {
      const rawMinutes = String(form.codeExpirationMinutes ?? '').trim()
      if (rawMinutes !== '') {
        const minutes = Number(rawMinutes)
        if (!Number.isInteger(minutes) || minutes < 1 || minutes > 90) {
          setError('Code expiry must be a whole number between 1 and 90 minutes.'); return
        }
      }
    }
    setError('')
    setSaving(true)
    try {
      const payload = {
        name,
        language: (form.language || 'en').trim() || 'en',
        category: form.category,
        subCategory: form.category === 'UTILITY' ? form.subCategory : undefined,
        headerType,
        headerText: headerType === 'TEXT' ? form.headerText.trim() : undefined,
        headerHandle: ['IMAGE', 'VIDEO', 'DOCUMENT'].includes(headerType) ? form.headerHandle : undefined,
        keepHeader: isEdit && !form.headerChanged,
        addSecurityRecommendation: isAuthTemplate ? Boolean(form.addSecurityRecommendation) : undefined,
        codeExpirationMinutes: isAuthTemplate
          ? (String(form.codeExpirationMinutes ?? '').trim() === '' ? null : Number(form.codeExpirationMinutes))
          : undefined,
        body,
        bodyExamples: examples.map((v) => v.trim()),
        footer: form.footer.trim() || undefined,
        buttons: form.buttons.map(buildButtonPayload),
      }
      if (isEdit) {
        const result = await apiPut(
          `/whatsapp/accounts/${encodeURIComponent(form.accountId)}/templates/${encodeURIComponent(template.id)}`,
          payload,
        )
        onUpdated?.({ accountId: form.accountId, template: result?.template, result })
      } else {
        const result = await apiPost(`/whatsapp/accounts/${encodeURIComponent(form.accountId)}/templates`, payload)
        onSubmitted({ accountId: form.accountId, result })
      }
    } catch (e) {
      setError(e?.message || (isEdit ? 'Could not update the template on Meta.' : 'Could not submit the template to Meta.'))
    } finally {
      setSaving(false)
    }
  }

  useEffect(() => () => { if (form.headerPreview) URL.revokeObjectURL(form.headerPreview) }, [form.headerPreview])

  return (
    <div className="wa-modal-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget && !saving) onClose() }}>
      <div className="wa-modal wa-tpl-create-modal" role="dialog" aria-label={isEdit ? 'Edit Meta template' : 'Create Meta template'}>
        <div className="wa-modal-head">
          <div>
            <h3>{isEdit ? 'Edit Meta template' : 'Create Meta template'}</h3>
            <p className="wa-tpl-create-sub">
              {isEdit
                ? 'Saving replaces the template components on Meta. Name and language stay unchanged.'
                : 'Submit to Meta for approval. Approved templates appear in the library automatically.'}
            </p>
          </div>
          <button type="button" className="wa-icon-btn" onClick={onClose} disabled={saving} aria-label="Close"><Icon name="close" size={16} /></button>
        </div>
        <div className="wa-modal-body">
          <label className="wa-field">
            <span className="wa-label">WhatsApp account *</span>
            <select className="wa-input wa-select-input" value={form.accountId} disabled={isEdit} onChange={(e) => { setField('accountId', e.target.value); clearHeaderMedia() }}>
              {accounts.map((a) => <option key={a.id} value={String(a.id)}>{a.name}</option>)}
            </select>
          </label>
          <div className="wa-tpl-form-grid">
            <label className="wa-field">
              <span className="wa-label">Template name *</span>
              <input className="wa-input" value={form.name} readOnly={isEdit} onChange={(e) => setField('name', e.target.value)} placeholder="donor_threshold_alert" />
            </label>
            <label className="wa-field">
              <span className="wa-label">Language</span>
              <input className="wa-input" value={form.language} readOnly={isEdit} onChange={(e) => setField('language', e.target.value)} placeholder="en" />
            </label>
          </div>
          <label className="wa-field">
            <span className="wa-label">Category</span>
            <select
              className="wa-input wa-select-input"
              value={form.category}
              disabled={categoryLocked}
              title={categoryLocked ? (isAuthTemplate ? "Category of an authentication template can't be changed" : "Category of an approved template can't be changed") : undefined}
              onChange={(e) => {
                const next = e.target.value
                setForm((prev) => ({
                  ...prev,
                  category: next,
                  subCategory: next === 'UTILITY' ? (prev.subCategory || 'DEFAULT') : 'DEFAULT',
                }))
              }}
            >
              {TEMPLATE_CATEGORIES.map((c) => <option key={c} value={c}>{c.charAt(0) + c.slice(1).toLowerCase()}</option>)}
            </select>
          </label>
          {form.category === 'UTILITY' ? (
            <div className="wa-field wa-tpl-subcategory">
              <label className="wa-field" htmlFor="wa-tpl-utility-subcategory">
                <span className="wa-label">Utility sub-category</span>
                <select
                  id="wa-tpl-utility-subcategory"
                  className="wa-input wa-select-input"
                  value={form.subCategory}
                  disabled={categoryLocked}
                  onChange={(e) => setField('subCategory', e.target.value)}
                >
                  {UTILITY_SUBCATEGORIES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                </select>
              </label>
              <p className="wa-tpl-subcategory-hint">
                <strong>{utilitySubcategory.label}:</strong> {utilitySubcategory.description}
              </p>
            </div>
          ) : null}
          {isAuthTemplate ? (
            <div className="wa-tpl-auth-panel">
              <p className="wa-tpl-auth-note">
                Authentication template text is fixed by Meta. You can change the security recommendation, code expiry and copy code button label.
              </p>
              <label className="wa-tpl-auth-check">
                <input
                  type="checkbox"
                  checked={Boolean(form.addSecurityRecommendation)}
                  onChange={(e) => setField('addSecurityRecommendation', e.target.checked)}
                />
                <span>
                  <strong>Add security recommendation</strong>
                  <small>Includes “For your security, do not share this code.”</small>
                </span>
              </label>
              <label className="wa-field">
                <span className="wa-label">Code expiry (minutes, 1–90)</span>
                <input
                  className="wa-input"
                  type="number"
                  min="1"
                  max="90"
                  step="1"
                  value={form.codeExpirationMinutes}
                  onChange={(e) => setField('codeExpirationMinutes', e.target.value)}
                  placeholder="Blank = no expiry footer"
                />
              </label>
              {authHasButton ? (
                <label className="wa-field">
                  <span className="wa-label">Copy code button text</span>
                  <input
                    className="wa-input"
                    maxLength={25}
                    value={form.buttons[0]?.text || ''}
                    onChange={(e) => updateButton(0, { text: e.target.value })}
                    placeholder="Copy code"
                  />
                </label>
              ) : null}
            </div>
          ) : (
            <>
          <label className="wa-field">
            <span className="wa-label">Header</span>
            <select
              className="wa-input wa-select-input"
              value={form.headerType}
              onChange={(e) => {
                const next = e.target.value
                setForm((prev) => ({
                  ...prev,
                  headerType: next,
                  headerText: '',
                  headerHandle: '',
                  headerFileName: '',
                  headerPreview: '',
                  headerChanged: true,
                }))
              }}
            >
              {HEADER_TYPES.map((h) => <option key={h} value={h}>{h === 'NONE' ? 'No header' : h.charAt(0) + h.slice(1).toLowerCase()}</option>)}
            </select>
          </label>
          {form.headerType === 'TEXT' ? (
            <label className="wa-field">
              <span className="wa-label">Header text (max 60 chars)</span>
              <input
                className="wa-input"
                value={form.headerText}
                maxLength={60}
                onChange={(e) => setForm((prev) => ({ ...prev, headerText: e.target.value, headerChanged: true }))}
                placeholder="Donation update"
              />
            </label>
          ) : null}
          {['IMAGE', 'VIDEO', 'DOCUMENT'].includes(form.headerType) ? (
            <div className="wa-field">
              <span className="wa-label">Upload header {form.headerType.toLowerCase()} to Meta *</span>
              <input
                ref={headerFileRef}
                type="file"
                style={{ display: 'none' }}
                accept={form.headerType === 'IMAGE' ? 'image/png,image/jpeg' : form.headerType === 'VIDEO' ? 'video/mp4' : 'application/pdf'}
                onChange={onHeaderFile}
                aria-hidden="true"
                tabIndex={-1}
              />
              <div className="wa-tpl-upload-row">
                <button type="button" className="wa-btn wa-btn-ghost" onClick={() => headerFileRef.current?.click()} disabled={uploading || !form.accountId}>
                  {uploading ? 'Uploading to Meta…' : form.headerHandle ? 'Replace file' : 'Choose file'}
                </button>
                {form.headerHandle && (
                  <button type="button" className="wa-tpl-link-btn" onClick={clearHeaderMedia}>Remove</button>
                )}
                <span className="wa-tpl-upload-name">{form.headerFileName || (form.headerHandle ? 'Uploaded to Meta' : 'JPG/PNG · MP4 · PDF')}</span>
              </div>
              {form.headerPreview ? <img className="wa-tpl-upload-preview" src={form.headerPreview} alt="Header preview" /> : null}
            </div>
          ) : null}
          <div className="wa-field">
            <span className="wa-label">Body *</span>
            <div className="wa-tpl-body-editor">
              <textarea
                ref={bodyRef}
                className={`wa-input wa-tpl-body-input${bodyValidation ? ' is-invalid' : ''}`}
                rows={4}
                maxLength={BODY_VARIABLE_LIMIT}
                value={form.body}
                onChange={(e) => setField('body', e.target.value)}
                placeholder="Namaste {{1}}, your donation receipt for {{2}} is ready."
                aria-label="Template body"
              />
              <span className={`wa-tpl-body-count${form.body.length >= BODY_VARIABLE_LIMIT ? ' is-limit' : ''}`}>
                {form.body.length}/{BODY_VARIABLE_LIMIT}
              </span>
            </div>
            {bodyValidation ? <div className="wa-tpl-field-error" role="alert">{bodyValidation}</div> : null}
            <div className="wa-tpl-body-toolbar">
              <div className="wa-tpl-emoji-wrap">
                <button
                  type="button"
                  className={`wa-tpl-tool-btn${emojiOpen ? ' is-active' : ''}`}
                  aria-label="Insert emoji"
                  title="Insert emoji"
                  aria-expanded={emojiOpen}
                  onClick={() => setEmojiOpen((v) => !v)}
                >
                  ☺
                </button>
                {emojiOpen ? (
                  <div className="wa-tpl-emoji-menu" role="menu" aria-label="Emojis">
                    {BODY_EMOJIS.map((emoji) => (
                      <button
                        key={emoji}
                        type="button"
                        role="menuitem"
                        className="wa-tpl-emoji-btn"
                        onClick={() => { insertBodyText(emoji); setEmojiOpen(false) }}
                      >
                        {emoji}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
              <button type="button" className="wa-tpl-tool-btn is-bold" title="Bold" aria-label="Bold" onClick={() => wrapBodySelection('*')}>B</button>
              <button type="button" className="wa-tpl-tool-btn is-italic" title="Italic" aria-label="Italic" onClick={() => wrapBodySelection('_')}>I</button>
              <button type="button" className="wa-tpl-tool-btn is-strike" title="Strikethrough" aria-label="Strikethrough" onClick={() => wrapBodySelection('~')}>S</button>
              <button type="button" className="wa-tpl-tool-btn is-code" title="Monospace" aria-label="Monospace" onClick={() => wrapBodySelection('```')}>{'</>'}</button>
              <button type="button" className="wa-tpl-tool-btn is-add-var" title="Add variable" onClick={addBodyVariable}>+ Add variable</button>
              <span
                className="wa-tpl-info"
                tabIndex={0}
                title="WhatsApp formatting: *bold*, _italic_, ~strikethrough~, ```monospace```. Variables like {{1}} need fixed words before and after them."
                aria-label="Formatting help"
              >
                i
              </span>
            </div>
          </div>
          {varCount > 0 ? (
            <div className="wa-tpl-samples-card">
              <span className="wa-tpl-samples-title">Variable samples</span>
              <p className="wa-tpl-samples-desc">
                Add a sample for each variable so Meta can review your template. Samples are only used for review — they won't be sent to your customers. Remember not to include any customer information to protect your privacy.
              </p>
              <span className="wa-label">Body</span>
              <div className="wa-tpl-samples-list">
                {examples.map((value, index) => {
                  const empty = !String(value || '').trim()
                  return (
                    <div className="wa-tpl-sample-row" key={index}>
                      <span className="wa-tpl-sample-token">{`{{${index + 1}}}`}</span>
                      <div className="wa-tpl-sample-control">
                        <input
                          className={`wa-input wa-tpl-sample-input${empty ? ' is-invalid' : ''}`}
                          value={value}
                          onChange={(e) => setExample(index, e.target.value)}
                          placeholder={`Enter content for {{${index + 1}}}`}
                          aria-label={`Sample value for {{${index + 1}}}`}
                        />
                        {empty ? <span className="wa-tpl-sample-error">Add sample text</span> : null}
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          ) : null}
          <label className="wa-field">
            <span className="wa-label">Footer (optional)</span>
            <input className="wa-input" value={form.footer} maxLength={60} onChange={(e) => setField('footer', e.target.value)} placeholder="Thank you for supporting us" />
          </label>
          <div className="wa-tpl-buttons-head">
            <span className="wa-label">Buttons ({form.buttons.length}/3)</span>
            {form.buttons.length < 3 ? <button type="button" className="wa-tpl-link-btn" onClick={addButton}>+ Add button</button> : null}
          </div>
          {form.buttons.map((btn, index) => (
            <div className="wa-tpl-btn-row" key={index}>
              <select
                className="wa-input wa-select-input wa-tpl-btn-type"
                value={btn.type}
                onChange={(e) => changeButtonType(index, e.target.value)}
              >
                {BUTTON_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
              </select>
              {buttonNeedsText(btn.type) ? (
                <input
                  className="wa-input"
                  value={btn.text || ''}
                  onChange={(e) => updateButton(index, { text: e.target.value })}
                  placeholder="Button label"
                  maxLength={25}
                />
              ) : null}
              <button type="button" className="wa-tpl-link-btn is-danger" onClick={() => removeButton(index)} aria-label="Remove button">Remove</button>
              {btn.type === 'URL' ? (
                <input
                  className="wa-input wa-tpl-btn-extra"
                  value={btn.url || ''}
                  onChange={(e) => updateButton(index, { url: e.target.value })}
                  placeholder="https://example.com/receipt"
                />
              ) : null}
              {btn.type === 'URL' && /\{\{\d+\}\}/.test(String(btn.url || '')) ? (
                <input
                  className="wa-input wa-tpl-btn-extra"
                  value={btn.example || ''}
                  onChange={(e) => updateButton(index, { example: e.target.value })}
                  placeholder="Sample URL (for Meta approval)"
                />
              ) : null}
              {btn.type === 'PHONE_NUMBER' ? (
                <input
                  className="wa-input wa-tpl-btn-extra"
                  value={btn.phone || ''}
                  onChange={(e) => updateButton(index, { phone: e.target.value })}
                  placeholder="91 98765 43210"
                />
              ) : null}
              {btn.type === 'FLOW' ? (
                <>
                  <input
                    className="wa-input wa-tpl-btn-extra"
                    value={btn.flowId || ''}
                    onChange={(e) => updateButton(index, { flowId: e.target.value })}
                    placeholder="Flow ID (or fill Flow name below)"
                  />
                  <input
                    className="wa-input wa-tpl-btn-extra"
                    value={btn.flowName || ''}
                    onChange={(e) => updateButton(index, { flowName: e.target.value })}
                    placeholder="Flow name"
                  />
                </>
              ) : null}
              {btn.type === 'COPY_CODE' ? (
                <input
                  className="wa-input wa-tpl-btn-extra"
                  value={btn.example || ''}
                  onChange={(e) => updateButton(index, { example: e.target.value })}
                  placeholder="Example offer code for approval (e.g. SAVE20)"
                  maxLength={20}
                />
              ) : null}
              {btn.type === 'PAYMENT_REQUEST' ? (
                <>
                  <select
                    className="wa-input wa-select-input wa-tpl-btn-extra"
                    value={btn.paymentType || 'payment_link'}
                    onChange={(e) => updateButton(index, { paymentType: e.target.value })}
                    aria-label="Payment request type"
                  >
                    {PAYMENT_TYPES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
                  </select>
                  {btn.paymentType !== 'offsite_card_pay' ? (
                    <input
                      className="wa-input wa-tpl-btn-extra"
                      value={btn.paymentValue || ''}
                      onChange={(e) => updateButton(index, { paymentValue: e.target.value })}
                      placeholder={PAYMENT_TYPES.find((p) => p.value === btn.paymentType)?.placeholder || 'Payment detail'}
                    />
                  ) : null}
                </>
              ) : null}
              {btn.type === 'REQUEST_CONTACT_INFO' ? (
                <span className="wa-tpl-btn-fixed-note">Fixed button text: Share Contact Info</span>
              ) : null}
            </div>
          ))}
            </>
          )}
          <div className="wa-tpl-create-preview">
            <span className="wa-label">Preview</span>
            <div className="wa-template-preview">
              <TemplatePreviewBubble template={previewTemplate} params={previewParams} mediaUrlOverride={form.headerPreview} />
            </div>
          </div>
          {['IMAGE', 'VIDEO', 'DOCUMENT'].includes(form.headerType) && !form.headerHandle ? (
            <div className="wa-tpl-preview-upload">
              <span>Header {form.headerType.toLowerCase()} is not uploaded to Meta yet.</span>
              <button
                type="button"
                className="wa-btn wa-btn-ghost"
                onClick={() => headerFileRef.current?.click()}
                disabled={uploading || !form.accountId}
              >
                {uploading ? 'Uploading to Meta…' : `Upload ${form.headerType.toLowerCase()}`}
              </button>
            </div>
          ) : null}
          {error ? <div className="wa-tpl-form-error" role="alert">{error}</div> : null}
        </div>
        <div className="wa-modal-foot">
          <button type="button" className="wa-btn wa-btn-ghost" onClick={onClose} disabled={saving}>Cancel</button>
          <button type="button" className="wa-btn wa-btn-primary" onClick={submit} disabled={saving || uploading}>
            {saving
              ? (isEdit ? 'Saving to Meta…' : 'Submitting to Meta…')
              : (isEdit ? 'Save changes' : 'Submit to Meta')}
          </button>
        </div>
      </div>
    </div>
  )
}

export default function SocialWhatsAppBulk({ view = 'chat', onViewChange } = {}) {
  const [accounts, setAccounts] = useState([])
  const [threads, setThreads] = useState([])
  const [loadingThreads, setLoadingThreads] = useState(true)
  const [search, setSearch] = useState('')
  const [accountFilter, setAccountFilter] = useState('all')
  const [triage, setTriage] = useState('all')
  const [selected, setSelected] = useState(null)
  const [messages, setMessages] = useState([])
  const [loadingMsgs, setLoadingMsgs] = useState(false)
  const [msgError, setMsgError] = useState('')
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [toast, setToast] = useState('')
  const [quickOpen, setQuickOpen] = useState(false)
  const [templateView, setTemplateView] = useState('list')
  const [createOpen, setCreateOpen] = useState(false)
  const [editTemplate, setEditTemplate] = useState(null)
  const [templates, setTemplates] = useState([])
  const [templatesLoading, setTemplatesLoading] = useState(false)
  const [templatesError, setTemplatesError] = useState('')
  const [templateSearch, setTemplateSearch] = useState('')
  const [selectedTemplate, setSelectedTemplate] = useState(null)
  const [templateParams, setTemplateParams] = useState([])
  const [templateButtonValues, setTemplateButtonValues] = useState({})
  const [templateSending, setTemplateSending] = useState(false)
  const [accountTemplates, setAccountTemplates] = useState([])
  const [accountTemplatesLoading, setAccountTemplatesLoading] = useState(false)
  const [accountTemplatesError, setAccountTemplatesError] = useState('')
  const [templateAccountIdOverride, setTemplateAccountIdOverride] = useState('')
  const [newOpen, setNewOpen] = useState(false)
  const [newPhone, setNewPhone] = useState('')
  const [newName, setNewName] = useState('')
  const [newAccountId, setNewAccountId] = useState('')
  const fileRef = useRef(null)
  const streamRef = useRef(null)
  const toastTimer = useRef(null)
  const quickRef = useRef(null)
  const prevTemplateStatusesRef = useRef(new Map())

  useEffect(() => {
    const onDown = (e) => {
      if (quickRef.current && !quickRef.current.contains(e.target)) setQuickOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [])

  useEffect(() => {
    setQuickOpen(false)
    // Selecting a recipient from the Templates tab must not close the template detail.
    if (view !== 'templates') setSelectedTemplate(null)
  }, [selected?.threadKey, view])

  const notify = useCallback((msg) => {
    setToast(msg)
    if (toastTimer.current) window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToast(''), 3500)
  }, [])
  useEffect(() => () => { if (toastTimer.current) window.clearTimeout(toastTimer.current) }, [])

  useEffect(() => {
    apiGet('/whatsapp/accounts')
      .then((d) => {
        const list = Array.isArray(d) ? d : []
        setAccounts(list)
        const def = list.find((a) => a.is_default) || list[0]
        if (def) setNewAccountId((cur) => cur || String(def.id))
      })
      .catch(() => setAccounts([]))
  }, [])

  const loadThreads = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoadingThreads(true)
    try {
      let list = []
      if (accountFilter === 'all') {
        try {
          const data = await apiGet('/whatsapp/chats')
          list = Array.isArray(data) ? data : []
        } catch {
          list = []
        }
        // Fallback: if the combined endpoint returns nothing, fetch every
        // account's chats individually and merge them so "All accounts" works.
        if (list.length === 0 && accounts.length > 0) {
          const results = await Promise.allSettled(accounts.map(async (acc) => {
            const data = await apiGet(`/whatsapp/chats?accountId=${encodeURIComponent(acc.id)}`)
            return (Array.isArray(data) ? data : []).map((t) => ({
              ...t,
              accountId: t.accountId || acc.id,
              accountName: t.accountName || acc.name || '',
              project: t.project || acc.project || '',
            }))
          }))
          const merged = new Map()
          for (const result of results) {
            if (result.status !== 'fulfilled') continue
            for (const thread of result.value) {
              const key = thread.threadKey || `${thread.phone}-${thread.accountId || thread.project || 'unknown'}`
              merged.set(key, thread)
            }
          }
          list = [...merged.values()]
        }
      } else {
        const data = await apiGet(`/whatsapp/chats?accountId=${encodeURIComponent(accountFilter)}`)
        list = Array.isArray(data) ? data : []
      }
      const accountById = new Map(accounts.map((a) => [String(a.id), a]))
      list = list.map((t) => {
        const acc = t.accountId ? accountById.get(String(t.accountId)) : null
        return {
          ...t,
          accountName: t.accountName || acc?.name || '',
          project: t.project || acc?.project || '',
        }
      })
      setThreads(list)
      setSelected((prev) => (prev ? (list.find((t) => t.threadKey === prev.threadKey) || prev) : prev))
    } catch {
      if (!silent) setThreads([])
    } finally {
      if (!silent) setLoadingThreads(false)
    }
  }, [accountFilter, accounts])

  useEffect(() => {
    loadThreads()
    const id = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
      loadThreads({ silent: true })
    }, 5000)
    return () => window.clearInterval(id)
  }, [loadThreads])

  const loadMessages = useCallback(async ({ silent = false } = {}) => {
    if (!selected?.phone) return
    if (!silent) { setLoadingMsgs(true); setMsgError('') }
    try {
      const qs = selected.accountId ? `?accountId=${encodeURIComponent(selected.accountId)}` : ''
      const data = await apiGet(`/whatsapp/conversations/${encodeURIComponent(selected.phone)}${qs}`)
      setMessages(Array.isArray(data?.messages) ? data.messages : [])
      setMsgError('')
    } catch (e) {
      if (!silent) { setMessages([]); setMsgError(e?.message || 'Failed to load messages') }
    } finally {
      if (!silent) setLoadingMsgs(false)
    }
  }, [selected?.phone, selected?.accountId])

  useEffect(() => {
    if (!selected) { setMessages([]); return undefined }
    loadMessages()
    const id = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
      loadMessages({ silent: true })
    }, 4000)
    return () => window.clearInterval(id)
  }, [loadMessages, selected])

  const templateAccountId = templateAccountIdOverride
    || (selected?.accountId
      ? String(selected.accountId)
      : (accounts[0]?.id ? String(accounts[0].id) : ''))

  const loadApprovedTemplates = useCallback(async ({ silent = false } = {}) => {
    if (!templateAccountId) { setTemplates([]); return }
    if (!silent) setTemplatesLoading(true)
    setTemplatesError('')
    try {
      const data = await apiGet(`/whatsapp/templates?accountId=${encodeURIComponent(templateAccountId)}`)
      setTemplates(Array.isArray(data) ? data : [])
      setTemplatesError('')
    } catch (e) {
      setTemplates([])
      if (!silent) setTemplatesError(e?.message || 'Could not load templates')
    } finally {
      if (!silent) setTemplatesLoading(false)
    }
  }, [templateAccountId])

  const loadAccountTemplates = useCallback(async ({ silent = false } = {}) => {
    if (!templateAccountId) return
    if (!silent) setAccountTemplatesLoading(true)
    try {
      const data = await apiGet(`/whatsapp/accounts/${encodeURIComponent(templateAccountId)}/templates`)
      const list = Array.isArray(data) ? data : []
      const newlyApproved = []
      const nextStatuses = new Map()
      for (const tpl of list) {
        const key = `${tpl.name}::${tpl.language || ''}`
        const status = String(tpl.status || '').toUpperCase()
        const prev = prevTemplateStatusesRef.current.get(key)
        if (prev && prev !== 'APPROVED' && status === 'APPROVED') newlyApproved.push(tpl.name)
        nextStatuses.set(key, status)
      }
      prevTemplateStatusesRef.current = nextStatuses
      setAccountTemplates(list)
      setAccountTemplatesError('')
      if (newlyApproved.length) {
        notify(`${newlyApproved.join(', ')} approved and ready to send`)
        loadApprovedTemplates({ silent: true })
      }
    } catch (e) {
      if (!silent) setAccountTemplatesError(e?.message || 'Could not load template statuses')
    } finally {
      if (!silent) setAccountTemplatesLoading(false)
    }
  }, [templateAccountId, loadApprovedTemplates, notify])

  useEffect(() => {
    if (view !== 'templates') return
    loadApprovedTemplates()
    loadAccountTemplates()
  }, [view, templateView, templateAccountId, loadApprovedTemplates, loadAccountTemplates])

  useEffect(() => {
    prevTemplateStatusesRef.current = new Map()
    setAccountTemplates([])
    setSelectedTemplate(null)
    setTemplateParams([])
    setTemplateButtonValues({})
  }, [templateAccountId])

  // Poll Meta approval status while the Templates tab is open, so a PENDING
  // template becomes sendable automatically once Meta approves it.
  useEffect(() => {
    if (view !== 'templates') return undefined
    const id = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
      loadAccountTemplates({ silent: true })
      if (templateView !== 'status') loadApprovedTemplates({ silent: true })
    }, 20000)
    return () => window.clearInterval(id)
  }, [view, templateView, loadAccountTemplates, loadApprovedTemplates])

  useEffect(() => {
    const el = streamRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [messages, selected])

  const selectThread = (thread) => {
    setSelected(thread)
    setText('')
    setThreads((prev) => prev.map((t) => (t.threadKey === thread.threadKey ? { ...t, unreadCount: 0 } : t)))
    const qs = thread.accountId ? `?accountId=${encodeURIComponent(thread.accountId)}` : ''
    apiPost(`/whatsapp/chats/${encodeURIComponent(thread.phone)}/read${qs}`, {}).catch(() => {})
  }

  const closeThread = () => { setSelected(null); setMessages([]); setText('') }

  const sendMessage = async () => {
    const body = text.trim()
    if (!body || !selected || sending) return
    setSending(true)
    try {
      await apiPost('/whatsapp/send-text', { to: selected.phone, text: body, accountId: selected.accountId || undefined })
      setText('')
      await loadMessages({ silent: true })
      loadThreads({ silent: true })
    } catch (e) {
      notify(e?.message || 'Could not send the message.')
    } finally {
      setSending(false)
    }
  }

  const onAttach = async (event) => {
    const file = event.target.files?.[0]
    if (event.target) event.target.value = ''
    if (!file || !selected || uploading) return
    setUploading(true)
    try {
      const fd = new FormData()
      fd.append('file', file)
      const uploaded = await apiUpload('/upload', fd)
      const mediaUrl = uploaded?.url
      if (!mediaUrl) throw new Error('Upload failed')
      const mediaType = file.type.startsWith('image/') ? 'image'
        : file.type.startsWith('video/') ? 'video'
          : file.type.startsWith('audio/') ? 'audio' : 'document'
      await apiPost('/whatsapp/send-media', {
        to: selected.phone, mediaUrl, mediaType, mediaMimeType: file.type || null,
        caption: text.trim(), accountId: selected.accountId || undefined,
      })
      setText('')
      await loadMessages({ silent: true })
      loadThreads({ silent: true })
    } catch (e) {
      notify(e?.message || 'Could not send the attachment.')
    } finally {
      setUploading(false)
    }
  }

  const pickTemplate = (template) => {
    setSelectedTemplate(template)
    setTemplateParams(templateVariables(template).map(() => ''))
    setTemplateButtonValues({})
  }

  const backToTemplateList = () => {
    setSelectedTemplate(null)
    setTemplateView('list')
    setTemplateParams([])
    setTemplateButtonValues({})
  }

  const sendTemplate = async () => {
    if (!selected || !selectedTemplate || templateSending) return
    const variables = templateVariables(selectedTemplate)
    if (variables.length && templateParams.some((value) => !String(value).trim())) {
      notify('Fill every template variable before sending.')
      return
    }
    const urlButtons = dynamicUrlButtonsFor(selectedTemplate)
    if (urlButtons.some((button) => !String(templateButtonValues?.[button.index] ?? '').trim())) {
      notify('Enter a value for each URL button parameter before sending.')
      return
    }
    setTemplateSending(true)
    try {
      const header = templateHeaderOf(selectedTemplate)
      await apiPost('/whatsapp/send-bulk-template', {
        accountId: templateAccountId || undefined,
        to: selected.phone,
        templateName: selectedTemplate.name,
        templateLang: selectedTemplate.language || 'en',
        parameters: templateParams.map((value) => String(value).trim()),
        parameterNames: variables.map((variable) => variable.name || null),
        buttonParameters: urlButtons.map((button) => ({
          index: button.index,
          text: String(templateButtonValues?.[button.index] ?? '').trim(),
        })),
        headerFormat: header?.format ? String(header.format).toUpperCase() : undefined,
        recipientName: selected.recipientName || undefined,
      })
      setSelectedTemplate(null)
      setTemplateView('list')
      setTemplateParams([])
      setTemplateButtonValues({})
      notify('Template sent')
      await loadMessages({ silent: true })
      loadThreads({ silent: true })
      if (view === 'templates') onViewChange?.('chat')
    } catch (e) {
      notify(e?.message || 'Could not send the template.')
    } finally {
      setTemplateSending(false)
    }
  }

  const openCreateTemplate = () => {
    setSelectedTemplate(null)
    setTemplateView('status')
    setCreateOpen(true)
  }

  const handleTemplateSubmitted = async ({ accountId, result }) => {
    setCreateOpen(false)
    setTemplateView('status')
    notify(`"${result?.name || 'Template'}" submitted to Meta (${statusLabelOf(result?.status || 'PENDING')}).`)
    if (String(accountId) === templateAccountId) {
      await loadAccountTemplates({ silent: true })
    }
  }

  const openEditTemplate = async (tpl) => {
    if (!templateAccountId) { notify('Select a WhatsApp account first.'); return }
    if (!tpl?.name) return
    let full = accountTemplates.find((row) => (
      row.name === tpl.name && String(row.language || 'en') === String(tpl.language || 'en')
    ))
    if (!full?.id) {
      try {
        const list = await apiGet(`/whatsapp/accounts/${encodeURIComponent(templateAccountId)}/templates`)
        const rows = Array.isArray(list) ? list : []
        setAccountTemplates(rows)
        full = rows.find((row) => row.name === tpl.name && String(row.language || 'en') === String(tpl.language || 'en'))
      } catch (e) {
        notify(e?.message || 'Could not load template details from Meta.')
        return
      }
    }
    if (!full?.id) {
      notify('Could not find this template on Meta. Refresh and try again.')
      return
    }
    const status = String(full.status || tpl.status || '').toUpperCase()
    if (!EDITABLE_TEMPLATE_STATUSES.has(status)) {
      notify(`Templates with status ${status.toLowerCase() || 'unknown'} can't be edited.`)
      return
    }
    const editable = { ...tpl, ...full, id: full.id, status }
    if (!isTemplateEditableInForm(editable)) {
      notify('This template uses components that cannot be edited from this screen.')
      return
    }
    setCreateOpen(false)
    setEditTemplate(editable)
  }

  const handleTemplateUpdated = async ({ accountId, template: updated }) => {
    setEditTemplate(null)
    const updatedStatus = String(updated?.status || 'APPROVED').toUpperCase()
    const updatedName = updated?.name || 'Template'
    notify(updatedStatus === 'APPROVED'
      ? `"${updatedName}" updated on Meta`
      : `"${updatedName}" updated — Meta status: ${statusLabelOf(updatedStatus)}`)
    if (updatedStatus !== 'APPROVED') {
      setSelectedTemplate(null)
    } else if (updated?.name) {
      setSelectedTemplate((prev) => {
        if (!prev) return prev
        if (prev.name !== updated.name || String(prev.language || 'en') !== String(updated.language || 'en')) return prev
        return { ...prev, ...updated }
      })
    }
    if (String(accountId) === templateAccountId) {
      await Promise.all([loadAccountTemplates({ silent: true }), loadApprovedTemplates({ silent: true })])
    }
  }

  const deleteAccountTemplate = async (name) => {
    if (!templateAccountId || !window.confirm(`Delete template "${name}" from Meta?`)) return
    try {
      await apiDelete(`/whatsapp/accounts/${encodeURIComponent(templateAccountId)}/templates/${encodeURIComponent(name)}`)
      for (const key of prevTemplateStatusesRef.current.keys()) {
        if (key.startsWith(`${name}::`)) prevTemplateStatusesRef.current.delete(key)
      }
      notify(`Template "${name}" deleted`)
      await Promise.all([loadAccountTemplates({ silent: true }), loadApprovedTemplates({ silent: true })])
    } catch (e) {
      notify(e?.message || 'Could not delete the template.')
    }
  }

  const pickApprovedTemplate = (tpl) => {
    pickTemplate(tpl)
  }

  const exportReplies = () => {
    const today = new Date().toISOString().slice(0, 10)
    const rows = threads.filter((t) => t.hasReply)
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`
    const csv = ['Phone,Name,Account,RepliedAt,ReplyMessage']
      .concat(rows.map((t) => [esc(t.phone), esc(t.recipientName || t.phone), esc(t.accountName || t.project || ''), esc(t.lastReplyAt || ''), esc(t.replyText || '')].join(',')))
      .join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `whatsapp_replies_${today}.csv`
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
    notify(`${rows.length} replies exported.`)
  }

  const openNewChat = () => {
    setNewPhone('')
    setNewName('')
    setNewOpen(true)
  }

  const createNewChat = () => {
    const phone = newPhone.trim()
    const digits = phone.replace(/\D/g, '')
    if (digits.length < 10) { notify('Enter a valid phone number with country code.'); return }
    const acc = accounts.find((a) => String(a.id) === String(newAccountId))
    const thread = {
      phone,
      recipientName: newName.trim(),
      accountId: acc?.id || (accounts[0]?.id ?? null),
      accountName: acc?.name || accounts[0]?.name || '',
      project: acc?.project || accounts[0]?.project || '',
      lastMessage: '',
      lastAt: new Date().toISOString(),
      direction: 'outbound',
      threadKey: `${digits}::${acc?.id || accounts[0]?.id || 'unknown'}`,
    }
    setThreads((prev) => [thread, ...prev.filter((t) => t.threadKey !== thread.threadKey)])
    setSelected(thread)
    setNewOpen(false)
  }

  const counts = useMemo(() => ({
    all: threads.length,
    unread: threads.filter((t) => Number(t.unreadCount) > 0).length,
    requests: threads.filter((t) => t.hasReply && /80g|pan|receipt/i.test(String(t.replyText || t.lastMessage || ''))).length,
  }), [threads])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return threads
      .filter((t) => {
        if (triage === 'unread' && !(Number(t.unreadCount) > 0)) return false
        if (triage === 'requests' && !(t.hasReply && /80g|pan|receipt/i.test(String(t.replyText || t.lastMessage || '')))) return false
        if (!q) return true
        return [t.phone, t.recipientName, t.lastMessage, t.replyText, t.accountName, t.project]
          .some((v) => String(v || '').toLowerCase().includes(q))
      })
      .sort((a, b) => new Date(b.lastAt) - new Date(a.lastAt))
  }, [threads, search, triage])

  const groupedMessages = useMemo(() => {
    const out = []
    let lastKey = ''
    for (const m of messages) {
      const k = dayKeyOf(m.created_at)
      if (k !== lastKey) {
        out.push({ type: 'day', key: `day-${k}-${out.length}`, label: dayLabelOf(m.created_at) })
        lastKey = k
      }
      out.push({ type: 'msg', key: m.id || `m-${out.length}`, m })
    }
    return out
  }, [messages])

  const filteredTemplates = useMemo(() => {
    const q = templateSearch.trim().toLowerCase()
    if (!q) return templates
    return templates.filter((tpl) => [tpl.name, tpl.language, templateBodyOf(tpl)]
      .some((value) => String(value || '').toLowerCase().includes(q)))
  }, [templates, templateSearch])

  const templateStatusCounts = useMemo(() => ({
    pending: accountTemplates.filter((t) => String(t.status || '').toUpperCase() === 'PENDING').length,
    rejected: accountTemplates.filter((t) => String(t.status || '').toUpperCase() === 'REJECTED').length,
    approved: accountTemplates.filter((t) => String(t.status || '').toUpperCase() === 'APPROVED').length,
  }), [accountTemplates])

  const activeChip = selected ? statusChipOf(selected) : ''
  const threadKeyOf = (t) => t.threadKey || `${t.phone}-${t.accountId || t.project || 'unknown'}`

  return (
    <div className="social-wa">
      {toast && <div className="wa-toast" role="status">{toast}</div>}

      {view === 'templates' ? (
        <div className="wa-tpl-page">
          <section className="wa-card wa-tpl-page-card" aria-label="WhatsApp Templates">
            <div className="wa-tpl-page-head">
              <div className="wa-tpl-page-title">
                <h2>WhatsApp Templates</h2>
                <p>
                  {selectedTemplate
                    ? `${selectedTemplate.name} · ${selectedTemplate.language || 'en'} · approved`
                    : `${templateStatusCounts.approved} approved · ${templateStatusCounts.pending} pending${templateStatusCounts.rejected ? ` · ${templateStatusCounts.rejected} rejected` : ''}`}
                </p>
              </div>
              <div className="wa-tpl-page-actions">
                <select
                  className="wa-select wa-account-filter"
                  aria-label="Template account"
                  value={templateAccountId}
                  onChange={(e) => setTemplateAccountIdOverride(e.target.value)}
                >
                  {accounts.length === 0 ? <option value="">Loading accounts…</option> : null}
                  {accounts.map((a) => <option key={a.id} value={String(a.id)}>{a.name}</option>)}
                </select>
                <button
                  type="button"
                  className="wa-icon-btn"
                  aria-label="Refresh templates"
                  title="Refresh templates"
                  onClick={() => { loadApprovedTemplates(); loadAccountTemplates() }}
                >
                  <Icon name="refresh" size={17} />
                </button>
                <button type="button" className="wa-btn wa-btn-primary wa-tpl-new-btn" onClick={openCreateTemplate}>
                  + Create template
                </button>
              </div>
            </div>

            {!selectedTemplate ? (
              <div className="wa-tpl-view-switch" role="tablist" aria-label="Template views">
                <button
                  type="button"
                  role="tab"
                  aria-selected={templateView === 'list'}
                  className={`wa-tpl-view-btn${templateView === 'list' ? ' is-active' : ''}`}
                  onClick={() => setTemplateView('list')}
                >
                  <Icon name="template" size={15} />
                  Approved library
                  <span className="wa-tpl-view-count">{templates.length}</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={templateView === 'status'}
                  className={`wa-tpl-view-btn${templateView === 'status' ? ' is-active' : ''}`}
                  onClick={() => setTemplateView('status')}
                >
                  <Icon name="tick" size={15} />
                  Approval status
                  {templateStatusCounts.pending > 0 ? (
                    <span className="wa-tpl-view-count is-pending">{templateStatusCounts.pending} pending</span>
                  ) : null}
                </button>
              </div>
            ) : null}

            {selectedTemplate ? (
              <div className="wa-tpl-detail-layout">
                <div className="wa-tpl-detail-preview">
                  <span className="wa-label">Preview</span>
                  <div className="wa-template-preview">
                    <TemplatePreviewBubble template={selectedTemplate} params={templateParams} />
                  </div>
                </div>
                <div className="wa-tpl-detail-form">
                  <div className="wa-tpl-detail-top">
                    <button type="button" className="wa-tpl-link-btn" onClick={backToTemplateList}>← Back to approved library</button>
                    <button type="button" className="wa-tpl-link-btn" onClick={() => openEditTemplate(selectedTemplate)}>
                      <Icon name="edit" size={12} />
                      Edit template
                    </button>
                  </div>
                  <div className="wa-tpl-detail-title">
                    <h3>{selectedTemplate.name}</h3>
                    <span className="wa-template-item-meta">{selectedTemplate.language || 'en'} · approved</span>
                  </div>
                  <label className="wa-template-field">
                    <span>Send to chat</span>
                    <select
                      className="wa-input wa-select-input"
                      value={selected ? threadKeyOf(selected) : ''}
                      onChange={(e) => {
                        const next = threads.find((t) => threadKeyOf(t) === e.target.value)
                        if (next) selectThread(next)
                      }}
                    >
                      <option value="">Select a recipient chat…</option>
                      {threads.map((t) => (
                        <option key={threadKeyOf(t)} value={threadKeyOf(t)}>
                          {t.recipientName || formatPhone(t.phone)} · {formatPhone(t.phone)}{(t.accountName || t.project) ? ` · ${t.accountName || t.project}` : ''}
                        </option>
                      ))}
                    </select>
                  </label>
                  {!selected ? (
                    <div className="wa-tpl-detail-note">
                      Select a recipient chat above, or pick one from the Chat tab. Sending uses {accounts.find((a) => String(a.id) === String(templateAccountId))?.name || 'the selected account'}.
                    </div>
                  ) : null}
                  {templateVariables(selectedTemplate).map((variable, index) => (
                    <label className="wa-template-field" key={variable.key}>
                      <span>{`Variable {{${variable.label}}}`}</span>
                      <input
                        className="wa-input"
                        value={templateParams[index] || ''}
                        onChange={(e) => {
                          const next = [...templateParams]
                          next[index] = e.target.value
                          setTemplateParams(next)
                        }}
                        placeholder={`Value for {{${variable.label}}}`}
                      />
                    </label>
                  ))}
                  {dynamicUrlButtonsFor(selectedTemplate).map((button) => (
                    <label className="wa-template-field" key={`${button.index}-${button.text || ''}`}>
                      <span>{button.text ? `URL button — ${button.text}` : `URL button ${button.index + 1}`}</span>
                      <input
                        className="wa-input"
                        value={templateButtonValues?.[button.index] ?? ''}
                        onChange={(e) => setTemplateButtonValues((prev) => ({ ...prev, [button.index]: e.target.value }))}
                        placeholder={button.url || 'Button link value'}
                      />
                    </label>
                  ))}
                  <div className="wa-template-actions">
                    <button type="button" className="wa-btn wa-btn-ghost" onClick={backToTemplateList}>Back</button>
                    <button
                      type="button"
                      className="wa-btn wa-btn-primary"
                      onClick={sendTemplate}
                      disabled={!selected || templateSending}
                    >
                      {templateSending ? 'Sending…' : selected ? `Send to ${selected.recipientName || formatPhone(selected.phone)}` : 'Select a chat to send'}
                    </button>
                  </div>
                </div>
              </div>
            ) : templateView === 'status' ? (
              <div className="wa-tpl-status-panel wa-tpl-status-page">
                <div className="wa-tpl-status-bar">
                  <span>Meta approval status · auto-checking every 20s</span>
                  <button type="button" className="wa-tpl-link-btn" onClick={() => loadAccountTemplates()} disabled={accountTemplatesLoading}>
                    {accountTemplatesLoading ? 'Checking…' : 'Check status'}
                  </button>
                </div>
                <div className="wa-template-list wa-tpl-page-list">
                  {accountTemplatesLoading && <div className="wa-template-note">Checking Meta for approval status…</div>}
                  {!accountTemplatesLoading && accountTemplatesError && (
                    <div className="wa-template-note is-error">{accountTemplatesError}</div>
                  )}
                  {!accountTemplatesLoading && !accountTemplatesError && accountTemplates.length === 0 && (
                    <div className="wa-template-note">No templates submitted for this account yet. Click “+ Create template” to submit one to Meta.</div>
                  )}
                  {!accountTemplatesLoading && !accountTemplatesError && accountTemplates.map((tpl) => {
                    const status = String(tpl.status || '').toUpperCase()
                    const isApproved = status === 'APPROVED'
                    const body = templateBodyOf(tpl)
                    return (
                      <div className="wa-tpl-status-item" key={`${tpl.name}-${tpl.language || 'en'}`}>
                        <div className="wa-tpl-status-top">
                          <span className="wa-tpl-status-name">{tpl.name}</span>
                          <span className={`wa-tpl-status-pill ${statusClassOf(status)}`}>{statusLabelOf(status)}</span>
                        </div>
                        <span className="wa-template-item-meta">{tpl.language || 'en'} · {tpl.category || 'UTILITY'}</span>
                        {body ? <span className="wa-template-item-snippet">{body}</span> : null}
                        {rejectionReasonOf(tpl.rejection_reason) ? (
                          <div className="wa-tpl-reject-reason">
                            <strong>Why rejected:</strong> {rejectionReasonOf(tpl.rejection_reason)}
                          </div>
                        ) : null}
                        <div className="wa-tpl-status-actions">
                          <div className="wa-tpl-status-action-group">
                            {isApproved ? (
                              <button type="button" className="wa-tpl-link-btn" onClick={() => pickApprovedTemplate(tpl)}>
                                Use template
                              </button>
                            ) : null}
                            {EDITABLE_TEMPLATE_STATUSES.has(status) ? (
                              <button type="button" className="wa-tpl-link-btn" onClick={() => openEditTemplate(tpl)}>
                                <Icon name="edit" size={12} />
                                Edit
                              </button>
                            ) : null}
                            {status === 'PENDING' ? (
                              <span className="wa-tpl-status-hint">Meta review in progress · auto-checking</span>
                            ) : null}
                          </div>
                          <button type="button" className="wa-tpl-link-btn is-danger" onClick={() => deleteAccountTemplate(tpl.name)}>
                            Delete
                          </button>
                        </div>
                      </div>
                    )
                  })}
                </div>
                <div className="wa-tpl-status-foot">
                  <button type="button" className="wa-btn wa-btn-ghost" onClick={() => setTemplateView('list')}>Approved library</button>
                  <button type="button" className="wa-btn wa-btn-primary" onClick={openCreateTemplate}>+ Create template</button>
                </div>
              </div>
            ) : (
              <>
                <div className="wa-template-search wa-tpl-page-search">
                  <Icon name="search" size={15} />
                  <input
                    type="search"
                    value={templateSearch}
                    onChange={(e) => setTemplateSearch(e.target.value)}
                    placeholder="Search approved templates by name or text…"
                    aria-label="Search templates"
                  />
                </div>
                <div className="wa-template-list wa-tpl-card-grid">
                  {templatesLoading && <div className="wa-template-note">Loading templates…</div>}
                  {!templatesLoading && templatesError && <div className="wa-template-note is-error">{templatesError}</div>}
                  {!templatesLoading && !templatesError && templates.length === 0 && (
                    <div className="wa-template-note">
                      No approved templates for this account. Create one and submit it to Meta — it will appear here automatically after approval.
                    </div>
                  )}
                  {!templatesLoading && !templatesError && templates.length > 0 && filteredTemplates.length === 0 && (
                    <div className="wa-template-note">No templates match your search.</div>
                  )}
                  {!templatesLoading && !templatesError && filteredTemplates.map((tpl) => {
                    const thumb = templateMediaPreviewUrl(tpl)
                    const format = String(templateHeaderOf(tpl)?.format || '').toUpperCase()
                    const body = templateBodyOf(tpl)
                    return (
                      <div className="wa-template-card" key={`${tpl.name}-${tpl.language || 'en'}`}>
                        <button
                          type="button"
                          className="wa-template-item"
                          onClick={() => pickTemplate(tpl)}
                        >
                          {format === 'IMAGE' && thumb ? (
                            <span className="wa-template-thumb">
                              <img
                                src={thumb}
                                alt=""
                                loading="lazy"
                                onError={(e) => { const box = e.currentTarget.parentElement; if (box) box.style.display = 'none' }}
                              />
                            </span>
                          ) : null}
                          <span className="wa-template-item-body">
                            <span className="wa-template-item-name">{tpl.name}</span>
                            <span className="wa-template-item-meta">{tpl.language || 'en'} · approved</span>
                            {body ? <span className="wa-template-item-snippet">{body}</span> : null}
                          </span>
                        </button>
                        <button
                          type="button"
                          className="wa-tpl-edit-btn"
                          onClick={() => openEditTemplate(tpl)}
                          aria-label={`Edit template ${tpl.name}`}
                          title={`Edit ${tpl.name}`}
                        >
                          <Icon name="edit" size={12} />
                          Edit
                        </button>
                      </div>
                    )
                  })}
                </div>
                <div className="wa-tpl-status-foot">
                  <span className="wa-tpl-foot-hint">Approved templates become sendable automatically.</span>
                  <button type="button" className="wa-btn wa-btn-ghost" onClick={() => setTemplateView('status')}>
                    Approval status{templateStatusCounts.pending > 0 ? ` (${templateStatusCounts.pending} pending)` : ''}
                  </button>
                  <button type="button" className="wa-btn wa-btn-primary" onClick={openCreateTemplate}>+ Create template</button>
                </div>
              </>
            )}
          </section>
        </div>
      ) : (
      <div className="wa-workspace">
          {/* Left: conversation list */}
          <section className="wa-card wa-list-card" aria-label="Conversations">
            <div className="wa-list-head">
              <div className="wa-list-title">
                <h2>Chats</h2>
                <span className="wa-count-pill">{threads.length}</span>
              </div>
              <div className="wa-list-head-actions">
                <button type="button" className="wa-export-btn" onClick={exportReplies} title="Export replies">
                  <Icon name="download" size={14} />
                  <span>Export replies</span>
                </button>
                <button type="button" className="wa-icon-btn" aria-label="New chat" title="New chat" onClick={openNewChat}>
                  <Icon name="plus_chat" size={17} />
                </button>
                <button type="button" className="wa-icon-btn" aria-label="Refresh chats" title="Refresh chats" onClick={() => loadThreads()}>
                  <Icon name="refresh" size={17} />
                </button>
              </div>
            </div>

            <div className="wa-list-filters">
              <div className="wa-filter-row">
                <div className="wa-search-wrap">
                  <Icon name="search" size={15} />
                  <input
                    type="search"
                    className="wa-search"
                    placeholder="Search name, number or message..."
                    aria-label="Search conversations"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </div>
                <select
                  aria-label="Filter by account"
                  className="wa-select wa-account-filter"
                  value={accountFilter}
                  onChange={(e) => setAccountFilter(e.target.value)}
                >
                  <option value="all">All accounts</option>
                  {accounts.map((a) => <option key={a.id} value={String(a.id)}>{a.name}</option>)}
                </select>
              </div>
              <div className="wa-triage">
                <button type="button" className={`wa-triage-btn${triage === 'all' ? ' is-active' : ''}`} onClick={() => setTriage('all')}>
                  All · {counts.all}
                </button>
                <button type="button" className={`wa-triage-btn${triage === 'unread' ? ' is-active' : ''}`} onClick={() => setTriage('unread')}>
                  Unread · {counts.unread}
                </button>
                <button type="button" className={`wa-triage-btn${triage === 'requests' ? ' is-active' : ''}`} onClick={() => setTriage('requests')}>
                  80G Requests
                </button>
              </div>
            </div>

            <div className="wa-thread-list">
              {loadingThreads ? (
                <div className="wa-list-note">Loading conversations…</div>
              ) : filtered.length === 0 ? (
                <div className="wa-list-note">No conversations found.</div>
              ) : filtered.map((t) => {
                const isActive = selected?.threadKey === t.threadKey
                const chip = statusChipOf(t)
                const displayName = t.recipientName || formatPhone(t.phone)
                const preview = t.lastMessage
                  ? (t.direction === 'outbound' ? `You: ${t.lastMessage}` : t.lastMessage)
                  : (t.replyText || 'No messages yet')
                const time = chatTime(t.lastAt)
                return (
                  <button
                    key={t.threadKey || `${t.phone}-${t.accountId}`}
                    type="button"
                    className={`wa-thread-item${isActive ? ' is-active' : ''}`}
                    onClick={() => selectThread(t)}
                  >
                    <span className={`wa-avatar ${isActive ? 'is-solid' : colorFor(displayName)}`}>
                      {initialsOf(t.recipientName, t.phone)}
                    </span>
                    <span className="wa-thread-body">
                      <span className="wa-thread-top">
                        <span className="wa-thread-name-row">
                          <span className="wa-thread-name">{displayName}</span>
                          {(t.accountName || t.project || t.accountId) && (
                            <span
                              className="wa-account-tag"
                              title={t.accountName || t.project || `Account #${t.accountId}`}
                            >
                              {t.accountName || t.project || `#${t.accountId}`}
                            </span>
                          )}
                        </span>
                        <span className={`wa-thread-time${isActive ? ' is-active' : ''}`}>{time}</span>
                      </span>
                      <span className="wa-thread-preview-row">
                        <span className={`wa-thread-preview${(t.unreadCount > 0 && !isActive) ? ' is-unread' : ''}`}>
                          {t.direction === 'outbound' && (
                            <span className="wa-ticks"><Icon name="done_all" size={14} /></span>
                          )}
                          <span className="wa-preview-text">{preview}</span>
                        </span>
                        {Number(t.unreadCount) > 0 && !isActive && <span className="wa-unread-dot">{t.unreadCount}</span>}
                      </span>
                      <span className="wa-thread-bottom">
                        <span className="wa-thread-phone">{formatPhone(t.phone)}</span>
                        <span className={`wa-chip ${chipClass(chip)}`}>{chip}</span>
                      </span>
                    </span>
                  </button>
                )
              })}
            </div>
          </section>

          {/* Right: active chat */}
          <section className="wa-card wa-chat-card" aria-label="WhatsApp Chat Thread">
            {!selected ? (
              <div className="wa-chat-empty">
                <div className="wa-chat-empty-icon"><Icon name="chat" size={30} /></div>
                <h2>WhatsApp Chat</h2>
                <p>Select a conversation on the left, or start a new chat. Messages you send here reach the donor on WhatsApp.</p>
              </div>
            ) : (
              <div className="wa-chat-active">
                <div className="wa-chat-head">
                  <div className="wa-chat-head-left">
                    <span className="wa-avatar is-solid is-lg">{initialsOf(selected.recipientName, selected.phone)}</span>
                    <div className="wa-chat-head-info">
                      <div className="wa-chat-name-row">
                        <h2>{selected.recipientName || formatPhone(selected.phone)}</h2>
                        <span className={`wa-chip ${chipClass(activeChip)}`}>{activeChip}</span>
                      </div>
                      <span className="wa-chat-sub">
                        {formatPhone(selected.phone)}{(selected.accountName || selected.project) ? ` · ${selected.accountName || selected.project}` : ''}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="wa-stream" ref={streamRef}>
                  {loadingMsgs && <div className="wa-stream-note">Loading messages…</div>}
                  {msgError && <div className="wa-stream-error">{msgError}</div>}
                  {!loadingMsgs && !msgError && groupedMessages.length === 0 && (
                    <div className="wa-stream-note">No messages yet. Send the first reply below.</div>
                  )}
                  {groupedMessages.map((entry) => {
                    if (entry.type === 'day') {
                      return <div key={entry.key} className="wa-day-divider"><span>{entry.label}</span></div>
                    }
                    const m = entry.m
                    const outbound = String(m.direction || '').toLowerCase() === 'outbound'
                    const body = String(m.body_text || '').trim()
                    const messageType = String(m.message_type || '').toLowerCase()
                    const isMedia = ['image', 'video', 'audio', 'document', 'sticker'].includes(messageType)
                    const templateHeader = m.template_header && typeof m.template_header === 'object' ? m.template_header : null
                    const hasVisual = Boolean(m.media_url || templateHeader)
                    const placeholderBody = /^\[(image|video|audio|document|sticker|media)\]$/i.test(body)
                    const showBody = Boolean(body) && !(hasVisual && placeholderBody)
                    const templateButtons = Array.isArray(m.template_buttons) ? m.template_buttons : []
                    return (
                      <div key={entry.key} className={`wa-bubble-row ${outbound ? 'is-out' : 'is-in'}`}>
                        <div className={`wa-bubble ${outbound ? 'is-out' : 'is-in'}`}>
                          {templateHeader && <TemplateHeaderMedia header={templateHeader} />}
                          {m.media_url && <MessageMedia message={m} />}
                          {showBody ? (
                            <p>{body}</p>
                          ) : (!hasVisual ? <p>{isMedia ? `[${m.message_type}]` : ''}</p> : null)}
                          {templateButtons.length > 0 && (
                            <div className="wa-template-bubble-buttons">
                              {templateButtons.map((button, index) => {
                                const label = button?.text || button?.type || `Button ${index + 1}`
                                const link = button?.url && !/\{\{/.test(String(button.url)) ? String(button.url) : ''
                                return link
                                  ? <a key={index} href={link} target="_blank" rel="noreferrer">{label}</a>
                                  : <span key={index}>{label}</span>
                              })}
                            </div>
                          )}
                          <div className="wa-bubble-meta">
                            <span>{fmtMsgTime(m.created_at)}</span>
                            {outbound && (
                              <span className="wa-bubble-status">
                                {m.status === 'failed' ? 'Failed' : m.status === 'read' ? 'Read' : m.status === 'delivered' ? 'Delivered' : m.status === 'sending' ? 'Sending' : <Icon name="done_all" size={14} />}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    )
                  })}
                </div>

                <div className="wa-composer-area">
                  <div className="wa-composer-row">
                    <input
                      ref={fileRef}
                      type="file"
                      style={{ display: 'none' }}
                      onChange={onAttach}
                      aria-hidden="true"
                      tabIndex={-1}
                    />
                    <div className="wa-quick-wrap" ref={quickRef}>
                      <button
                        type="button"
                        className={`wa-icon-btn wa-attach-btn${quickOpen ? ' is-active' : ''}`}
                        aria-label="Quick replies"
                        aria-haspopup="menu"
                        aria-expanded={quickOpen}
                        title="Quick replies"
                        onClick={() => setQuickOpen((v) => !v)}
                      >
                        <Icon name="zap" size={16} />
                      </button>
                      {quickOpen && (
                        <div className="wa-quick-menu" role="menu">
                          <div className="wa-quick-menu-label">Quick replies</div>
                          {QUICK_REPLIES.map((q) => (
                            <button
                              key={q}
                              type="button"
                              role="menuitem"
                              className="wa-quick-option"
                              onClick={() => { setText(q); setQuickOpen(false) }}
                            >
                              {q}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      className="wa-icon-btn wa-attach-btn"
                      aria-label="Attach file"
                      title="Attach file"
                      onClick={() => { setQuickOpen(false); fileRef.current?.click() }}
                      disabled={uploading}
                    >
                      <Icon name="attach" size={17} />
                    </button>

                    <input
                      type="text"
                      className="wa-composer-input"
                      placeholder={`Type a WhatsApp reply to ${selected.recipientName || formatPhone(selected.phone)}...`}
                      aria-label="Type a WhatsApp reply"
                      value={text}
                      onChange={(e) => setText(e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage() } }}
                    />
                    <button type="button" className="wa-send-btn" onClick={sendMessage} disabled={sending || uploading || !text.trim()}>
                      <Icon name="send" size={16} />
                      <span>{sending ? 'Sending…' : uploading ? 'Uploading…' : 'Send'}</span>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </section>
      </div>
      )}

      {/* New chat modal */}
      {newOpen && (
        <div className="wa-modal-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) setNewOpen(false) }}>
          <div className="wa-modal">
            <div className="wa-modal-head">
              <h3>New chat</h3>
              <button type="button" className="wa-icon-btn" onClick={() => setNewOpen(false)} aria-label="Close"><Icon name="close" size={16} /></button>
            </div>
            <div className="wa-modal-body">
              <label className="wa-field">
                <span className="wa-label">Phone number (with country code) *</span>
                <input className="wa-input" value={newPhone} onChange={(e) => setNewPhone(e.target.value)} placeholder="+91 98765 43210" />
              </label>
              <label className="wa-field">
                <span className="wa-label">Name (optional)</span>
                <input className="wa-input" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Donor name" />
              </label>
              <label className="wa-field">
                <span className="wa-label">Send from account</span>
                <select className="wa-input wa-select-input" value={newAccountId} onChange={(e) => setNewAccountId(e.target.value)}>
                  {accounts.map((a) => <option key={a.id} value={String(a.id)}>{a.name}</option>)}
                </select>
              </label>
            </div>
            <div className="wa-modal-foot">
              <button type="button" className="wa-btn wa-btn-ghost" onClick={() => setNewOpen(false)}>Cancel</button>
              <button type="button" className="wa-btn wa-btn-primary" onClick={createNewChat}>Start chat</button>
            </div>
          </div>
        </div>
      )}

      {createOpen && (
        <CreateTemplateModal
          accounts={accounts}
          defaultAccountId={templateAccountId}
          onClose={() => setCreateOpen(false)}
          onSubmitted={handleTemplateSubmitted}
        />
      )}

      {editTemplate && (
        <CreateTemplateModal
          mode="edit"
          template={editTemplate}
          accounts={accounts}
          defaultAccountId={templateAccountId}
          onClose={() => setEditTemplate(null)}
          onUpdated={handleTemplateUpdated}
        />
      )}
    </div>
  )
}
