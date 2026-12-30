import { useState, useEffect, useRef, useMemo, useCallback } from 'react'
import mammoth from 'mammoth'
import { useUcs } from '../../../store'
import { certificateApi } from '../api/certificates'
import CertificateEditorPage, { applyDateFormats } from '../components/CertificateEditorPage'
import CertificateGeneratePanel from '../components/CertificateGeneratePanel'
import { toast } from '../../../components/Toast'
import {
  FileText, Presentation, Plus, Edit3, Copy, Archive, ArchiveRestore, Trash2, Download,
  Wand2, Search, X, ChevronLeft, UploadCloud, RefreshCw, Loader2, CheckCircle2, AlertTriangle,
  History, Sparkles, Info, ExternalLink, ArrowLeft, Users, MoreVertical, Wrench, Image as ImageIcon,
  SlidersHorizontal, Maximize2,
} from 'lucide-react'

const MINT = '#1d4ed8'
const STATUS_META = {
  active: { label: 'Active', cls: 'pill-green' },
  draft: { label: 'Draft', cls: 'pill-yellow' },
  archived: { label: 'Archived', cls: 'pill-gray' },
}
const TYPE_LABEL = { docx: 'DOCX', pptx: 'PPTX' }
const FIELD_TYPES = ['text', 'number', 'date', 'time', 'datetime', 'longtext', 'select']
const DEFAULT_PURPOSES = [{ id: -1, name: 'Appreciation certificate' }, { id: -2, name: 'Achievement certificate' }, { id: -3, name: 'Other' }]
const inputTypeFor = (t) => (t === 'datetime' ? 'datetime-local' : ['date', 'time', 'number'].includes(t) ? t : 'text')

// Generate-screen copy of the image template's fields with complete styles, so
// the right-hand Properties panel and the preview overlay can edit every field
// even if an older template row is missing a geometry/style key.
const normalizeGenFields = (tpl) => {
  const w = Number(tpl?.canvas_width) || 3508
  const h = Number(tpl?.canvas_height) || 2479
  const isBsct = String(tpl?.name || '').trim().toUpperCase() === 'BSCT' || String(tpl?.ngo_name || '').trim().toUpperCase() === 'BSCT'
  return (tpl?.fields || []).map((f, i) => {
    const s = f.style || {}
    const style = {
      x: Math.round(w * 0.1),
      y: Math.round(Math.min(h * 0.9, 60 + i * (h * 0.12))),
      width: Math.round(w * 0.5),
      height: Math.round(h * 0.08),
      fontFamily: 'Arial',
      fontSize: Math.max(12, Math.round(h * 0.05)),
      fontWeight: 600,
      fontStyle: 'normal',
      color: '#111111',
      textAlign: 'center',
      verticalAlign: 'middle',
      lineHeight: 1.2,
      letterSpacing: 0,
      autoFit: true,
      minFontSize: 12,
      showBorder: true,
      ...s,
    }
    if (!(Number(style.width) > 0)) style.width = Math.round(w * 0.5)
    if (!(Number(style.height) > 0)) style.height = Math.round(h * 0.08)
    if (style.x == null || !Number.isFinite(Number(style.x))) style.x = Math.round(w * 0.1)
    if (style.y == null || !Number.isFinite(Number(style.y))) style.y = Math.round(Math.min(h * 0.9, 60 + i * (h * 0.12)))
    // Purpose is always a free-text field (never a fixed dropdown). Older
    // template rows may still carry field_type 'select' + options until the
    // backend seed runs, so normalise it here as well.
    if (f.field_key === 'purpose') {
      const optionList = String(f.options || '').split(/[\r\n,;]+/).map((x) => x.trim()).filter(Boolean)
      const purposeDefault = String(f.default_value || '').trim() || optionList[0] || (isBsct ? 'CERTIFICATE OF APPRECIATION' : '')
      style.placeholder = style.placeholder || purposeDefault
      return { ...f, field_type: 'text', options: '', default_value: purposeDefault, style }
    }
    return { ...f, style }
  })
}

const fmtDate = (d) => d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—'
const humanKey = (k) => String(k || '').split('.').join(' ').replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()).trim() || String(k || '')

function saveOrOpen(url, filename) {
  const a = document.createElement('a')
  a.href = url
  a.target = '_blank'
  a.rel = 'noopener noreferrer'
  a.download = filename || ''
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
}

const thumbCache = {}

function TemplateThumb({ t }) {
  const [html, setHtml] = useState(null)
  const [state, setState] = useState('loading') // loading | done | error
  const hasImage = !!(t.preview_image)
  useEffect(() => {
    if (hasImage) { setState('done'); return }
    let cancelled = false
    setHtml(null)
    setState('loading')
    if (t.file_format !== 'docx' || !t.template_file) { setState('error'); return }
    const key = `${t.id}-v${t.version || 1}`
    if (thumbCache[key]) { setHtml(thumbCache[key]); setState('done'); return }
    ;(async () => {
      try {
        const resp = await certificateApi.getTemplateFile(t.id)
        const buf = await resp.arrayBuffer()
        const { value } = await mammoth.convertToHtml({ arrayBuffer: buf })
        thumbCache[key] = value
        if (!cancelled) { setHtml(value); setState('done') }
      } catch (e) {
        if (!cancelled) setState('error')
      }
    })()
    return () => { cancelled = true }
  }, [t, hasImage])
  if (hasImage) {
    return <div className="tpl-thumb-img"><img src={t.preview_image} alt={t.name} /></div>
  }
  if (state === 'loading') {
    return <div className="tpl-thumb-loading"><Loader2 size={16} className="spin" /></div>
  }
  if (state === 'error') {
    return (
      <div className="tpl-thumb-fallback">
        {t.file_format === 'pptx'
          ? <><Presentation size={26} color="#c2410c" /><span>PPTX template</span></>
          : <><FileText size={26} color="var(--sage)" /><span>No preview</span></>}
      </div>
    )
  }
  return <div className="tpl-thumb-doc" dangerouslySetInnerHTML={{ __html: html }} />
}

const PREVIEW_CSS = `box-sizing:border-box;background:#fff;border:1px solid var(--line);border-radius:12px;padding:28px;min-height:220px;max-height:72vh;overflow:auto;box-shadow:var(--shadow);`

const META_STYLE = { padding: '9px 12px', border: '1px solid #e5e7eb', borderRadius: 8, fontSize: 13.5, outline: 'none', width: '100%', background: '#fff' }

function TemplateMeta({ ngos, purposes, value, onChange, ngoPlaceholder = 'Select NGO', purposePlaceholder = 'Select purpose', required = false }) {
  const sel = value || {}
  const set = (patch) => onChange({ ...sel, ...patch })
  return (
    <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
      <div className="field" style={{ flex: 1, minWidth: 200 }}>
        <label>NGO{required ? ' *' : ''}</label>
        <select value={sel.ngo_id || ''} onChange={(e) => set({ ngo_id: e.target.value })} style={META_STYLE}>
          <option value="">{ngoPlaceholder}</option>
          {ngos.map((n) => <option key={String(n.id)} value={n.id}>{n.name}</option>)}
        </select>
      </div>
    </div>
  )
}

export default function Certificates() {
  const { user } = useUcs()
  const canManage = ['accounts', 'super_admin', 'admin'].includes(user?.role)

  const [view, setView] = useState('library') // library | wizard | generate
  const [templates, setTemplates] = useState([])
  const [loading, setLoading] = useState(true)
  const [statusTab, setStatusTab] = useState('')
  const [ngoFilter, setNgoFilter] = useState('')
  const [sort, setSort] = useState('newest')
  const [ngos, setNgos] = useState([])
  const [purposes, setPurposes] = useState(DEFAULT_PURPOSES)
  const [toolsOpen, setToolsOpen] = useState(false)
  const [menuOpenId, setMenuOpenId] = useState(null)

  // History
  const [showHistory, setShowHistory] = useState(false)
  const [history, setHistory] = useState([])
  const [historyQ, setHistoryQ] = useState('')
  const [historyLoading, setHistoryLoading] = useState(false)

  // Wizard
  const [draft, setDraft] = useState(null) // { id, name, description, file_format, fields, placeholders, ... }
  const [editingId, setEditingId] = useState(null)
  const fileInputRef = useRef(null)
  const uploadInputRef = useRef(null)
  const previewInputRef = useRef(null)
  const previewTplIdRef = useRef(null)
  const [previewUploadBusy, setPreviewUploadBusy] = useState(false)

  // Generator
  const [genTpl, setGenTpl] = useState(null)
  const [values, setValues] = useState({})
  const [certNumber, setCertNumber] = useState('')
  const [previewHtml, setPreviewHtml] = useState(null)
  const [previewImg, setPreviewImg] = useState(null)
  const [previewNote, setPreviewNote] = useState('')
  const [previewBusy, setPreviewBusy] = useState(false)

  // Generate-screen design editor (image templates)
  const [genFields, setGenFields] = useState([])
  const [genSelKey, setGenSelKey] = useState(null)
  const [genPanelTab, setGenPanelTab] = useState('field')
  const [genPanelOpen, setGenPanelOpen] = useState(false)
  const [genShowGrid, setGenShowGrid] = useState(false)
  const [genShowBorders, setGenShowBorders] = useState(true)
  const [genDesignBase, setGenDesignBase] = useState('')
  const [genSaving, setGenSaving] = useState(false)
  const [genDrag, setGenDrag] = useState(null)
  const [genFullOpen, setGenFullOpen] = useState(false)
  const genImgRef = useRef(null)

  // Bulk certify
  const [bulkMode, setBulkMode] = useState(false)
  const [bulkRows, setBulkRows] = useState([])
  const [bulkPaste, setBulkPaste] = useState('')
  const [bulkBusy, setBulkBusy] = useState(false)
  const [bulkResult, setBulkResult] = useState(null)
  const [bulkDate, setBulkDate] = useState(() => {
    const d = new Date()
    const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000)
    return local.toISOString().slice(0, 10)
  })
  const [bulkEvent, setBulkEvent] = useState('')
  const [previewRowIdx, setPreviewRowIdx] = useState(0)
  const [generating, setGenerating] = useState(false)

  const loadTemplates = useCallback(async (status = statusTab) => {
    try {
      const rows = await certificateApi.listTemplates(status || undefined)
      setTemplates(rows || [])
    } catch (e) {
      toast(e.message, 'error')
    } finally {
      setLoading(false)
    }
  }, [statusTab])

  const loadHistory = useCallback(async (q = '') => {
    setHistoryLoading(true)
    try {
      const rows = await certificateApi.listCertificates(q || undefined)
      setHistory(rows || [])
    } catch (e) {
      toast(e.message, 'error')
    } finally {
      setHistoryLoading(false)
    }
  }, [])

  useEffect(() => { loadTemplates() }, [loadTemplates])

  useEffect(() => {
    let cancelled = false
    certificateApi.getNgoOptions()
      .then((rows) => { if (!cancelled) setNgos(rows || []) })
      .catch(() => {})
    certificateApi.listPurposes()
      .then((rows) => { if (!cancelled) { const list = rows || []; setPurposes(list.length ? list : DEFAULT_PURPOSES) } })
      .catch(() => {})
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    if (!toolsOpen) return
    const close = () => setToolsOpen(false)
    window.addEventListener('click', close)
    return () => window.removeEventListener('click', close)
  }, [toolsOpen])

  const visibleTemplates = useMemo(() => templates.filter((t) =>
    (!ngoFilter || String(t.ngo_id || '') === String(ngoFilter))
  ), [templates, ngoFilter])

  const openWizard = useCallback(() => {
    setEditingId(null)
    setDraft({ name: '', description: '', file_format: null, template_type: 'image', file_name: '', placeholders: [], fields: [], ngo_id: '', purpose: '' })
    setView('wizard')
  }, [])

  const editTemplate = useCallback(async (tpl) => {
    try {
      const full = await certificateApi.getTemplate(tpl.id)
      setEditingId(full.id)
      setDraft({ ...full })
      setView('wizard')
    } catch (e) { toast(e.message, 'error') }
  }, [])

  const startGenerate = async (tpl) => {
    setView('generate')
    setValues({})
    setCertNumber('')
    setPreviewHtml(null)
    setPreviewImg(null)
    setPreviewNote('')
    setBulkMode(false)
    setBulkRows([])
    setBulkPaste('')
    setBulkResult(null)
    setGenFields([])
    setGenSelKey(null)
    setGenPanelTab('field')
    setGenPanelOpen(false)
    setGenShowGrid(false)
    setGenShowBorders(true)
    setGenDesignBase('')
    setGenDrag(null)
    setGenFullOpen(false)
    const applyLoaded = (t) => {
      const resolved = t.id ? t : tpl
      setGenTpl(resolved)
      const fs = normalizeGenFields(resolved)
      setGenFields(fs)
      setGenDesignBase(JSON.stringify(fs))
      const initial = fs.find((f) => f.field_key === 'name') || fs[0]
      setGenSelKey(initial?.field_key || null)
    }
    try {
      const full = tpl.fields ? tpl : await certificateApi.getTemplate(tpl.id)
      applyLoaded(full)
    } catch (e) {
      toast(e.message, 'error')
      applyLoaded(tpl)
    }
  }

  /* ------------------------------- upload/create ------------------------------- */

  const handlePickFile = () => uploadInputRef.current?.click()

  const handleUploadFile = async (file) => {
    if (!file) return
    if (draft?.template_type === 'image') {
      if (!/\.(png|jpe?g|webp)$/i.test(file.name)) {
        toast('Only .png, .jpg, .jpeg or .webp images are supported.', 'error'); return
      }
      if (file.size > 10 * 1024 * 1024) { toast('File too large (max 10 MB).', 'error'); return }
    } else if (!/\.(docx|pptx)$/i.test(file.name)) {
      toast('Only .docx or .pptx templates are supported.', 'error'); return
    }
    if (file.size > 50 * 1024 * 1024) { toast('File too large (max 50 MB).', 'error'); return }
    const formData = new FormData()
    formData.append('template', file)
    if (draft?.name?.trim()) formData.append('name', draft.name.trim())
    formData.append('description', draft?.description || '')
    formData.append('purpose', draft?.purpose || '')
    if (draft?.ngo_id) formData.append('ngo_id', draft.ngo_id)
    try {
      const res = await certificateApi.createTemplate(formData)
      setEditingId(res.template.id)
      setDraft(res.template)
      toast(`Template created — ${res.detected?.length || 0} placeholder${(res.detected?.length ?? 0) === 1 ? '' : 's'} found`, 'success')
      setView('wizard')
      loadTemplates()
    } catch (e) { toast(e.message, 'error') }
  }

  const handleReupload = async (file) => {
    const tplId = editingId || draft?.id
    if (!file || !tplId) return false
    if (draft?.file_format === 'image') {
      if (!/\.(png|jpe?g|webp)$/i.test(file.name)) { toast('Only PNG, JPG or WEBP images.', 'error'); return false }
    } else if (!/\.(docx|pptx)$/i.test(file.name)) { toast('Only .docx or .pptx files.', 'error'); return false }
    const formData = new FormData()
    formData.append('template', file)
    try {
      const res = await certificateApi.reuploadTemplate(tplId, formData)
      if (!editingId) setEditingId(tplId)
      setDraft(res.template)
      toast(`File replaced — version v${res.template.version}`, 'success')
      loadTemplates()
      return true
    } catch (e) { toast(e.message, 'error'); return false }
  }

  const handlePreviewPick = (tplId) => {
    previewTplIdRef.current = tplId || draft?.id || null
    previewInputRef.current?.click()
  }

  const handlePreviewUpload = async (file, tplId = previewTplIdRef.current || draft?.id) => {
    if (!file || !tplId) return
    if (!/\.(png|jpe?g|webp|gif)$/i.test(file.name)) { toast('Only PNG, JPG, WEBP or GIF images.', 'error'); return }
    if (file.size > 10 * 1024 * 1024) { toast('Image too large (max 10 MB).', 'error'); return }
    setPreviewUploadBusy(true)
    const formData = new FormData()
    formData.append('preview', file)
    try {
      const res = await certificateApi.setTemplatePreview(tplId, formData)
      setDraft((d) => (d && d.id === tplId
        ? { ...d, preview_image: res.template.preview_image, preview_key: res.template.preview_key }
        : d))
      setGenTpl((g) => (g && g.id === tplId
        ? { ...g, preview_image: res.template.preview_image, preview_key: res.template.preview_key }
        : g))
      setPreviewHtml(null)
      setPreviewImg(null)
      toast('Preview image saved', 'success')
      loadTemplates()
    } catch (e) { toast(e.message, 'error') } finally { setPreviewUploadBusy(false) }
  }

  const saveFields = async (thenGenerate = false, stay = false) => {
    if (!draft) return false
    const fields = (draft.fields || []).map((f, i) => ({
      field_key: f.field_key,
      display_name: f.display_name || humanKey(f.field_key),
      field_type: f.field_type || 'text',
      required: f.required !== false,
      default_value: f.default_value || '',
      sort_order: i,
      in_template: f.in_template,
      style: f.style,
      options: f.options,
    }))
    if (!fields.some((f) => f.field_key?.trim())) {
      toast('Add at least one field before saving.', 'error'); return false
    }
    try {
      await certificateApi.updateTemplate(draft.id, {
        name: draft.name, description: draft.description, status: draft.status, fields,
        ngo_id: draft.ngo_id || null, purpose: draft.purpose || '',
      })
      loadTemplates()
      if (thenGenerate) {
        startGenerate({ ...draft, fields, status: draft.status })
      } else {
        toast('Template saved successfully.', 'success')
        if (!stay) setView('library')
      }
      return true
    } catch (e) { toast(e.message, 'error'); return false }
  }

  const addCustomField = () => {
    setDraft((d) => ({
      ...d,
      fields: [...(d.fields || []), { field_key: '', display_name: '', field_type: 'text', required: true, default_value: '', in_template: false }],
    }))
  }

  const patchField = (idx, patch) => {
    setDraft((d) => {
      const fields = (d.fields || []).map((f, i) => (i === idx ? { ...f, ...patch } : f))
      return { ...d, fields }
    })
  }

  const keyFromLabel = (label) => String(label || '').toLowerCase().trim().replace(/\s+/g, '_').replace(/[^a-z0-9_.-]/g, '').slice(0, 60)

  /* ------------------------------- generation ------------------------------- */

  const bulkDateKey = useMemo(() => {
    const fields = genFields.length ? genFields : (genTpl?.fields || [])
    return fields.find((f) => /date/i.test(f.field_key) || /date/i.test(f.display_name || ''))?.field_key || ''
  }, [genFields, genTpl])

  const bulkEventKey = useMemo(() => {
    const fields = genFields.length ? genFields : (genTpl?.fields || [])
    return fields.find((f) => /event|occasion|purpose|reason/i.test(f.field_key) || /event|occasion|purpose|reason/i.test(f.display_name || ''))?.field_key || ''
  }, [genFields, genTpl])

  const requiredFields = useMemo(() => (genFields.length ? genFields : (genTpl?.fields || [])).filter((f) => f.required), [genFields, genTpl])

  // Effective field values used for the live preview: single-mode form values,
  // or the active bulk row merged with the shared Date/Event.
  const previewValues = useMemo(() => {
    if (bulkMode && bulkRows.length) {
      const idx = Math.min(previewRowIdx, bulkRows.length - 1)
      const active = { ...(bulkRows[idx] || {}) }
      delete active.__name
      if (bulkDateKey) active[bulkDateKey] = bulkDate
      if (bulkEventKey) active[bulkEventKey] = bulkEvent
      return active
    }
    return values
  }, [bulkMode, bulkRows, previewRowIdx, bulkDate, bulkEvent, bulkDateKey, bulkEventKey, values])

  const missing = useMemo(() => {
    const m = []
    for (const f of requiredFields) {
      const v = previewValues[f.field_key] ?? f.default_value
      if (v == null || String(v).trim() === '') m.push(f.display_name || f.field_key)
    }
    return m
  }, [requiredFields, previewValues])

  // Only flag errors once the user has started entering values — not on first open.
  const showMissing = useMemo(
    () => Object.values(previewValues).some((v) => String(v || '').trim() !== ''),
    [previewValues])

  const genIsImage = genTpl?.file_format === 'image'
  const genCanvasW = Number(genTpl?.canvas_width) || 3508
  const genCanvasH = Number(genTpl?.canvas_height) || 2479
  const genDirty = !!genTpl && JSON.stringify(genFields) !== genDesignBase

  const runPreview = useCallback(async () => {
    if (!genTpl) return
    setPreviewBusy(true)
    try {
      const effTpl = { ...genTpl, fields: genFields.length ? genFields : (genTpl.fields || []) }
      const resp = await certificateApi.preview({
        template_id: genTpl.id,
        field_values: applyDateFormats(effTpl, previewValues),
        certificate_number: certNumber || undefined,
        ...(genIsImage && effTpl.fields.length ? { fields: effTpl.fields } : {}),
      })
      if (!resp.ok) {
        let msg = 'Preview failed'
        try { const j = await resp.json(); msg = j.message || msg } catch { /* keep default */ }
        throw new Error(msg)
      }
      const ct = resp.headers.get('content-type') || ''
      if (ct.includes('image')) {
        const blob = await resp.blob()
        const url = URL.createObjectURL(blob)
        setPreviewImg(() => url)
        setPreviewNote('')
      } else if (genTpl.file_format === 'docx') {
        const buf = await resp.arrayBuffer()
        const { value } = await mammoth.convertToHtml({ arrayBuffer: buf })
        setPreviewHtml(value)
        setPreviewNote('')
      } else {
        throw new Error('Live preview could not be rendered for this template.')
      }
    } catch (e) {
      // Keep whatever preview is currently showing; the old blob is revoked by
      // the cleanup effect only after the new one is committed, so no broken
      // image in between.
      setPreviewNote(e.message)
    } finally {
      setPreviewBusy(false)
    }
  }, [genTpl, genFields, previewValues, certNumber, genIsImage])

  useEffect(() => {
    if (!genTpl) return
    const t = setTimeout(runPreview, genTpl.file_format === 'pptx' ? 800 : 350)
    return () => clearTimeout(t)
  }, [genTpl, previewValues, certNumber, runPreview])

  useEffect(() => () => { if (previewImg) URL.revokeObjectURL(previewImg) }, [previewImg])

  useEffect(() => {
    if (!genFullOpen) return undefined
    const onKey = (e) => { if (e.key === 'Escape') setGenFullOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [genFullOpen])

  /* ------------------------- generate-screen design editor ------------------------- */

  const patchGenField = useCallback((key, patch) => {
    setGenFields((fs) => fs.map((f) => (f.field_key === key ? { ...f, ...patch } : f)))
  }, [])

  const patchGenStyle = useCallback((key, patch) => {
    setGenFields((fs) => fs.map((f) => (f.field_key === key ? { ...f, style: { ...(f.style || {}), ...patch } } : f)))
  }, [])

  const startGenDrag = (key, e) => {
    if (e.button != null && e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    setGenSelKey(key)
    const f = genFields.find((x) => x.field_key === key)
    const st = f?.style || {}
    const rect = genImgRef.current?.getBoundingClientRect()
    if (!rect || !rect.width || !rect.height) return
    setGenDrag({
      key,
      startX: e.clientX,
      startY: e.clientY,
      origX: Number(st.x) || 0,
      origY: Number(st.y) || 0,
      scaleX: genCanvasW / rect.width,
      scaleY: genCanvasH / rect.height,
    })
  }

  useEffect(() => {
    if (!genDrag) return undefined
    const onMove = (e) => {
      const dx = (e.clientX - genDrag.startX) * genDrag.scaleX
      const dy = (e.clientY - genDrag.startY) * genDrag.scaleY
      setGenFields((fs) => fs.map((f) => {
        if (f.field_key !== genDrag.key) return f
        const st = f.style || {}
        const w = Number(st.width) || 100
        const h = Number(st.height) || 40
        const nx = Math.round(Math.max(0, Math.min(genCanvasW - w, genDrag.origX + dx)))
        const ny = Math.round(Math.max(0, Math.min(genCanvasH - h, genDrag.origY + dy)))
        if (nx === st.x && ny === st.y) return f
        return { ...f, style: { ...st, x: nx, y: ny } }
      }))
    }
    const onUp = () => setGenDrag(null)
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
    }
  }, [genDrag, genCanvasW, genCanvasH])

  const saveGenDesign = async () => {
    if (!genTpl || !canManage || genSaving || !genDirty) return
    setGenSaving(true)
    try {
      const fieldsToSave = genFields.map((f, i) => ({ ...f, sort_order: i }))
      await certificateApi.updateTemplate(genTpl.id, {
        name: genTpl.name,
        description: genTpl.description,
        status: genTpl.status,
        fields: fieldsToSave,
        ngo_id: genTpl.ngo_id || null,
        purpose: genTpl.purpose || '',
      })
      setGenDesignBase(JSON.stringify(genFields))
      setGenTpl((g) => (g ? { ...g, fields: fieldsToSave } : g))
      toast('Template design saved', 'success')
      loadTemplates()
    } catch (e) {
      toast(e.message, 'error')
    } finally {
      setGenSaving(false)
    }
  }

  const resetGenDesign = async () => {
    if (!genTpl?.id) return
    try {
      const full = await certificateApi.getTemplate(genTpl.id)
      const fs = normalizeGenFields(full)
      setGenTpl((g) => ({ ...(g || {}), ...full, fields: full.fields || [] }))
      setGenFields(fs)
      setGenDesignBase(JSON.stringify(fs))
      setGenSelKey((k) => (fs.some((f) => f.field_key === k) ? k : (fs.find((f) => f.field_key === 'name') || fs[0])?.field_key || null))
      toast('Design reset to the saved template', 'success')
    } catch (e) {
      toast(e.message, 'error')
    }
  }

  const leaveGenerate = () => {
    if (genDirty && !window.confirm('Discard unsaved design changes?')) return
    setView('library')
    setGenTpl(null)
    setGenFields([])
    setGenSelKey(null)
    setGenFullOpen(false)
  }

  const doGenerate = async () => {
    if (!genTpl) return
    if (missing.length) { toast(`Missing: ${missing.join(', ')}`, 'error'); return }
    setGenerating(true)
    try {
      const effTpl = { ...genTpl, fields: genFields.length ? genFields : (genTpl.fields || []) }
      const res = await certificateApi.generate({
        template_id: genTpl.id,
        field_values: applyDateFormats(effTpl, values),
        certificate_number: certNumber || undefined,
        ...(genIsImage && effTpl.fields.length ? { fields: effTpl.fields } : {}),
      })
      toast(`${res.certificate.certificate_number} generated`, 'success')
      saveOrOpen(res.certificate.generated_pdf || res.certificate.generated_file, `${res.certificate.certificate_number}.${res.certificate.generated_pdf ? 'pdf' : (genTpl.file_format === 'image' ? 'png' : genTpl.file_format)}`)
      if (showHistory) loadHistory(historyQ)
    } catch (e) { toast(e.message, 'error') } finally { setGenerating(false) }
  }

  /* ------------------------------ bulk certify ------------------------------ */

  const bulkNameKey = useMemo(() => {
    const fields = genFields.length ? genFields : (genTpl?.fields || [])
    const exact = fields.find((f) => ['name', 'recipient', 'recipient_name', 'full_name'].includes(f.field_key))
    return (exact || fields[0])?.field_key || ''
  }, [genFields, genTpl])

  useEffect(() => {
    if (!bulkRows.length || (!bulkDateKey && !bulkEventKey)) return
    setBulkRows((rows) => rows.map((r) => {
      const next = { ...r }
      if (bulkDateKey) next[bulkDateKey] = bulkDate
      if (bulkEventKey) next[bulkEventKey] = bulkEvent
      return next
    }))
  }, [bulkDate, bulkEvent, bulkDateKey, bulkEventKey, bulkRows.length])

  const applyBulkPaste = () => {
    const names = bulkPaste.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)
    if (!names.length) { toast('Paste at least one name.', 'error'); return }
    if (!bulkNameKey) { toast('This template has no fillable fields.', 'error'); return }
    setBulkRows(names.map((n) => ({ [bulkNameKey]: n, __name: n })))
    setBulkResult(null)
    toast(`${names.length} row${names.length === 1 ? '' : 's'} loaded`, 'success')
  }

  const patchBulkCell = (idx, key, val) => {
    setBulkRows((rows) => rows.map((r, i) => (i === idx ? { ...r, [key]: val } : r)))
  }

  const removeBulkRow = (idx) => {
    setBulkRows((rows) => rows.filter((_, i) => i !== idx))
    setBulkResult(null)
  }

  const addBulkRow = () => {
    const blank = {}
    if (bulkNameKey) blank[bulkNameKey] = ''
    setBulkRows((rows) => [...rows, blank])
    setBulkResult(null)
  }

  const doBulkGenerate = async () => {
    if (!genTpl) return
    if (!bulkRows.length) { toast('Add at least one row.', 'error'); return }
    setBulkBusy(true)
    setBulkResult(null)
    try {
      const effTpl = { ...genTpl, fields: genFields.length ? genFields : (genTpl.fields || []) }
      const rows = bulkRows.map((r) => {
        const { __name, ...field_values } = r
        if (bulkDateKey && !field_values[bulkDateKey]) field_values[bulkDateKey] = bulkDate
        if (bulkEventKey && !field_values[bulkEventKey]) field_values[bulkEventKey] = bulkEvent
        return { field_values: applyDateFormats(effTpl, field_values) }
      })
      const res = await certificateApi.bulkGenerate({
        template_id: genTpl.id,
        rows,
        ...(genIsImage && effTpl.fields.length ? { fields: effTpl.fields } : {}),
      })
      setBulkResult(res)
      toast(res.message, res.failed && !res.ok ? 'error' : 'success')
      if (showHistory) loadHistory(historyQ)
    } catch (e) { toast(e.message, 'error') } finally { setBulkBusy(false) }
  }

  /* ------------------------------- card menu ------------------------------- */

  const toggleCardMenu = (id) => setMenuOpenId((cur) => (cur === id ? null : id))

  const runMenuAction = (fn) => () => { setMenuOpenId(null); fn() }

  useEffect(() => {
    if (!menuOpenId) return
    const close = () => setMenuOpenId(null)
    window.addEventListener('click', close)
    window.addEventListener('keydown', close)
    return () => {
      window.removeEventListener('click', close)
      window.removeEventListener('keydown', close)
    }
  }, [menuOpenId])

  /* --------------------------------- actions --------------------------------- */

  const doDuplicate = async (id) => {
    try {
      const res = await certificateApi.duplicateTemplate(id)
      toast(`Duplicate created (${res.template.status})`, 'success')
      loadTemplates()
    } catch (e) { toast(e.message, 'error') }
  }

  const doArchive = async (id) => {
    try {
      await certificateApi.setStatus(id, 'archived')
      toast('Template archived', 'success')
      loadTemplates()
    } catch (e) { toast(e.message, 'error') }
  }

  const doRestore = async (id) => {
    try {
      await certificateApi.setStatus(id, 'active')
      toast('Template restored', 'success')
      loadTemplates()
    } catch (e) { toast(e.message, 'error') }
  }

  const doDelete = async (tpl) => {
    if (!window.confirm(`Delete template "${tpl.name}"?\nGenerated certificates are kept in history.`)) return
    try {
      await certificateApi.deleteTemplate(tpl.id)
      toast('Template deleted', 'success')
      loadTemplates()
    } catch (e) { toast(e.message, 'error') }
  }

  const toggleHistory = () => {
    setShowHistory((s) => {
      const next = !s
      if (next) loadHistory()
      return next
    })
  }

  const refreshSnapshots = async () => {
    try {
      const res = await certificateApi.snapshotAllTemplates()
      toast(res.message || 'Snapshots refreshed', 'success')
      loadTemplates()
    } catch (e) { toast(e.message, 'error') }
  }

  /* ---------------------------------- render ---------------------------------- */

  const isEditorView = view === 'wizard' && draft?.file_format === 'image'

  return (
    <div className={`certificates-page${isEditorView ? ' cert-editor-mode' : ''}`}>
      <style>{`
        .certificates-page { font-family: inherit; background:#F8FAFF; padding:16px 18px; box-sizing:border-box; min-height:100vh; }
        .content-body:has(> .certificates-page.cert-editor-mode) { padding:0 !important; }
        .certificates-page.cert-editor-mode { padding:0; height:100%; min-height:0; overflow:hidden; }
        .cert-topbar { display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap; padding:16px 18px; }
        .cert-topbar h3 { margin:0; font-size:15px; font-weight:600; }
        .cert-topbar .cert-sub { font-size:12px; color:var(--ink-soft); margin-top:2px; }
        .cert-actions { display:flex; gap:8px; align-items:center; flex-wrap:wrap; }
        .tabs { display:flex; gap:6px; flex-wrap:wrap; }
        .tab { padding:6px 12px; border-radius:8px; border:1px solid var(--line); background:transparent; color:var(--ink-soft); font-size:12px; font-weight:500; cursor:pointer; font-family:inherit; }
        .tab.active { background:#3B82F6; border-color:#3B82F6; color:#fff; }
        .hero { border-radius:20px; padding:32px 36px; margin-bottom:14px; background: radial-gradient(circle at 75% 20%, rgba(139,92,246,.10), transparent 30%), radial-gradient(circle at 95% 50%, rgba(59,130,246,.10), transparent 35%), #F8FAFF; display:flex; justify-content:space-between; align-items:center; gap:24px; }
        .hero h2 { margin:0 0 8px 0; font-size:34px; line-height:40px; font-weight:700; color:#0F172A; }
        .hero .eyebrow { text-transform:uppercase; letter-spacing:.12em; font-size:12px; font-weight:600; color:#3B82F6; margin-bottom:6px; }
        .hero p { margin:0 0 16px 0; font-size:15px; line-height:24px; color:#64748B; }
        .hero-pills { display:flex; gap:8px; flex-wrap:wrap; }
        .hero-pills span { border:1px solid #E5E7EB; background:#fff; color:#334155; font-size:12px; border-radius:999px; padding:4px 10px; }
        .toolbar { background:#fff; border:1px solid #E5E7EB; border-radius:16px; padding:10px 12px; display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap; margin-bottom:16px; box-shadow:0 1px 3px rgba(15,23,42,.05); }
        .tpl-toolbar-left { display:flex; gap:3px; flex-wrap:wrap; align-items:center; background:#F8FAFC; border:1px solid #E5E7EB; border-radius:12px; padding:3px; }
        .tpl-toolbar-left .tab { padding:7px 14px; border-radius:9px; border:none; background:transparent; color:#64748B; font-size:12.5px; font-weight:600; cursor:pointer; font-family:inherit; transition:background .12s, color .12s, box-shadow .12s; }
        .tpl-toolbar-left .tab:hover { background:#fff; color:#0F172A; }
        .tpl-toolbar-left .tab.active { background:#3B82F6; color:#fff; box-shadow:0 2px 6px rgba(59,130,246,.35); }
        .tpl-toolbar-right { display:flex; gap:10px; flex-wrap:wrap; align-items:center; }
        .tpl-count { font-size:12px; font-weight:600; color:#64748B; white-space:nowrap; }
        .tpl-ngo-select { height:36px; padding:0 12px; border:1px solid #E5E7EB; border-radius:10px; background:#fff; font-size:13px; font-family:inherit; color:#0F172A; outline:none; cursor:pointer; min-width:170px; }
        .tpl-ngo-select:hover { border-color:#CBD5E1; }
        .tpl-ngo-select:focus { border-color:#3B82F6; box-shadow:0 0 0 3px rgba(59,130,246,.12); }
        .view-toggle { display:flex; gap:4px; border:1px solid #E5E7EB; border-radius:8px; padding:2px; }
        .view-toggle button { border:none; background:transparent; padding:4px 10px; border-radius:6px; font-size:12px; cursor:pointer; font-family:inherit; color:#64748B; }
        .view-toggle button.active { background:#3B82F6; color:#fff; }
        .tpl-list { display:flex; flex-direction:column; gap:10px; padding:4px 0 20px; }
        .tpl-list-item { display:flex; align-items:center; gap:14px; border:1px solid #E5E7EB; border-radius:14px; padding:10px 12px; background:#fff; }
        .tpl-list-thumb { width:130px; min-width:120px; aspect-ratio:1.414/1; border-radius:10px; overflow:hidden; border:1px solid #E5E7EB; flex-shrink:0; background:#F8FAFC; }
        .tpl-list .tpl-card { flex-direction:row; align-items:center; padding:10px 12px; }
        .tpl-list .tpl-thumb { width:130px; min-width:120px; flex-shrink:0; }
        .tpl-list .tpl-title-row { flex:1; min-width:0; margin-bottom:0; }
        .button-blue { background:#3B82F6; border:1px solid #3B82F6; color:#fff; border-radius:10px; padding:8px 14px; font-weight:600; cursor:pointer; font-size:13px; display:inline-flex; align-items:center; gap:6px; }
        .button-blue:hover { background:#2563EB; border-color:#2563EB; }
        .tpl-grid { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:16px; padding:4px 0 20px; }
        @media (max-width:1199px) { .tpl-grid { grid-template-columns:repeat(2,minmax(0,1fr)); } }
        .tpl-card { background:#fff; border:1px solid #E5E7EB; border-radius:14px; padding:10px; display:flex; flex-direction:column; gap:8px; position:relative; box-shadow:0 2px 8px rgba(15,23,42,.04); transition:box-shadow .18s ease, transform .18s ease, border-color .18s ease; }
        .tpl-card:hover { transform:translateY(-2px); border-color:#BFDBFE; box-shadow:0 10px 28px rgba(15,23,42,.08); }
        .tpl-thumb { display:block; width:100%; aspect-ratio:1.414/1; padding:0; border:1px solid #E5E7EB; border-radius:10px; overflow:hidden; background:#F8FAFC; cursor:pointer; text-align:left; position:relative; }
        .tpl-thumb:hover { border-color:var(--sage); box-shadow:0 0 0 2px var(--sage-soft,#f1f5f9); }
        .tpl-thumb-img { width:100%; height:100%; display:flex; align-items:center; justify-content:center; background:#fff; }
        .tpl-thumb-img img { max-width:100%; max-height:100%; object-fit:contain; }
        .tpl-thumb-doc { transform:scale(.5); transform-origin:top left; width:200%; pointer-events:none; word-break:break-word; }
        .tpl-thumb-doc :is(img,svg,canvas) { max-width:100%; }
        .tpl-thumb-loading { display:flex; align-items:center; justify-content:center; height:100%; color:var(--ink-soft); }
        .tpl-thumb-fallback { display:flex; flex-direction:column; align-items:center; justify-content:center; gap:8px; height:100%; color:var(--ink-soft); font-size:12px; }
        .tpl-title-row { display:flex; align-items:center; gap:6px; }
        .tpl-title { font-size:14px; font-weight:600; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; background:none; border:none; padding:0; color:inherit; cursor:pointer; flex:1; min-width:0; text-align:left; font-family:inherit; }
        .tpl-title:hover { color:var(--sage); }
        .tpl-desc { font-size:12px; color:var(--ink-soft); display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; min-height:32px; }
        .tpl-meta { display:flex; gap:6px; flex-wrap:wrap; font-size:11px; color:var(--ink-soft); }
        .tpl-meta span { background:var(--bg,#f3f4f6); border-radius:6px; padding:2px 8px; }
        .tpl-card-menu { position:absolute; top:14px; right:14px; z-index:3; }
        .tpl-card { position:relative; }
        .tpl-menu-btn { width:30px; height:30px; display:flex; align-items:center; justify-content:center; border:none; border-radius:8px; background:rgba(255,255,255,.92); color:var(--ink); cursor:pointer; box-shadow:0 1px 4px rgba(0,0,0,.15); }
        .tpl-menu-btn:hover { background:#fff; color:var(--sage); }
        .tpl-menu { position:absolute; top:34px; right:0; min-width:150px; background:#fff; border:1px solid var(--line); border-radius:10px; box-shadow:0 6px 20px rgba(0,0,0,.14); padding:4px; display:flex; flex-direction:column; }
        .tpl-menu-item { display:flex; align-items:center; gap:9px; padding:8px 10px; border:none; background:none; border-radius:7px; font-size:13px; color:var(--ink); cursor:pointer; font-family:inherit; text-align:left; }
        .tpl-menu-item:hover { background:var(--bg,#f3f4f6); }
        .tpl-menu-item.danger { color:#dc2626; }
        .tpl-menu-item.danger:hover { background:#fef2f2; }
        .cert-overlay { position:fixed; inset:0; z-index:2100; background:rgba(12,24,19,.5); backdrop-filter:blur(4px); display:flex; align-items:center; justify-content:center; padding:18px; }
        .cert-modal { background:#fff; border-radius:14px; box-shadow:0 18px 50px rgba(0,0,0,.22); width:100%; overflow:hidden; animation:certIn .16s ease; }
        .cert-modal-head { display:flex; align-items:center; justify-content:space-between; gap:10px; padding:14px 16px; border-bottom:1px solid var(--line); }
        .cert-modal-body { padding:14px 16px; }
        @keyframes certIn { from { opacity:0; transform:translateY(6px); } to { opacity:1; transform:none; } }
        .field-row { display:grid; grid-template-columns:minmax(140px,1.2fr) minmax(90px,.7fr) 60px 1fr 84px; gap:8px; align-items:center; padding:8px 0; border-bottom:1px solid var(--line); }
        .field-row input, .field-row select { padding:7px 9px; border:1px solid #e5e7eb; border-radius:8px; font-size:13px; font-family:inherit; outline:none; width:100%; box-sizing:border-box; }
        .field-row input:focus, .field-row select:focus { border-color:var(--sage); }
        .field-row .req { text-align:center; }
        .field-row .badge { font-size:11px; padding:2px 8px; border-radius:20px; white-space:nowrap; }
        .gen-grid { display:grid; grid-template-columns:minmax(280px,380px) 1fr; gap:16px; align-items:start; }
        .gen-grid.has-editor { grid-template-columns:minmax(280px,340px) minmax(0,1fr) 308px; }
        .certificates-page .gen-edit-toggle { display:none !important; }
        .gen-editor-backdrop { display:none; }
        .gen-stage { display:flex; justify-content:center; max-width:100%; user-select:none; }
        .gen-stage-img { position:relative; display:inline-block; line-height:0; max-width:100%; }
        .gen-stage-img > img { display:block; width:auto; height:auto; max-width:100%; max-height:72vh; user-select:none; pointer-events:none; }
        .gen-stage-grid { position:absolute; inset:0; pointer-events:none; opacity:.6; background-image:linear-gradient(to right, rgba(37,99,235,.28) 1px, transparent 1px), linear-gradient(to bottom, rgba(37,99,235,.28) 1px, transparent 1px); background-size:5% 5%; }
        .gen-stage-fld { position:absolute; border:1px dashed rgba(100,116,139,.75); box-sizing:border-box; cursor:move; touch-action:none; background:transparent; transition:border-color .1s, background .1s; }
        .gen-stage-fld.noborder { border-color:transparent; }
        .gen-stage-fld:hover { border-color:#3B82F6; background:rgba(59,130,246,.06); }
        .gen-stage-fld.sel { border:2px solid #2563EB; background:rgba(37,99,235,.07); z-index:2; }
        .gen-stage-tag { position:absolute; top:-19px; left:-1px; padding:1px 6px; border-radius:5px 5px 0 0; background:#2563EB; color:#fff; font-size:10px; font-weight:600; white-space:nowrap; line-height:16px; opacity:0; pointer-events:none; transition:opacity .12s; }
        .gen-stage-fld:hover .gen-stage-tag, .gen-stage-fld.sel .gen-stage-tag { opacity:1; }
        .gen-fullscreen { position:fixed; inset:0; z-index:2500; background:rgba(9,13,25,.94); display:flex; flex-direction:column; padding:14px 18px 18px; box-sizing:border-box; animation:genFsIn .15s ease; }
        .gen-fullscreen-head { display:flex; align-items:center; justify-content:space-between; gap:12px; color:#fff; margin-bottom:10px; flex-shrink:0; }
        .gen-fullscreen-title { font-size:13.5px; font-weight:700; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
        .gen-fullscreen-title span { font-weight:400; opacity:.65; }
        .gen-fullscreen-close { display:inline-flex; align-items:center; gap:6px; height:34px; padding:0 12px; border-radius:9px; border:1px solid rgba(255,255,255,.22); background:rgba(255,255,255,.1); color:#fff; font-size:12.5px; font-weight:600; font-family:inherit; cursor:pointer; flex-shrink:0; }
        .gen-fullscreen-close:hover { background:rgba(255,255,255,.2); }
        .gen-fullscreen-stage { position:relative; flex:1; min-height:0; display:flex; align-items:center; justify-content:center; overflow:auto; }
        .gen-fullscreen-stage img { display:block; width:auto; height:auto; max-width:100%; max-height:calc(100vh - 86px); object-fit:contain; background:#fff; border-radius:8px; box-shadow:0 24px 70px rgba(0,0,0,.5); user-select:none; }
        .gen-fullscreen-busy { position:absolute; top:8px; right:8px; z-index:2; display:flex; align-items:center; gap:6px; padding:4px 9px; border-radius:8px; background:rgba(255,255,255,.94); color:#334155; font-size:11.5px; font-weight:600; }
        @keyframes genFsIn { from { opacity:0; } to { opacity:1; } }
        @media (max-width: 1399px) { .gen-grid.has-editor { grid-template-columns:minmax(260px,310px) minmax(0,1fr) 288px; } }
        @media (max-width: 1150px) {
          .gen-grid.has-editor { grid-template-columns:minmax(280px,340px) minmax(0,1fr); }
          .certificates-page .gen-edit-toggle { display:inline-flex !important; }
          .gen-editor-backdrop.show { display:block; position:fixed; inset:0; background:rgba(15,23,42,.45); z-index:2190; }
        }
        .bulk-tabs { display:flex; gap:6px; align-items:center; flex-wrap:wrap; }
        .bulk-paste { width:100%; min-height:96px; padding:9px 12px; border:1px solid #e5e7eb; border-radius:8px; font-size:13px; font-family:inherit; box-sizing:border-box; resize:vertical; outline:none; }
        .bulk-paste:focus { border-color:var(--sage); }
        .bulk-table { overflow-x:auto; border:1px solid var(--line); border-radius:10px; }
        .bulk-shared-label { background:var(--sage-soft,#f1f5f9); color:var(--sage); border-radius:6px; padding:1px 7px; font-size:10.5px; font-weight:500; }
        .bulk-shared { display:inline-block; background:var(--sage-soft,#f1f5f9); color:#3f6212; padding:5px 9px; border-radius:6px; font-size:12px; min-width:120px; box-sizing:border-box; }
        .bulk-table table { width:100%; border-collapse:collapse; font-size:12.5px; }
        .bulk-table th, .bulk-table td { padding:7px 9px; border-bottom:1px solid var(--line); text-align:left; vertical-align:middle; white-space:nowrap; }
        .bulk-table th { background:var(--bg,#f9fafb); font-weight:600; color:var(--ink-soft); }
        .bulk-table input { padding:6px 8px; border:1px solid #e5e7eb; border-radius:6px; font-size:12.5px; font-family:inherit; outline:none; min-width:120px; box-sizing:border-box; }
        .bulk-table input:focus { border-color:var(--sage); }
        .bulk-result { border:1px solid var(--line); border-radius:10px; padding:12px 14px; margin-top:12px; }
        .bulk-result .ok-row { display:flex; align-items:center; gap:10px; padding:6px 0; border-bottom:1px dashed var(--line); font-size:13px; }
        .bulk-result .ok-row:last-child { border-bottom:none; }
        .gen-fields { display:flex; flex-direction:column; gap:10px; }
        .field-block { display:flex; flex-direction:column; gap:4px; }
        .field-block label { font-size:12px; font-weight:500; color:var(--ink-soft); }
        .field-block .fld { padding:8px 11px; border:1px solid #e5e7eb; border-radius:8px; font-size:13px; font-family:inherit; outline:none; }
        .field-block .fld:focus { border-color:var(--sage); }
        .field-block .fld.err { border-color:#dc2626; }
        .missing-box { background:#fef2f2; border:1px solid #fecaca; color:#991b1b; border-radius:8px; padding:8px 12px; font-size:12px; }
        .preview-wrap { position:relative; min-width:0; }
        .preview-loading { position:absolute; top:-8px; right:4px; z-index:2; display:flex; gap:6px; align-items:center; font-size:11px; color:var(--ink-soft); background:var(--card-bg); padding:4px 8px; border-radius:8px; border:1px solid var(--line); }
        .cert-paper { ${PREVIEW_CSS} }
        .cert-fallback { display:flex; flex-direction:column; align-items:center; justify-content:center; gap:10px; text-align:center; }
        .cert-paper :is(img,svg,canvas) { max-width:100%; }
        .cert-paper { word-break:break-word; }
        .cert-paper p { margin:0 0 8px; }
        .cert-empty { padding:52px 20px; text-align:center; color:var(--ink-soft); font-size:13px; }
        .cert-empty .big { font-size:15px; font-weight:600; color:var(--ink); margin-bottom:6px; }
        .hist-row { display:flex; align-items:center; gap:10px; padding:10px 0; border-bottom:1px solid var(--line); font-size:13px; }
        .hist-row:last-child { border-bottom:none; }
        .hist-num { font-weight:600; }
        .hist-recipient { color:var(--ink-soft); }
        .hist-actions { margin-left:auto; display:flex; gap:6px; }
        .back-btn { display:inline-flex; align-items:center; gap:6px; padding:7px 12px; border-radius:8px; font-size:12px; font-weight:500; cursor:pointer; font-family:inherit; background:transparent; border:1px solid var(--line); color:var(--ink-soft); }
        .back-btn:hover { background:var(--bg,#f9fafb); }
        .wiz-hint { font-size:12px; color:var(--ink-soft); background:var(--bg,#f9fafb); border:1px dashed var(--line); border-radius:10px; padding:12px 14px; }
        .dropzone { border:2px dashed var(--line); border-radius:12px; padding:34px 20px; text-align:center; cursor:pointer; transition:border-color .15s, background .15s; }
        .dropzone:hover, .dropzone.over { border-color:var(--sage); background:var(--sage-soft,#f2f7ef); }
        .dropzone .dz-main { font-size:14px; font-weight:600; color:var(--ink); margin-top:8px; }
        .dropzone .dz-sub { font-size:12px; color:var(--ink-soft); margin-top:2px; }
        .progress { display:inline-block; width:14px; height:14px; border:2px solid rgba(255,255,255,.4); border-top-color:#fff; border-radius:50%; animation:certspin .7s linear infinite; vertical-align:-2px; }
        @keyframes certspin { to { transform:rotate(360deg); } }
        @media (max-width: 900px) {
          .gen-grid, .gen-grid.has-editor { grid-template-columns:1fr; }
          .field-row { grid-template-columns:1fr; }
          .field-row .row-label { font-size:11px; color:var(--ink-soft); font-weight:600; text-transform:uppercase; letter-spacing:.04em; }
          .tpl-grid { grid-template-columns:1fr; }
        }
      `}</style>

      {/* ================================= HEADER ================================= */}
      {view === 'generate' && (
      <div className="card">
        <div className="cert-topbar">
          <div>
            {view === 'library' && (
              <>
                <h3>Certificate Templates
                  {showHistory && <span className="pill pill-blue" style={{ marginLeft: 8, verticalAlign: 'middle' }}>Generated History</span>}
                </h3>
                <div className="cert-sub">Reusable DOCX / PPTX templates with {`{placeholder}`} fields — fill and generate certificates.</div>
              </>
            )}
            {view === 'wizard' && <h3>{editingId ? 'Edit Template' : 'New Template'}</h3>}
            {view === 'generate' && <h3>Generate Certificate<span style={{ fontWeight: 400 }}> — {genTpl?.name}</span></h3>}
          </div>
          <div className="cert-actions">
            {view === 'library' && (
              <>
                {canManage && !showHistory && (
                  <div className="tools-wrap" style={{ position: 'relative' }}>
                    <button
                      className="btn btn-sm"
                      onClick={(e) => { e.preventDefault(); e.stopPropagation(); setToolsOpen((v) => !v) }}
                      title="Tools"
                    >
                      <Wrench size={14} /> Tools
                    </button>
                    {toolsOpen && (
                      <div className="tpl-menu" style={{ top: '100%', right: 0, left: 'auto' }} onClick={(e) => e.stopPropagation()}>
                        {templates.length > 0 && (
                          <button className="tpl-menu-item" onClick={() => { setToolsOpen(false); refreshSnapshots() }}>
                            <RefreshCw size={14} /> Regenerate thumbnails
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}
                {canManage && (
                  <button className="btn btn-sm btn-primary" onClick={openWizard}>
                    <Plus size={14} /> New Template
                  </button>
                )}
              </>
            )}
            {view !== 'library' && (
              <button className="btn btn-sm" onClick={() => (view === 'generate' ? leaveGenerate() : (setView('library'), setGenTpl(null)))}>
                <ArrowLeft size={14} /> Back
              </button>
            )}
          </div>
        </div>
      </div>
      )}

      {/* ============================== LIBRARY HERO ============================== */}
      {view === 'library' && !showHistory && (
        <div className="hero">
          <div style={{ minWidth: 0 }}>
            <div className="eyebrow">CERTIFICATES</div>
            <h2>Certificate Templates</h2>
            <p>Create reusable templates with placeholders, organize them by NGO and category, and generate beautiful certificates in seconds.</p>
            <div className="hero-pills">
              <span>Reusable templates</span>
              <span>Dynamic placeholders</span>
              <span>Organize by NGO</span>
              <span>Generate in seconds</span>
            </div>
          </div>
          <div style={{ flexShrink: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
            <svg width="130" height="90" viewBox="0 0 130 90" fill="none" xmlns="http://www.w3.org/2000/svg">
              <rect x="5" y="10" width="120" height="70" rx="8" fill="#DBEAFE"/>
              <rect x="15" y="20" width="100" height="6" rx="3" fill="#3B82F6"/>
              <rect x="35" y="34" width="60" height="5" rx="2.5" fill="#93C5FD"/>
              <rect x="25" y="46" width="80" height="5" rx="2.5" fill="#93C5FD"/>
              <circle cx="65" cy="68" r="9" fill="#8B5CF6"/>
            </svg>
            {canManage && (
              <button className="button-blue" onClick={openWizard}>
                <Plus size={15} /> New Template
              </button>
            )}
          </div>
        </div>
      )}

      {/* ================================= LIBRARY ================================= */}
      {view === 'library' && !showHistory && (
        <div>
          <div className="toolbar">
            <div className="tpl-toolbar-left">
              {[['', 'All Templates'], ['active', 'Active'], ['draft', 'Draft'], ['archived', 'Archived']].map(([k, l]) => (
                <button key={l} className={`tab ${statusTab === k ? 'active' : ''}`} onClick={() => { setStatusTab(k); setLoading(true) }}>
                  {l}
                </button>
              ))}
            </div>
            <div className="tpl-toolbar-right">
              <span className="tpl-count">
                {visibleTemplates.length} template{visibleTemplates.length === 1 ? '' : 's'}
              </span>
              <select
                className="tpl-ngo-select"
                value={ngoFilter}
                onChange={(e) => setNgoFilter(e.target.value)}
              >
                <option value="">All NGOs</option>
                {ngos.map((n) => <option key={String(n.id)} value={n.id}>{n.name}</option>)}
              </select>
            </div>
          </div>
          {loading ? (
            <div className="cert-empty"><Loader2 size={18} className="spin" /> <span style={{ marginLeft: 8 }}>Loading…</span></div>
          ) : visibleTemplates.length === 0 ? (
            <div className="cert-empty">
              <div><FileText size={30} style={{ color: 'var(--sage)', marginBottom: 8 }} /></div>
              <div className="big">{templates.length === 0 ? 'No templates yet' : 'No templates match these filters'}</div>
              {templates.length === 0
                ? <>Upload a .docx or .pptx certificate and start generating in minutes.</>
                : <>Try clearing the NGO filter above.</>}
              {templates.length === 0 && (
                <div style={{ marginTop: 16 }}>
                  <button className="btn btn-sm btn-primary" onClick={openWizard}><Plus size={14} /> New Template</button>
                </div>
              )}
            </div>
          ) : (
            <div className="tpl-grid">
              {visibleTemplates.map((t) => {
                const st = STATUS_META[t.status] || STATUS_META.draft
                const open = menuOpenId === t.id
                return (
                    <div className="tpl-card" key={t.id}>
                      <button type="button" className="tpl-thumb" style={{ position: 'relative' }} onClick={() => startGenerate(t)} title={`Certify — ${t.name}`}>
                        <TemplateThumb t={t} />
                        <span className={`pill ${st.cls}`} style={{ position: 'absolute', top: 8, left: 8, padding: '1px 8px', fontSize: 11, zIndex: 2 }}>{st.label}</span>
                      </button>
                    <div className="tpl-card-menu">
                      <button
                        type="button"
                        className="tpl-menu-btn"
                        onClick={(e) => { e.stopPropagation(); toggleCardMenu(t.id) }}
                        title="Options"
                      >
                        <MoreVertical size={15} />
                      </button>
                      {open && (
                        <div className="tpl-menu" onClick={(e) => e.stopPropagation()}>
                          <button className="tpl-menu-item" onClick={runMenuAction(() => startGenerate(t))}>
                            <Wand2 size={14} /> Certify
                          </button>
                          {canManage && (
                            <>
                              <button className="tpl-menu-item" onClick={runMenuAction(() => editTemplate(t))}>
                                <Edit3 size={14} /> Edit
                              </button>
                              <button className="tpl-menu-item" onClick={runMenuAction(() => doDuplicate(t.id))}>
                                <Copy size={14} /> Duplicate
                              </button>
                              {t.status !== 'archived'
                                ? <button className="tpl-menu-item" onClick={runMenuAction(() => doArchive(t.id))}><Archive size={14} /> Archive</button>
                                : <button className="tpl-menu-item" onClick={runMenuAction(() => doRestore(t.id))}><ArchiveRestore size={14} /> Restore</button>}
                              <button className="tpl-menu-item danger" onClick={runMenuAction(() => doDelete(t))}>
                                <Trash2 size={14} /> Delete
                              </button>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                    <div className="tpl-title-row">
                      <button type="button" className="tpl-title" onClick={() => startGenerate(t)} title={`Certify — ${t.name}`}>{t.name}</button>
                    </div>
                    {(t.ngo_name || t.purpose) && (
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {t.ngo_name && <span className="pill pill-blue" style={{ padding: '1px 8px', fontSize: 11 }}>{t.ngo_name}</span>}
                        {t.purpose && <span className="pill pill-yellow" style={{ padding: '1px 8px', fontSize: 11 }}>{t.purpose}</span>}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}

      {/* ================================= HISTORY ================================= */}
      {view === 'library' && showHistory && (
        <div className="card">
          <div className="card-pad" style={{ paddingBottom: 0 }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <div className="field" style={{ flex: 1, minWidth: 200, display: 'flex', flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <input
                  className="fld"
                  style={{ flex: 1, padding: '8px 11px', border: '1px solid #e5e7eb', borderRadius: 8, fontSize: 13, outline: 'none' }}
                  placeholder="Search by certificate no. or recipient…"
                  value={historyQ}
                  onChange={(e) => setHistoryQ(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') loadHistory(historyQ) }}
                />
                <button className="btn btn-sm" onClick={() => { setHistoryLoading(true); loadHistory(historyQ) }}><Search size={14} /></button>
                {historyQ && <button className="btn btn-sm" onClick={() => { setHistoryQ(''); loadHistory('') }}><X size={14} /></button>}
              </div>
              <button className="btn btn-sm" onClick={() => { setHistoryLoading(true); loadHistory(historyQ) }}><RefreshCw size={14} /></button>
            </div>
          </div>
          <div className="card-pad">
            {historyLoading ? (
              <div className="cert-empty"><Loader2 size={18} className="spin" /> Loading history…</div>
            ) : history.length === 0 ? (
              <div className="cert-empty">
                <div className="big">No certificates generated yet</div>
                Generate one from any template and it will appear here with its field values.
              </div>
            ) : (
              <div>
                {history.map((c) => (
                  <div className="hist-row" key={c.id}>
                    <FileText size={15} style={{ color: 'var(--sage)', flexShrink: 0 }} />
                    <div style={{ minWidth: 0 }}>
                      <div className="hist-num">{c.certificate_number}</div>
                      <div className="hist-recipient" style={{ fontSize: 12 }}>
                        {c.recipient_name || '—'} · {c.template_name || 'deleted template'}
                      </div>
                    </div>
                    <div className="hist-recipient" style={{ fontSize: 12, whiteSpace: 'nowrap' }}>{fmtDate(c.generated_at)}</div>
                    <div className="hist-actions">
                      <button className="btn btn-sm" title="Open generated file" onClick={() => saveOrOpen(c.generated_pdf || c.generated_file, `${c.certificate_number}.${c.generated_pdf ? 'pdf' : (c.generated_file || '').split('.').pop()}`)}>
                        <ExternalLink size={14} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================================== WIZARD ================================== */}
      {view === 'wizard' && draft?.file_format === 'image' && (
        <CertificateEditorPage
          draft={draft}
          setDraft={setDraft}
          canManage={canManage}
          ngos={ngos}
          onCancel={() => { setView('library'); setGenTpl(null) }}
          onSave={() => saveFields(false, true)}
          onReplaceFile={handleReupload}
        />
      )}
      {view === 'wizard' && draft?.file_format !== 'image' && (
        <div className="card">
          <div className="card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {(draft?.file_format == null) ? (
              /* ---------- step 1: upload ---------- */
              <>
                <TemplateMeta ngos={ngos} purposes={purposes} value={draft} onChange={(patch) => setDraft((d) => ({ ...d, ...patch }))} required />
                <div className="field">
                  <label>Template type</label>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {[['image', 'Image (recommended)'], ['docx', 'Word (.docx)'], ['pptx', 'PowerPoint (.pptx)']].map(([k, l]) => (
                      <button
                        key={k}
                        type="button"
                        className={`tab ${draft.template_type === k ? 'active' : ''}`}
                        style={{ padding: '8px 14px', fontSize: 13 }}
                        onClick={() => setDraft((d) => ({ ...d, template_type: k }))}
                      >
                        {l}
                      </button>
                    ))}
                  </div>
                  {draft.template_type === 'image' && (
                    <div style={{ fontSize: 11.5, color: 'var(--ink-soft)', marginTop: 6 }}>
                      Upload a certificate background (PNG/JPG/WEBP). Add your text fields on top in the visual editor — no {'{placeholder}'} text needed inside the image.
                    </div>
                  )}
                </div>
                <div className="field">
                  <label>Template name</label>
                  <input
                    style={{ padding: '9px 12px', border: '1px solid #e5e7eb', borderRadius: 8, fontSize: 14, outline: 'none' }}
                    placeholder="e.g. Donor Certificate 2026"
                    value={draft.name}
                    onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
                  />
                </div>
                <div className="field">
                  <label>Description (optional)</label>
                  <input
                    style={{ padding: '9px 12px', border: '1px solid #e5e7eb', borderRadius: 8, fontSize: 14, outline: 'none' }}
                    placeholder="What is this certificate for?"
                    value={draft.description}
                    onChange={(e) => setDraft((d) => ({ ...d, description: e.target.value }))}
                  />
                </div>
                <div
                  className="dropzone"
                  onClick={() => uploadInputRef.current?.click()}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => { e.preventDefault(); handleUploadFile([...e.dataTransfer.files][0]) }}
                >
                  <UploadCloud size={30} style={{ color: 'var(--sage)' }} />
                  {draft.template_type === 'image' ? (
                    <>
                      <div className="dz-main">Drop your certificate background here</div>
                      <div className="dz-sub">or click to browse — you will place fields on top in the next step</div>
                      <div className="dz-sub" style={{ marginTop: 6 }}><b>.png</b>, <b>.jpg</b>/<b>.jpeg</b> or <b>.webp</b> · up to 10 MB</div>
                    </>
                  ) : (
                    <>
                      <div className="dz-main">Drop your certificate template here</div>
                      <div className="dz-sub">or click to browse — fields like {`{name}`}, {`{certificate_no}`}, {`{date}`} are auto-detected</div>
                      <div className="dz-sub" style={{ marginTop: 6 }}><b>.docx</b> or <b>.pptx</b> · up to 50 MB</div>
                    </>
                  )}
                </div>
                <div className="wiz-hint">
                  {draft.template_type === 'image' ? (
                    <>The image is the certificate background/design only. Text fields are added and positioned visually in the editor — the image itself stays untouched. The original is never modified.</>
                  ) : (
                    <>
                  <Info size={13} style={{ verticalAlign: -2, marginRight: 6 }} />
                  Placeholders are plain text like <code>{`{name}`}</code> inside your Word / PowerPoint file. They are <b>data only</b> — never executed. Spaces inside braces ({' '}<code>{`{ name }`}</code>{' '}) are normalised automatically. The original template is never modified.
                    </>
                  )}
                </div>
              </>
            ) : (
              /* ---------- step 2: fields config ---------- */
              <>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                  <button className="btn btn-sm" onClick={() => { setView('library'); setGenTpl(null) }}>
                    <ArrowLeft size={14} /> Back
                  </button>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>{editingId ? 'Edit Certificate Template' : 'New Certificate Template'}</h3>
                    <div style={{ fontSize: 12, color: 'var(--ink-soft)', marginTop: 2 }}>
                      Design and customize your certificate template with dynamic fields, styling options, and live preview.
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                  <div className={`tpl-type ${draft.file_format === 'pptx' ? 'pptx' : ''}`}>
                    {draft.file_format === 'pptx' ? <Presentation size={20} /> : draft.file_format === 'image' ? <ImageIcon size={20} /> : <FileText size={20} />}
                  </div>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div className="tpl-title" style={{ whiteSpace: 'normal', fontWeight: 600, marginBottom: 4 }}>
                      <input
                        style={{ padding: '6px 9px', border: '1px solid #e5e7eb', borderRadius: 8, fontSize: 14, fontWeight: 600, outline: 'none', width: '100%', boxSizing: 'border-box' }}
                        value={draft.name}
                        onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
                      />
                    </div>
                    <div className="tpl-meta" style={{ gap: 6 }}>
                      <span>{draft.file_name}</span>
                      {editingId && <span>v{draft.version}</span>}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    {canManage && (
                      <button className="btn btn-sm" onClick={() => fileInputRef.current?.click()}><UploadCloud size={14} /> Replace file</button>
                    )}
                    <button className="btn btn-sm" onClick={() => setView('library')}><ChevronLeft size={14} /> Cancel</button>
                  </div>
                </div>

                <div className="wiz-hint" style={{ fontSize: 12 }}>
                  {draft.placeholders?.length > 0
                    ? <>Detected <b>{draft.placeholders.length}</b> placeholder{(draft.placeholders.length === 1) ? '' : 's'}:{' '}
                      {draft.placeholders.map((p) => <code key={p.key} style={{ marginLeft: 4 }}>{`{${p.key}}`}</code>)}
                    </>
                    : <>No placeholders detected — this file has no {'{...}'} markers. Add them in Word/PowerPoint, or use custom fields below (they are saved but not embedded in the layout).</>}
                </div>

                <TemplateMeta ngos={ngos} purposes={purposes} value={draft} onChange={(patch) => setDraft((d) => ({ ...d, ...patch }))} />

                <div className="wiz-hint" style={{ display: 'flex', gap: 14, alignItems: 'center', flexWrap: 'wrap' }}>
                  {draft.preview_image ? (
                    <img src={draft.preview_image} alt="template preview" style={{ width: 130, borderRadius: 8, border: '1px solid var(--line)', background: '#fff' }} />
                  ) : (
                    <div className="tpl-thumb-fallback" style={{ width: 130, height: 90, border: '1px dashed var(--line)', borderRadius: 8, fontSize: 11 }}>
                      {draft.file_format === 'pptx' ? <><Presentation size={18} color="#c2410c" /><span style={{ padding: 4 }}>Working… an auto snapshot renders shortly</span></> : <><FileText size={18} color="var(--sage)" /><span style={{ padding: 4 }}>Auto thumbnail renders shortly</span></>}
                    </div>
                  )}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div style={{ fontWeight: 600, fontSize: 12 }}>Template image</div>
                    <div style={{ fontSize: 11.5, color: 'var(--ink-soft)' }}>
                      Auto-generated from the first page/slide on Save; you can replace it with any image here.
                    </div>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button className="btn btn-sm" onClick={() => handlePreviewPick()} disabled={previewUploadBusy}>
                        {previewUploadBusy ? <Loader2 size={13} className="spin" /> : <UploadCloud size={13} />} {draft.preview_image ? 'Replace image' : 'Upload image'}
                      </button>
                    </div>
                  </div>
                </div>

                <div>
                  <div className="field-row" style={{ borderBottom: '2px solid var(--line)', fontWeight: 600 }}>
                    <div className="row-label">Field key</div>
                    <div className="row-label">Type</div>
                    <div className="row-label req">Required</div>
                    <div className="row-label">Default value</div>
                    <div className="row-label">Status</div>
                  </div>
                  {(draft.fields || []).map((f, i) => (
                    <div className="field-row" key={i}>
                      <input
                        value={f.field_key}
                        placeholder="name"
                        onChange={(e) => patchField(i, { field_key: e.target.value })}
                      />
                      <select value={f.field_type} onChange={(e) => patchField(i, { field_type: e.target.value })}>
                        {FIELD_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                      </select>
                      <label className="req" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }} title="All fields are mandatory">
                        <input type="checkbox" checked disabled style={{ accentColor: 'var(--sage)' }} />
                      </label>
                      <input
                        value={f.default_value || ''}
                        placeholder="—"
                        onChange={(e) => patchField(i, { default_value: e.target.value })}
                      />
                      <span className={`badge ${f.in_template ? 'pill-green' : 'cus'}`}
                        style={f.in_template ? { background: '#dcfce7', color: '#166534', textAlign: 'center' } : { background: '#fef3c7', color: '#92400e', textAlign: 'center' }}>
                        {f.in_template ? 'In template' : 'Custom'}
                      </span>
                    </div>
                  ))}
                  <div style={{ marginTop: 12, display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'space-between' }}>
                    <button className="btn btn-sm" onClick={addCustomField}><Plus size={14} /> Add custom field</button>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button className="btn btn-sm" onClick={() => setView('library')}>Cancel</button>
                      <button className="btn btn-sm btn-primary" onClick={() => saveFields(true)}>
                        <Wand2 size={14} /> Generate
                      </button>
                      <button className="btn btn-sm btn-primary" onClick={saveFields}>
                        <CheckCircle2 size={14} /> Save template
                      </button>
                    </div>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      <input
        ref={uploadInputRef}
        type="file"
        accept={draft?.template_type === 'image' ? '.png,.jpg,.jpeg,.webp' : '.docx,.pptx'}
        hidden
        onChange={(e) => { handleUploadFile(e.target.files[0]); e.target.value = '' }}
      />
      <input
        ref={fileInputRef}
        type="file"
        accept={draft?.file_format === 'image' ? '.png,.jpg,.jpeg,.webp' : '.docx,.pptx'}
        hidden
        onChange={(e) => { const f = e.target.files[0]; if (f) handleReupload(f); e.target.value = '' }}
      />
      <input
        ref={previewInputRef}
        type="file"
        accept=".png,.jpg,.jpeg,.webp,.gif"
        hidden
        onChange={(e) => { handlePreviewUpload(e.target.files[0]); e.target.value = '' }}
      />

      {/* ================================== GENERATOR ================================== */}
      {view === 'generate' && genTpl && (
        <>
        <div className={`gen-editor-backdrop ${genPanelOpen ? 'show' : ''}`} onClick={() => setGenPanelOpen(false)} aria-hidden />
        <div className={`gen-grid ${genIsImage ? 'has-editor' : ''}`}>
          <div className="card">
            <div className="card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="bulk-tabs">
                <button className={`btn btn-sm ${!bulkMode ? 'btn-primary' : ''}`} onClick={() => { setBulkMode(false); setBulkResult(null); setPreviewHtml(null); setPreviewImg(null) }}>
                  Single
                </button>
                <button className={`btn btn-sm ${bulkMode ? 'btn-primary' : ''}`} onClick={() => { setBulkMode(true); setBulkResult(null); setPreviewHtml(null); setPreviewImg(null) }}>
                  Bulk (many at once)
                </button>
              </div>

              {!bulkMode ? (
                <>
                  {(genFields.length ? genFields : (genTpl.fields || [])).map((f) => {
                    const fieldType = f.field_key === 'purpose' ? 'text' : f.field_type
                    const purposeFallback = f.field_key === 'purpose' && !String(f.default_value ?? '').trim()
                      ? (String(f.options || '').split(/[\r\n,;]+/).map((s) => s.trim()).filter(Boolean)[0] || 'CERTIFICATE OF APPRECIATION')
                      : ''
                    const fval = values[f.field_key] ?? (String(f.default_value ?? '').trim() ? f.default_value : purposeFallback)
                    return (
                    <div className="field-block" key={f.field_key}>
                      <label>
                        {f.display_name || humanKey(f.field_key)} {f.required && <span style={{ color: '#dc2626' }}>*</span>}
                      </label>
                      {fieldType === 'longtext' ? (
                        <textarea className="fld" rows={3} value={fval} onChange={(e) => setValues((v) => ({ ...v, [f.field_key]: e.target.value }))} />
) : fieldType === 'select' ? (
                        <select
                          className={`fld ${showMissing && missing.includes(f.display_name || f.field_key) ? 'err' : ''}`}
                          value={fval}
                          onChange={(e) => setValues((v) => ({ ...v, [f.field_key]: e.target.value }))}
                        >
                          <option value="">Select…</option>
                                          {(f.options || '').split(/[\r\n,;]+/).map((s) => s.trim()).filter(Boolean).map((o) => <option key={o} value={o}>{o}</option>)}
                        </select>
                      ) : (
                        <input
                          className={`fld ${showMissing && missing.includes(f.display_name || f.field_key) ? 'err' : ''}`}
                          type={inputTypeFor(fieldType)}
                          placeholder={f.style?.placeholder || humanKey(f.field_key)}
                          value={fval}
                          onChange={(e) => setValues((v) => ({ ...v, [f.field_key]: e.target.value }))}
                        />
                      )}
                    </div>
                    )
                  })}

                  {showMissing && missing.length > 0 && (
                    <div className="missing-box"><AlertTriangle size={13} style={{ verticalAlign: -2, marginRight: 6 }} />Missing: <b>{missing.join(', ')}</b></div>
                  )}

                  <button className="btn btn-primary" onClick={doGenerate} disabled={generating}>
                    {generating ? <><span className="progress" /> Generating…</> : <><Sparkles size={15} /> Generate certificate</>}
                  </button>
                </>
              ) : (
                <>
                  <div className="wiz-hint" style={{ fontSize: 12, margin: 0 }}>
                    Paste one name per line to create a row for each, then generate all certificates in one go. Each certificate gets its own number.
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: 'minmax(150px,220px) 1fr', gap: 10, alignItems: 'start' }}>
                    <div className="field-block">
                      <label>Date <span className="bulk-shared-label">same for all</span></label>
                      <input
                        className="fld"
                        type="date"
                        value={bulkDate}
                        onChange={(e) => setBulkDate(e.target.value)}
                        title="Defaults to today's date. Past dates are allowed."
                      />
                      <div style={{ fontSize: 11, color: 'var(--ink-soft)' }}>Defaults to today — past dates allowed</div>
                    </div>
                    <div className="field-block">
                      <label>Event / occasion <span className="bulk-shared-label">same for all</span></label>
                      <input
                        className="fld"
                        type="text"
                        placeholder="e.g. Annual Sports Day 2026"
                        value={bulkEvent}
                        onChange={(e) => setBulkEvent(e.target.value)}
                      />
                    </div>
                  </div>

                  {(!bulkRows.length) && (
                    <>
                      <div className="field-block">
                        <label>Names (one per line)</label>
                        <textarea
                          className="bulk-paste"
                          placeholder={`Example:\nRohan Mehta\nSneha Patil\nAarav Verma`}
                          value={bulkPaste}
                          onChange={(e) => setBulkPaste(e.target.value)}
                        />
                        <button className="btn btn-sm btn-primary" style={{ alignSelf: 'flex-start' }} onClick={applyBulkPaste}>
                          <Users size={14} /> Load names into rows
                        </button>
                      </div>
                      <button className="btn btn-sm" onClick={addBulkRow}><Plus size={14} /> Add empty row</button>
                    </>
                  )}

                  {bulkRows.length > 0 && (
                    <>
                      <div className="field-block">
                        <label>{bulkRows.length} row{bulkRows.length === 1 ? '' : 's'} — fill the values or adjust names{(bulkDateKey || bulkEventKey) && ' (Date & Event apply to all)'}</label>
                        <div className="bulk-table">
                          <table>
                            <thead>
                              <tr>
                                <th>#</th>
                                {(genFields.length ? genFields : (genTpl.fields || [])).map((f) => (
                                  <th key={f.field_key}>{f.display_name || humanKey(f.field_key)}{f.required ? ' *' : ''}</th>
                                ))}
                                <th></th>
                              </tr>
                            </thead>
                            <tbody>
                              {bulkRows.map((r, ri) => (
                                <tr key={ri}>
                                  <td style={{ color: 'var(--ink-soft)' }}>{ri + 1}</td>
                                  {(genFields.length ? genFields : (genTpl.fields || [])).map((f) => {
                                  const sharedCell = f.field_key === bulkDateKey || f.field_key === bulkEventKey
                                  return (
                                    <td key={f.field_key}>
                                      {sharedCell ? (
                                        <span className="bulk-shared" title="Same for all rows — set it in the shared fields above">{r[f.field_key] || '—'}</span>
                                      ) : f.field_type === 'select' ? (
                                        <select
                                          value={r[f.field_key] ?? ''}
                                          onChange={(e) => patchBulkCell(ri, f.field_key, e.target.value)}
                                        >
                                          <option value="">Select…</option>
                          {(f.options || '').split(/[\r\n,;]+/).map((s) => s.trim()).filter(Boolean).map((o) => <option key={o} value={o}>{o}</option>)}
                                        </select>
                                      ) : (
                                        <input
                                          type={inputTypeFor(f.field_type)}
                                          value={r[f.field_key] ?? ''}
                                          placeholder={humanKey(f.field_key)}
                                          onChange={(e) => patchBulkCell(ri, f.field_key, e.target.value)}
                                        />
                                      )}
                                    </td>
                                  )
                                })}
                                  <td><button className="btn btn-sm" onClick={() => removeBulkRow(ri)}><Trash2 size={13} /></button></td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                        <div style={{ display: 'flex', gap: 8 }}>
                          <button className="btn btn-sm" onClick={addBulkRow}><Plus size={14} /> Add row</button>
                        </div>
                      </div>

                      {bulkResult && (
                        <div className="bulk-result">
                          <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 6 }}>
                            {bulkResult.ok} generated · {bulkResult.failed} failed
                          </div>
                          {bulkResult.results.map((r) => (
                            r.certificate ? (
                              <div className="ok-row" key={r.index}>
                                <CheckCircle2 size={14} style={{ color: '#166534', flexShrink: 0 }} />
                                <span className="hist-num">{r.certificate_number}</span>
                                <span className="hist-recipient">{r.certificate.recipient_name || '—'}</span>
                                <span className="hist-actions">
                                  <button className="btn btn-sm" title="Open generated file" onClick={() => saveOrOpen(r.certificate?.generated_pdf || r.generated_file, `${r.certificate_number}.${r.certificate?.generated_pdf ? 'pdf' : (genTpl.file_format === 'image' ? 'png' : genTpl.file_format)}`)}>
                                    <ExternalLink size={13} />
                                  </button>
                                </span>
                              </div>
                            ) : (
                              <div className="ok-row" key={r.index} style={{ color: '#991b1b' }}>
                                <AlertTriangle size={14} style={{ flexShrink: 0 }} />
                                <span>Row {r.index + 1} — {r.error}</span>
                              </div>
                            )
                          ))}
                        </div>
                      )}

                      <button className="btn btn-primary" onClick={doBulkGenerate} disabled={bulkBusy}>
                        {bulkBusy ? <><span className="progress" /> Generating {bulkRows.length}…</> : <><Sparkles size={15} /> Generate all {bulkRows.length}</>}
                      </button>
                    </>
                  )}
                </>
              )}
            </div>
          </div>

          <div className="preview-wrap">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
              <div style={{ fontSize: 12, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 8 }}>
                Preview
                {bulkMode && bulkRows.length > 1 && (
                  <label style={{ fontWeight: 400, display: 'inline-flex', alignItems: 'center', gap: 4, color: 'var(--ink-soft)' }}>
                    row
                    <select
                      value={Math.min(previewRowIdx, bulkRows.length - 1)}
                      onChange={(e) => { setPreviewRowIdx(Number(e.target.value)); setPreviewHtml(null); setPreviewImg(null) }}
                      style={{ padding: '3px 6px', borderRadius: 6, border: '1px solid var(--line)', fontSize: 12, outline: 'none' }}
                    >
                      {bulkRows.map((_, i) => <option key={i} value={i}>{i + 1}</option>)}
                    </select>
                    of {bulkRows.length}
                  </label>
                )}
                {genTpl.file_format === 'pptx' && genTpl.preview_image && <span style={{ fontWeight: 400, color: 'var(--ink-soft)' }}>(template image)</span>}
                {genIsImage && <span style={{ fontWeight: 400, color: 'var(--ink-soft)' }}>Click a field to edit · drag to move</span>}
              </div>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
              {genIsImage && (
                <button
                  type="button"
                  className="btn btn-sm gen-edit-toggle"
                  onClick={() => setGenPanelOpen(true)}
                  title="Open design properties"
                >
                  <SlidersHorizontal size={13} /> Edit design
                </button>
              )}
              {(previewImg || genTpl.preview_image) && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setGenFullOpen(true)}
                  title="Open full screen preview"
                >
                  <Maximize2 size={13} /> Full screen
                </button>
              )}
              <button
                className="btn btn-sm"
                onClick={() => handlePreviewPick(genTpl.id)}
                disabled={previewUploadBusy}
                title="Set the image shown for this template (needed to preview PowerPoint templates)"
              >
                {previewUploadBusy ? <Loader2 size={13} className="spin" /> : <UploadCloud size={13} />} {genTpl.preview_image ? 'Replace image' : 'Upload image'}
              </button>
              </div>
            </div>
            {previewBusy && (
              <div className="preview-loading"><Loader2 size={13} className="spin" /> Updating preview…</div>
            )}
            {previewImg ? (
              genIsImage ? (
                <div className="cert-paper" style={{ padding: 12, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--bg,#f3f4f6)' }}>
                  <div className="gen-stage" onPointerDown={(e) => { if (e.target === e.currentTarget) setGenSelKey(null) }}>
                    <div className="gen-stage-img">
                      <img
                        ref={genImgRef}
                        src={previewImg}
                        alt={genTpl.name}
                        draggable={false}
                        onError={() => { setPreviewImg(null) }}
                      />
                      {genShowGrid && <div className="gen-stage-grid" aria-hidden />}
                      {(genFields.length ? genFields : (genTpl.fields || [])).map((f) => {
                        const st = f.style || {}
                        if (st.hidden) return null
                        const isSel = f.field_key === genSelKey
                        const showBorder = isSel || (genShowBorders && st.showBorder !== false)
                        const x = Number(st.x) || 0
                        const y = Number(st.y) || 0
                        const w = Number(st.width) || 100
                        const h = Number(st.height) || 40
                        return (
                          <div
                            key={f.field_key}
                            className={`gen-stage-fld ${isSel ? 'sel' : ''} ${showBorder ? '' : 'noborder'}`}
                            style={{
                              left: `${(x / genCanvasW) * 100}%`,
                              top: `${(y / genCanvasH) * 100}%`,
                              width: `${(w / genCanvasW) * 100}%`,
                              height: `${(h / genCanvasH) * 100}%`,
                            }}
                            onPointerDown={(e) => startGenDrag(f.field_key, e)}
                            title={`${f.display_name || f.field_key} — click to edit, drag to move`}
                          >
                            <span className="gen-stage-tag">{f.display_name || f.field_key}</span>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="cert-paper" style={{ padding: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--bg,#f3f4f6)' }}>
                  <img src={previewImg} alt={genTpl.name} onError={() => { setPreviewImg(null) }} style={{ maxWidth: '100%', maxHeight: '72vh', objectFit: 'contain' }} />
                </div>
              )
            ) : previewHtml ? (
              <div className="cert-paper" dangerouslySetInnerHTML={{ __html: previewHtml }} />
            ) : genTpl.file_format === 'pptx' ? (
              previewNote ? (
                <div className="cert-paper cert-fallback" style={{ color: '#991b1b' }}>
                  <div><AlertTriangle size={18} style={{ margin: '0 auto 8px', display: 'block' }} />{previewNote}</div>
                </div>
              ) : genTpl.preview_image ? (
                <div className="cert-paper" style={{ padding: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--bg,#f3f4f6)' }}>
                  <img src={genTpl.preview_image} alt={genTpl.name} style={{ maxWidth: '100%', maxHeight: '72vh', objectFit: 'contain' }} />
                </div>
              ) : (
                <div className="cert-paper cert-fallback" style={{ color: 'var(--ink-soft)' }}>
                  As you type the fields, the first slide renders here live.
                </div>
              )
            ) : genTpl.file_format === 'docx' ? (
              previewNote ? (
                <div className="cert-paper cert-fallback" style={{ color: '#991b1b' }}>
                  <div><AlertTriangle size={18} style={{ margin: '0 auto 8px', display: 'block' }} />{previewNote}</div>
                </div>
              ) : genTpl.preview_image ? (
                <div className="cert-paper" style={{ padding: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--bg,#f3f4f6)' }}>
                  <img src={genTpl.preview_image} alt={genTpl.name} style={{ maxWidth: '100%', maxHeight: '72vh', objectFit: 'contain' }} />
                </div>
              ) : (
                <div className="cert-paper cert-fallback" style={{ color: 'var(--ink-soft)' }}>
                  As you type the fields, the certificate renders here live.
                </div>
              )
            ) : genIsImage ? (
              previewNote ? (
                <div className="cert-paper cert-fallback" style={{ color: '#991b1b' }}>
                  <div><AlertTriangle size={18} style={{ margin: '0 auto 8px', display: 'block' }} />{previewNote}</div>
                </div>
              ) : (
                <div className="cert-paper cert-fallback" style={{ color: 'var(--ink-soft)' }}>
                  <Loader2 size={18} className="spin" />
                  <div>Rendering preview…</div>
                </div>
              )
            ) : (
              <div className="cert-paper cert-fallback">
                <Presentation size={26} style={{ color: '#c2410c' }} />
                <div><b>PPTX template</b> — as you type the required fields, the first slide renders here live.</div>
                <div style={{ fontSize: 12, color: 'var(--ink-soft)' }}>It can take a moment on first load. You can also upload a screenshot as the resting preview image.</div>
                <button className="btn btn-sm" onClick={() => saveOrOpen(genTpl.template_file, `${genTpl.name}.${genTpl.file_format}`)}>
                  <Download size={14} /> Open base template
                </button>
              </div>
            )}
          </div>

          {genIsImage && (
            <CertificateGeneratePanel
              fields={genFields.length ? genFields : (genTpl.fields || [])}
              selectedKey={genSelKey}
              onSelect={(key) => { setGenSelKey(key); setGenPanelTab('field') }}
              onPatchField={patchGenField}
              onPatchStyle={patchGenStyle}
              canvasW={genCanvasW}
              canvasH={genCanvasH}
              backgroundSrc={genTpl.preview_image}
              tab={genPanelTab}
              setTab={setGenPanelTab}
              showGrid={genShowGrid}
              setShowGrid={setGenShowGrid}
              showBorders={genShowBorders}
              setShowBorders={setGenShowBorders}
              open={genPanelOpen}
              onClose={() => setGenPanelOpen(false)}
              canManage={canManage}
              dirty={genDirty}
              saving={genSaving}
              onSave={saveGenDesign}
              onReset={resetGenDesign}
            />
          )}
        </div>
        {genFullOpen && (previewImg || genTpl.preview_image) && (
          <div
            className="gen-fullscreen"
            role="dialog"
            aria-modal="true"
            aria-label={`${genTpl.name} full screen preview`}
            onClick={(e) => { if (e.target === e.currentTarget) setGenFullOpen(false) }}
          >
            <div className="gen-fullscreen-head">
              <div className="gen-fullscreen-title">{genTpl.name} <span>· Full screen preview</span></div>
              <button type="button" className="gen-fullscreen-close" onClick={() => setGenFullOpen(false)} aria-label="Close full screen preview">
                <X size={15} /> Close
              </button>
            </div>
            <div className="gen-fullscreen-stage" onClick={(e) => { if (e.target === e.currentTarget) setGenFullOpen(false) }}>
              {previewBusy && <div className="gen-fullscreen-busy"><Loader2 size={12} className="spin" /> Updating preview…</div>}
              <img src={previewImg || genTpl.preview_image} alt={`${genTpl.name} full screen preview`} onError={() => setGenFullOpen(false)} />
            </div>
          </div>
        )}
        </>
      )}

    </div>
  )
}