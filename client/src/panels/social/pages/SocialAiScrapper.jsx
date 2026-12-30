import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../../../api/auth'
import { toast } from '../../../components/Toast'
import './socialMapsScraper.css'
import './socialAiScrapper.css'

const apiGet = (path) => api(path, { _prefix: 'ucs', cache: 'no-store' })
const apiGetBlob = (path) => api(path, { _prefix: 'ucs', raw: true, cache: 'no-store' }).then((response) => response.blob())
const apiPost = (path, body) => api(path, { method: 'POST', body: JSON.stringify(body || {}), _prefix: 'ucs' })
const apiPut = (path, body) => api(path, { method: 'PUT', body: JSON.stringify(body || {}), _prefix: 'ucs' })
const apiPatch = (path, body) => api(path, { method: 'PATCH', body: JSON.stringify(body || {}), _prefix: 'ucs' })
const apiDelete = (path) => api(path, { method: 'DELETE', _prefix: 'ucs' })

const slugify = (value) => String(value || 'leads').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50) || 'leads'
const saveBlob = (blob, name) => {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

const STATUS_META = {
  pending: { label: 'Queued', cls: 'is-running' },
  working: { label: 'Working', cls: 'is-running' },
  ok: { label: 'Done', cls: 'is-done' },
  failed: { label: 'Failed', cls: 'is-failed' },
}

function Icon({ name, size = 16 }) {
  const c = {
    width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
    strokeWidth: 1.9, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true,
  }
  switch (name) {
    case 'search': return <svg {...c}><circle cx="11" cy="11" r="7" /><line x1="21" y1="21" x2="16.65" y2="16.65" /></svg>
    case 'sparkle': return <svg {...c}><path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3L12 3Z" /></svg>
    case 'folder': return <svg {...c}><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>
    case 'map': return <svg {...c}><path d="M12 21s-6-5.2-6-10a6 6 0 1 1 12 0c0 4.8-6 10-6 10z" /><circle cx="12" cy="11" r="2.3" /></svg>
    case 'mail': return <svg {...c}><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 7l9 6 9-6" /></svg>
    case 'phone': return <svg {...c}><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.2 4.2 2 2 0 0 1 4.2 2h3a2 2 0 0 1 2 1.7c.1.9.3 1.8.7 2.7a2 2 0 0 1-.4 2.1L8.1 9.9a16 16 0 0 0 6 6l1.4-1.4a2 2 0 0 1 2.1-.4c.9.4 1.8.6 2.7.7a2 2 0 0 1 1.7 2.1z" /></svg>
    case 'globe': return <svg {...c}><circle cx="12" cy="12" r="10" /><line x1="2" y1="12" x2="22" y2="12" /><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" /></svg>
    case 'users': return <svg {...c}><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M23 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" /></svg>
    case 'trending': return <svg {...c}><path d="M22 7l-8.5 8.5-5-5L2 17" /><path d="M16 7h6v6" /></svg>
    case 'play': return <svg {...c}><polygon points="6 4 20 12 6 20 6 4" /></svg>
    case 'external': return <svg {...c}><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" /><polyline points="15 3 21 3 21 9" /><line x1="10" y1="14" x2="21" y2="3" /></svg>
    case 'refresh': return <svg {...c}><polyline points="23 4 23 10 17 10" /><polyline points="1 20 1 14 7 14" /><path d="M3.5 9a9 9 0 0 1 14.9-3.4L23 10" /><path d="M20.5 15a9 9 0 0 1-14.9 3.4L1 14" /></svg>
    case 'trash': return <svg {...c}><polyline points="3 6 5 6 21 6" /><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" /></svg>
    case 'key': return <svg {...c}><circle cx="7.5" cy="15.5" r="4" /><path d="m10.5 12.5 8.5-8.5 2 2-2 2 2 2-2.5 2.5-2-2-1.5 1.5" /></svg>
    case 'close': return <svg {...c}><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
    default: return null
  }
}

function SearchSelect({ value, options, onChange, placeholder, disabled = false, ariaLabel }) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const rootRef = useRef(null)
  const selected = options.find((option) => String(option.value) === String(value)) || null
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return options
    return options.filter((option) => String(option.label || '').toLowerCase().includes(q))
  }, [options, query])
  useEffect(() => {
    if (!open) return undefined
    const onDown = (event) => { if (rootRef.current && !rootRef.current.contains(event.target)) setOpen(false) }
    const onKey = (event) => { if (event.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])
  useEffect(() => { if (!open) setQuery('') }, [open])
  useEffect(() => { if (disabled) setOpen(false) }, [disabled])
  return (
    <div className={`mp-combo${open ? ' is-open' : ''}`} ref={rootRef}>
      <button
        type="button"
        className="mp-input mp-select mp-combo-trigger"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span className={selected ? '' : 'is-placeholder'}>{selected?.label || placeholder}</span>
      </button>
      {open && (
        <div className="mp-combo-menu">
          <div className="mp-combo-search">
            <Icon name="search" size={13} />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search..."
              aria-label={`Search ${ariaLabel}`}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  if (filtered[0]) { onChange(filtered[0].value); setOpen(false) }
                }
              }}
            />
          </div>
          <div className="mp-combo-options" role="listbox">
            {filtered.length === 0 ? (
              <div className="mp-combo-empty">No matches found</div>
            ) : filtered.map((option) => (
              <button
                key={option.value}
                type="button"
                role="option"
                aria-selected={String(option.value) === String(value)}
                className={`mp-combo-option${String(option.value) === String(value) ? ' is-selected' : ''}`}
                onClick={() => { onChange(option.value); setOpen(false) }}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

const fmtDate = (value) => {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
}

const pct = (part, whole) => (whole > 0 ? `${Math.round((Number(part || 0) / Number(whole)) * 100)}%` : '—')

const progressFor = (job) => {
  if (!job) return 0
  if (['ok', 'failed'].includes(job.status)) return 100
  return Math.max(0, Math.min(100, Number(job.progress?.percent) || 0))
}

const stageLine = (job) => {
  if (!job) return ''
  if (job.status === 'pending') return 'Queued — starting AI research…'
  if (job.status === 'failed') return job.error || 'AI scrape failed.'
  if (job.status === 'ok') {
    const found = Number(job.foundCount) || 0
    const saved = Number(job.savedCount) || 0
    return `Done — ${found} lead${found === 1 ? '' : 's'} found, ${saved} saved to folder.`
  }
  const p = job.progress || {}
  if (job.stage === 'searching') return 'Searching public websites for matching businesses…'
  if (job.stage === 'reading') return `Reading business websites (${p.fetched || 0} of ${p.found || 0})…`
  if (job.stage === 'extracting') return 'Gemini AI is extracting names, phones and emails…'
  if (job.stage === 'saving') return 'Saving leads into the selected folder…'
  return 'Working…'
}

const confidenceClass = (value) => {
  const n = Number(value) || 0
  if (n >= 75) return 'is-high'
  if (n >= 50) return 'is-mid'
  return 'is-low'
}

export default function SocialAiScrapper() {
  const [locations, setLocations] = useState({ states: [], citiesByState: {}, districtsByState: {} })
  const [config, setConfig] = useState({ configured: false, model: '', source: 'missing', systemConfigured: false, keys: [] })
  const [geminiKeyName, setGeminiKeyName] = useState('')
  const [geminiKeyInput, setGeminiKeyInput] = useState('')
  const [selectedKeyId, setSelectedKeyId] = useState('')
  const [savingKey, setSavingKey] = useState(false)
  const [keyModalOpen, setKeyModalOpen] = useState(false)
  const [keyModalError, setKeyModalError] = useState('')
  const [folders, setFolders] = useState([])
  const [jobs, setJobs] = useState([])
  const [summary, setSummary] = useState(null)
  const [kpiPeriod, setKpiPeriod] = useState('all')
  const [activeJobId, setActiveJobId] = useState('')
  const [activeJob, setActiveJob] = useState(null)
  const [loadingJob, setLoadingJob] = useState(false)
  const [starting, setStarting] = useState(false)
  const [openFolderId, setOpenFolderId] = useState('')
  const [folderLeads, setFolderLeads] = useState([])
  const [folderLeadsTotal, setFolderLeadsTotal] = useState(0)
  const [folderAllTotal, setFolderAllTotal] = useState(0)
  const [folderCategories, setFolderCategories] = useState([])
  const [folderCategory, setFolderCategory] = useState('')
  const [folderSearchInput, setFolderSearchInput] = useState('')
  const [folderSearch, setFolderSearch] = useState('')
  const [folderLeadsLoading, setFolderLeadsLoading] = useState(false)
  const [folderLeadsError, setFolderLeadsError] = useState('')
  const [folderExporting, setFolderExporting] = useState(false)
  const [deletingLeadId, setDeletingLeadId] = useState('')
  const [error, setError] = useState('')
  const [form, setForm] = useState({
    businessType: '', state: 'MH', district: '', city: '', targetCount: 10, folderId: '',
  })
  const activeRef = useRef('')
  const summarySeq = useRef(0)
  useEffect(() => { activeRef.current = activeJobId }, [activeJobId])

  useEffect(() => {
    if (!keyModalOpen) return undefined
    const onKey = (event) => {
      if (event.key === 'Escape') {
        setKeyModalOpen(false)
        setKeyModalError('')
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [keyModalOpen])

  const loadFolders = useCallback(async (preferId = '') => {
    try {
      const data = await apiGet('/maps-folders')
      const list = Array.isArray(data?.folders) ? data.folders : []
      list.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime())
      setFolders(list)
      setForm((prev) => {
        if (prev.folderId && list.some((folder) => String(folder.id) === String(prev.folderId))) return prev
        const wanted = preferId || (list[0] ? String(list[0].id) : '')
        return { ...prev, folderId: wanted }
      })
    } catch { setFolders([]) }
  }, [])

  const loadFolderLeads = useCallback(async (folderId, category = '', search = '') => {
    if (!folderId) {
      setFolderLeads([]); setFolderLeadsTotal(0); setFolderAllTotal(0); setFolderCategories([]); setFolderLeadsError('')
      return
    }
    setFolderLeadsLoading(true); setFolderLeadsError('')
    try {
      const qs = new URLSearchParams({ limit: '200' })
      if (category) qs.set('category', category)
      if (search) qs.set('search', search)
      const data = await apiGet(`/maps-folders/${folderId}/leads?${qs.toString()}`)
      setFolderLeads(Array.isArray(data?.leads) ? data.leads : [])
      setFolderLeadsTotal(Number(data?.total) || 0)
      setFolderAllTotal(Number(data?.allTotal ?? data?.total) || 0)
      setFolderCategories(Array.isArray(data?.categories) ? data.categories : [])
    } catch (e) {
      setFolderLeadsError(e?.message || 'Could not load folder leads.')
      setFolderLeads([]); setFolderLeadsTotal(0); setFolderAllTotal(0); setFolderCategories([])
    } finally {
      setFolderLeadsLoading(false)
    }
  }, [])

  const openFolder = useMemo(
    () => folders.find((folder) => String(folder.id) === String(openFolderId)) || null,
    [folders, openFolderId],
  )

  useEffect(() => {
    const timer = window.setTimeout(() => setFolderSearch(folderSearchInput.trim()), 300)
    return () => window.clearTimeout(timer)
  }, [folderSearchInput])

  useEffect(() => {
    if (openFolderId) loadFolderLeads(openFolderId, folderCategory, folderSearch)
  // Reload when the folder lead count changes too (e.g. after an AI scrape saves leads).
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openFolderId, folderCategory, folderSearch, openFolder?.leadCount, loadFolderLeads])

  const loadJobs = useCallback(async () => {
    try {
      const data = await apiGet('/social/ai-scrapper/jobs?limit=25')
      setJobs(Array.isArray(data?.jobs) ? data.jobs : [])
    } catch { /* keep */ }
  }, [])

  const loadSummary = useCallback(async () => {
    const seq = ++summarySeq.current
    try {
      const data = await apiGet('/social/ai-scrapper/summary')
      if (seq === summarySeq.current) setSummary(data)
    } catch { /* keep */ }
  }, [])

  const loadJobDetail = useCallback(async (id, silent = false) => {
    if (!id) return
    if (!silent) setLoadingJob(true)
    try {
      const data = await apiGet(`/social/ai-scrapper/jobs/${id}`)
      if (activeRef.current && String(activeRef.current) !== String(id)) return
      setActiveJob(data?.job || null)
    } catch (e) {
      if (!silent) setError(e?.message || 'Could not load the AI scrape job.')
    } finally {
      if (!silent) setLoadingJob(false)
    }
  }, [])

  const applyConfig = useCallback((data) => {
    if (!data) return
    const keys = Array.isArray(data.keys) ? data.keys : []
    setConfig((prev) => ({ ...prev, ...data, keys }))
    setSelectedKeyId((prev) => {
      if (prev && keys.some((key) => String(key.id) === String(prev))) return prev
      return keys[0] ? String(keys[0].id) : ''
    })
  }, [])

  useEffect(() => {
    let alive = true
    apiGet('/social/maps-scraper/locations').then((data) => {
      if (!alive) return
      const states = Array.isArray(data?.states) ? data.states : []
      setLocations({
        states,
        citiesByState: data?.citiesByState && typeof data.citiesByState === 'object' ? data.citiesByState : {},
        districtsByState: data?.districtsByState && typeof data.districtsByState === 'object' ? data.districtsByState : {},
      })
      setForm((prev) => {
        if (prev.state && states.some((state) => state.code === prev.state)) return prev
        const fallback = states.find((state) => state.code === 'MH')?.code || states[0]?.code || ''
        return { ...prev, state: fallback, district: '', city: '' }
      })
    }).catch(() => {})
    apiGet('/social/ai-scrapper/config').then((data) => { if (alive) applyConfig(data) }).catch(() => {})
    loadFolders()
    loadJobs()
    loadSummary()
    const timer = window.setInterval(() => { loadJobs(); loadSummary() }, 5000)
    return () => { alive = false; window.clearInterval(timer) }
  }, [applyConfig, loadFolders, loadJobs, loadSummary])

  const activeIsLive = activeJob && ['pending', 'working'].includes(activeJob.status)
  useEffect(() => {
    if (!activeJobId) return undefined
    loadJobDetail(activeJobId)
    return undefined
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeJobId])

  useEffect(() => {
    if (!activeJobId || !activeIsLive) return undefined
    const timer = window.setInterval(async () => {
      await loadJobDetail(activeJobId, true)
      await loadJobs()
    }, 2200)
    return () => window.clearInterval(timer)
  }, [activeJobId, activeIsLive, loadJobDetail, loadJobs])

  useEffect(() => {
    if (!activeJob || activeJob.status === 'working' || activeJob.status === 'pending') return
    if (activeJob.status === 'ok') loadFolders()
    loadSummary()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeJob?.status, activeJob?.savedCount])

  const districtOptions = useMemo(
    () => locations.districtsByState?.[form.state] || [],
    [locations, form.state],
  )
  const cityOptions = useMemo(
    () => locations.citiesByState?.[form.state] || [],
    [locations, form.state],
  )

  const saveGeminiKey = async () => {
    if (savingKey) return
    const name = geminiKeyName.trim()
    const key = geminiKeyInput.trim()
    if (!name) { setKeyModalError('Give this Gemini key a name.'); return }
    if (!key) { setKeyModalError('Paste your Gemini API key first.'); return }
    setKeyModalError('')
    setSavingKey(true)
    try {
      const data = await apiPut('/social/ai-scrapper/config', { name, apiKey: key })
      applyConfig(data)
      if (data?.savedKeyId) setSelectedKeyId(String(data.savedKeyId))
      setGeminiKeyName('')
      setGeminiKeyInput('')
      setKeyModalOpen(false)
      toast('success', `Gemini key "${name}" saved.`)
    } catch (e) {
      setKeyModalError(e?.message || 'Could not save the Gemini API key.')
    } finally {
      setSavingKey(false)
    }
  }

  const createFolder = async () => {
    const name = window.prompt('New folder name')
    if (!name || !name.trim()) return
    try {
      const data = await apiPost('/maps-folders', { name: name.trim() })
      if (data?.folder?.id) {
        const createdFolder = data.folder
        setFolders((prev) => [createdFolder, ...prev.filter((f) => String(f.id) !== String(createdFolder.id))])
        setForm((f) => ({ ...f, folderId: String(createdFolder.id) }))
        setFolderCategory('')
        setFolderSearch('')
        setFolderSearchInput('')
        setOpenFolderId(String(createdFolder.id))
      }
      await loadFolders(data?.folder?.id ? String(data.folder.id) : '')
      toast('success', 'Folder created.')
    } catch (e) { setError(e?.message || 'Could not create the folder.') }
  }

  const renameFolder = async (target = null) => {
    const selected = (target && target.id ? target : null) || folders.find((f) => String(f.id) === String(form.folderId))
    if (!selected) return
    const name = window.prompt('Rename folder', selected.name)
    if (name == null) return
    const trimmed = name.trim()
    if (!trimmed || trimmed === selected.name) return
    try {
      await apiPatch(`/maps-folders/${selected.id}`, { name: trimmed })
      await loadFolders()
      toast('success', 'Folder renamed.')
    } catch (e) { setError(e?.message || 'Could not rename the folder.') }
  }

  const deleteFolder = async (target = null) => {
    const selected = (target && target.id ? target : null) || folders.find((f) => String(f.id) === String(form.folderId))
    if (!selected) return
    const count = Number(selected.leadCount) || 0
    const ok = window.confirm(
      `Delete folder "${selected.name}"?` +
      (count > 0 ? `\n\nAll ${count} saved lead${count === 1 ? '' : 's'} inside it will also be deleted.` : '') +
      '\n\nThis cannot be undone.',
    )
    if (!ok) return
    try {
      await apiDelete(`/maps-folders/${selected.id}`)
      if (String(openFolderId) === String(selected.id)) {
        setOpenFolderId('')
        setFolderLeads([]); setFolderLeadsTotal(0); setFolderAllTotal(0); setFolderCategories([])
      }
      await loadFolders()
      toast('success', 'Folder deleted.')
    } catch (e) { setError(e?.message || 'Could not delete the folder.') }
  }

  const downloadFolderExcel = async () => {
    if (!openFolderId || folderExporting) return
    setFolderExporting(true)
    try {
      const qs = new URLSearchParams()
      if (folderCategory) qs.set('category', folderCategory)
      if (folderSearch) qs.set('search', folderSearch)
      const query = qs.toString()
      const blob = await apiGetBlob(`/maps-folders/${openFolderId}/leads/export${query ? `?${query}` : ''}`)
      const suffix = `${folderCategory ? `-${slugify(folderCategory)}` : ''}${folderSearch ? `-${slugify(folderSearch)}` : ''}`
      saveBlob(blob, `folder-${slugify(openFolder?.name || 'leads')}-leads${suffix}.xlsx`)
      toast('success', 'Excel sheet downloaded.')
    } catch (e) {
      setError(e?.message || 'Could not download folder leads.')
    } finally {
      setFolderExporting(false)
    }
  }

  const deleteFolderLeadRow = async (lead) => {
    if (!lead?.id || !openFolderId || deletingLeadId) return
    const ok = window.confirm(`Delete "${lead.name || 'this lead'}" from this folder?\n\nThis cannot be undone.`)
    if (!ok) return
    setDeletingLeadId(String(lead.id))
    try {
      await apiDelete(`/maps-folders/${openFolderId}/leads/${lead.id}`)
      setFolderLeads((prev) => prev.filter((l) => String(l.id) !== String(lead.id)))
      setFolderLeadsTotal((n) => Math.max(0, n - 1))
      setFolderAllTotal((n) => Math.max(0, n - 1))
      await Promise.all([loadFolderLeads(openFolderId, folderCategory, folderSearch), loadFolders()])
      toast('success', 'Lead deleted.')
    } catch (e) {
      setError(e?.message || 'Could not delete the lead.')
    } finally {
      setDeletingLeadId('')
    }
  }

  const startScrape = async () => {
    if (starting) return
    setError('')
    const businessType = form.businessType.trim()
    const city = form.city.trim()
    if (!businessType) { setError('Enter a business type to find leads for.'); return }
    if (!form.folderId) { setError('Create and select a folder to save the leads.'); return }
    const stateName = locations.states.find((state) => state.code === form.state)?.name || form.state
    setStarting(true)
    try {
      const data = await apiPost('/social/ai-scrapper/jobs', {
        businessType,
        state: stateName,
        district: form.district.trim(),
        city,
        targetCount: Number(form.targetCount) || 10,
        folderId: form.folderId,
        geminiKeyId: selectedKeyId || null,
        useSystemGemini: !selectedKeyId,
      })
      const job = data?.job
      if (job?.id) {
        activeRef.current = job.id
        setActiveJobId(job.id)
        setActiveJob(job)
        setJobs((prev) => [job, ...prev.filter((item) => item.id !== job.id)])
      }
      toast('success', 'AI Scrapper started — searching public websites and extracting contact details.')
      loadJobs()
      loadSummary()
    } catch (e) {
      setError(e?.message || 'Could not start the AI scrape.')
    } finally {
      setStarting(false)
    }
  }

  const removeJob = async (job) => {
    if (!window.confirm(`Delete this AI scrape history entry for "${job.keyword}"? Saved folder leads stay.`)) return
    try {
      await apiDelete(`/social/ai-scrapper/jobs/${job.id}`)
      if (String(activeJobId) === String(job.id)) {
        activeRef.current = ''
        setActiveJobId('')
        setActiveJob(null)
      }
      await loadJobs()
      loadSummary()
      toast('success', 'AI scrape removed.')
    } catch (e) { setError(e?.message || 'Could not delete the scrape.') }
  }

  const openJob = (job) => {
    activeRef.current = job.id
    setActiveJobId(job.id)
    setActiveJob(null)
  }

  const folderName = (id) => folders.find((folder) => String(folder.id) === String(id))?.name || ''
  const selectedFolder = useMemo(
    () => folders.find((folder) => String(folder.id) === String(form.folderId)) || null,
    [folders, form.folderId],
  )
  const results = Array.isArray(activeJob?.results) ? activeJob.results : []
  const savedFolder = folderName(activeJob?.savedFolderId || activeJob?.folderId)

  const kpis = useMemo(() => {
    const cards = [
      { id: 'leads', label: 'Total Leads Scraped', icon: 'sparkle' },
      { id: 'emails', label: 'Valid Emails', icon: 'mail' },
      { id: 'whatsapp', label: 'WhatsApp Valid', icon: 'phone' },
      { id: 'social', label: 'Social Profiles', icon: 'users' },
      { id: 'jobs', label: 'Scrapes Run', icon: 'trending' },
    ]
    return cards.map((card) => {
      const s = kpiPeriod === 'today' ? (summary?.today || {}) : (summary || {})
      const total = s.totalLeads ?? 0
      const withEmail = s.savedWithEmail ?? 0
      const withPhone = s.savedWithPhone ?? 0
      const valid = s.validEmails ?? 0
      const waValid = s.whatsappValid ?? 0
      if (card.id === 'leads') {
        return {
          ...card, value: total,
          pill: kpiPeriod === 'today' ? 'today' : 'all scrapes',
          hint: kpiPeriod === 'today' ? "Today's AI-scraped leads after filters" : 'Kept after filters, across every AI scrape',
        }
      }
      if (card.id === 'emails') {
        return {
          ...card, value: valid, pill: pct(valid, withEmail),
          hint: `${withEmail} found · ${s.invalidEmails ?? 0} invalid`,
        }
      }
      if (card.id === 'whatsapp') {
        return {
          ...card, value: waValid, pill: pct(waValid, withPhone),
          hint: `${withPhone} saved · ${s.whatsappInvalid ?? 0} not on WA`,
        }
      }
      if (card.id === 'social') {
        return {
          ...card, value: s.withSocial ?? 0, pill: pct(s.withSocial, total),
          hint: 'Instagram, Facebook, LinkedIn & more',
        }
      }
      return {
        ...card, value: s.jobs ?? 0,
        pill: s.activeJobs ? `${s.activeJobs} running` : 'idle',
        hint: 'AI reads public websites for each run',
      }
    })
  }, [summary, kpiPeriod])

  return (
    <div className="social-mp ai-scrapper-page">
      <div className="ai-sc-head">
        <div className="ai-sc-title">
          <span className="ai-sc-badge"><Icon name="sparkle" size={18} /></span>
          <div>
            <h1>AI Scrapper</h1>
            <p>AI finds business leads from public websites — names, phone numbers, emails and websites — and saves them into your folder.</p>
          </div>
        </div>
        <div className={`ai-sc-model${config.configured ? ' is-ready' : ' is-off'}`}>
          <span className="ai-sc-dot" />
          {config.configured
            ? `Gemini AI - ${config.model || 'configured'}${config.keys?.length ? (config.canViewAllKeys ? ' - All users keys' : config.keys.length > 1 ? ' - Your keys' : ' - Your key') : ''}`
            : 'Gemini API key not configured'}
        </div>
      </div>

      {error && <div className="mp-banner is-error" role="alert"><span>{error}</span></div>}

      <div className="mp-kpi-bar ai-sc-kpi-bar">
        <div className="ai-sc-kpi-bar-right">
          <span className="mp-kpi-bar-label">Summary period</span>
          <span className="mp-kpi-period" role="group" aria-label="Summary period">
            <button
              type="button"
              className={kpiPeriod === 'today' ? 'is-active' : ''}
              onClick={() => setKpiPeriod('today')}
            >Today</button>
            <button
              type="button"
              className={kpiPeriod === 'all' ? 'is-active' : ''}
              onClick={() => setKpiPeriod('all')}
            >All</button>
          </span>
          <button
            type="button"
            className="mp-btn mp-btn-primary"
            onClick={() => { setKeyModalError(''); setKeyModalOpen(true) }}
          >
            <Icon name="key" size={14} />
            <span>Add API key</span>
          </button>
        </div>
      </div>

      <section className="mp-kpis" aria-label="AI Scrapper summary">
        {kpis.map((k) => (
          <article key={k.id} className="mp-kpi">
            <div className="mp-kpi-top">
              <span>{k.label}</span>
              <Icon name={k.icon} size={16} />
            </div>
            <div className="mp-kpi-value">
              <strong>{k.value}</strong>
              <span className="mp-pill is-green">{k.pill}</span>
            </div>
            <p>{k.hint}</p>
          </article>
        ))}
      </section>

      <div className="ai-sc-top-grid">
      <section className="mp-card ai-sc-form-card" aria-label="AI Scrapper form">
        <div className="mp-card-head">
          <span className="mp-card-icon"><Icon name="sparkle" size={18} /></span>
          <div>
            <h2>What leads do you want?</h2>
            <p>Enter a business type and location. AI searches the public web, reads business websites and extracts contact details.</p>
          </div>
        </div>

        <div className="mp-form-row mp-row-2">
          <label className="mp-field">
            <span className="mp-label">What · Business type</span>
            <input
              className="mp-input"
              value={form.businessType}
              onChange={(e) => setForm((f) => ({ ...f, businessType: e.target.value }))}
              placeholder="schools, dentists, gyms, hotels, manufacturers…"
              maxLength={140}
              onKeyDown={(e) => { if (e.key === 'Enter') startScrape() }}
            />
          </label>
          <label className="mp-field">
            <span className="mp-label">How many leads</span>
            <input
              className="mp-input"
              type="number"
              min={1}
              max={100}
              value={form.targetCount}
              onChange={(e) => setForm((f) => ({ ...f, targetCount: Math.max(1, Math.min(100, Number(e.target.value) || 1)) }))}
            />
          </label>
        </div>

        <div className="mp-form-row mp-row-3">
          <div className="mp-field">
            <span className="mp-label">Where · State</span>
            <SearchSelect
              value={form.state}
              options={locations.states.map((state) => ({ value: state.code, label: state.name }))}
              onChange={(value) => setForm((f) => ({ ...f, state: value, district: '', city: '' }))}
              placeholder={locations.states.length ? 'Select state…' : 'Loading states…'}
              disabled={!locations.states.length}
              ariaLabel="State"
            />
          </div>
          <div className="mp-field">
            <span className="mp-label">Where · District (optional)</span>
            <SearchSelect
              value={form.district}
              options={districtOptions.map((district) => ({ value: district, label: district }))}
              onChange={(value) => setForm((f) => ({ ...f, district: value, city: '' }))}
              placeholder={districtOptions.length ? 'Select district (optional)…' : 'No districts'}
              disabled={!districtOptions.length}
              ariaLabel="District"
            />
          </div>
          <div className="mp-field">
            <span className="mp-label">Where · City / Area (optional)</span>
            <SearchSelect
              value={form.city}
              options={cityOptions.map((city) => ({ value: city, label: city }))}
              onChange={(value) => setForm((f) => ({ ...f, city: value }))}
              placeholder={!form.state ? 'Select state first' : cityOptions.length ? 'Select city / area (optional)…' : 'Loading cities…'}
              disabled={!cityOptions.length}
              ariaLabel="City"
            />
          </div>
        </div>

        <div className="mp-field">
          <span className="mp-label">Save leads in folder</span>
          <div className="mp-folder-row">
            <select
              className="mp-input mp-select mp-folder-select"
              value={form.folderId}
              onChange={(e) => setForm((f) => ({ ...f, folderId: e.target.value }))}
              aria-label="Save AI leads in folder"
            >
              {folders.length === 0 && <option value="">Create a folder first</option>}
              {folders.map((folder) => (
                <option key={folder.id} value={folder.id}>
                  {folder.name}{folder.ownerName ? ` — ${folder.ownerName}` : ''}
                </option>
              ))}
            </select>
            <button type="button" className="mp-btn mp-btn-soft" onClick={createFolder}>+ New folder</button>
            {selectedFolder?.canManage && (
              <>
                <button type="button" className="mp-btn mp-btn-ghost" onClick={() => renameFolder(selectedFolder)} title="Rename this folder">Rename</button>
                <button type="button" className="mp-btn mp-btn-danger" onClick={() => deleteFolder(selectedFolder)} title="Delete this folder and its saved leads">Delete</button>
              </>
            )}
          </div>
        </div>

        <div className="mp-field">
          <span className="mp-label">Gemini key for this run</span>
          <select
            className="mp-input mp-select"
            value={selectedKeyId}
            onChange={(e) => setSelectedKeyId(e.target.value)}
            aria-label="Gemini API key for this run"
          >
            {config.keys?.length === 0 && (
              <option value="">
                {config.systemConfigured ? 'Shared system key' : 'No Gemini key saved (website extraction only)'}
              </option>
            )}
            {config.keys?.length > 0 && config.systemConfigured && (
              <option value="">Use shared system key</option>
            )}
            {(config.keys || []).map((key) => (
              <option key={key.id} value={key.id}>
                {key.name}
                {config.canViewAllKeys ? ` — ${key.isMine ? 'You' : (key.ownerName || key.ownerUserId || 'User')}` : ''}
                {' '}({key.maskedKey})
              </option>
            ))}
          </select>
        </div>

        <div className="ai-sc-foot">
          <span className="mp-hint">Public websites only · no invented emails/phones · phone + email validated automatically · duplicates skipped.</span>
          <button
            type="button"
            className="mp-btn mp-btn-primary mp-btn-lg"
            onClick={startScrape}
            disabled={starting || !form.businessType.trim() || !form.folderId}
          >
            {starting ? <span className="mp-spin" /> : <Icon name="play" size={15} />}
            <span>{starting ? 'Starting…' : 'Find Leads with AI'}</span>
          </button>
        </div>
      </section>

        <section className="mp-card ai-sc-runs-card" aria-label="AI Scrape history">
          <div className="ai-sc-runs-inner">
          <div className="mp-runs-head">
            <div>
              <h2>Recent AI Scrapes</h2>
              <p>Latest AI lead searches</p>
            </div>
            <button type="button" className="mp-mini-btn" onClick={loadJobs}>
              <Icon name="refresh" size={13} /> Refresh
            </button>
          </div>
          {jobs.length === 0 ? (
            <div className="mp-empty-note">No AI scrapes yet. Start one above.</div>
          ) : (
            <div className="mp-runs-list">
              {jobs.map((job) => {
                const meta = STATUS_META[job.status] || STATUS_META.pending
                return (
                  <div key={job.id} className={`mp-run ai-sc-run${activeJobId === job.id ? ' is-selected' : ''}`}>
                    <button type="button" className="ai-sc-run-main" onClick={() => openJob(job)}>
                      <div className="mp-run-head">
                        <div>
                          <strong>{job.businessType} in {[job.city, job.district, job.state].filter(Boolean).join(', ') || 'India'}</strong>
                          <span className="mp-run-sub">
                            {fmtDate(job.createdAt)} · {job.foundCount || 0} found · {job.savedCount || 0} saved
                          </span>
                        </div>
                        <span className={`mp-run-status ${meta.cls}`}>{meta.label}</span>
                      </div>
                      <p className="mp-run-meta">{stageLine(job)}</p>
                    </button>
                    <button type="button" className="mp-icon-btn is-danger" title="Delete this entry" onClick={() => removeJob(job)}>
                      <Icon name="trash" size={13} />
                    </button>
                  </div>
                )
              })}
            </div>
          )}
          </div>
        </section>
      </div>

      <section className="mp-card ai-sc-results-card" aria-label="AI Scrape Results">
          {!activeJobId ? (
            <div className="ai-sc-empty">
              <span className="ai-sc-empty-ico"><Icon name="sparkle" size={24} /></span>
              <h3>Start an AI scrape</h3>
              <p>AI will search public websites for businesses matching your keyword and location, extract contact details, and save them into your selected folder.</p>
            </div>
          ) : loadingJob && !activeJob ? (
            <div className="mp-empty-note">Loading AI scrape…</div>
          ) : activeJob ? (
            <>
              <div className="mp-results-head">
                <div className="mp-results-title">
                  <div className="mp-results-title-row">
                    <h2>{activeJob.businessType} in {[activeJob.city, activeJob.district, activeJob.state].filter(Boolean).join(', ') || 'India'}</h2>
                    <span className={`mp-run-status ${(STATUS_META[activeJob.status] || STATUS_META.pending).cls}`}>
                      {(STATUS_META[activeJob.status] || STATUS_META.pending).label}
                    </span>
                    {activeJob.progress?.ai_used && <span className="mp-pill is-blue">Gemini AI</span>}
                  </div>
                  <div className="mp-results-meta">
                    <span>{[activeJob.city, activeJob.district, activeJob.state].filter(Boolean).join(', ') || 'India'}</span>
                    <span>·</span>
                    <span>Target {activeJob.targetCount}</span>
                    {savedFolder && <><span>·</span><span>Folder: {savedFolder}</span></>}
                  </div>
                </div>
              </div>

              {['pending', 'working'].includes(activeJob.status) && (
                <div className="mp-progress-row">
                  <div className="mp-progress-text">
                    <span><strong>Working:</strong> {stageLine(activeJob)}</span>
                    <span className="mp-mono">{progressFor(activeJob)}%</span>
                  </div>
                  <div className="mp-track is-running" role="progressbar" aria-valuenow={progressFor(activeJob)} aria-valuemin={0} aria-valuemax={100}>
                    <div className="mp-track-fill" style={{ width: `${Math.max(3, progressFor(activeJob))}%` }} />
                  </div>
                </div>
              )}

              {activeJob.status === 'failed' && (
                <div className="mp-banner is-error" role="status"><span>{activeJob.error || 'AI scrape failed.'}</span></div>
              )}
              {activeJob.status === 'ok' && (
                <div className={`mp-banner ${activeJob.error ? 'is-notice' : 'is-ok'}`} role="status">
                  <span>
                    {stageLine(activeJob)}
                    {activeJob.error && activeJob.error !== activeJob.progress?.warning ? ` — ${activeJob.error}` : ''}
                  </span>
                </div>
              )}

              {activeJob.status === 'ok' && (Array.isArray(results) ? results.length > 0 : false) && activeJob.progress?.warning && (
                <div className="mp-banner is-notice" role="status"><span>{activeJob.progress.warning}</span></div>
              )}

              {results.length > 0 && (
                <>
                  <div className="mp-chips">
                    <span className="mp-chip"><Icon name="sparkle" size={13} /> <strong>{results.length}</strong> found</span>
                    <span className="mp-chip"><Icon name="phone" size={13} /> <strong>{results.filter((lead) => lead.phone).length}</strong> with phone</span>
                    <span className="mp-chip"><Icon name="mail" size={13} /> <strong>{results.filter((lead) => lead.email).length}</strong> with email</span>
                    <span className="mp-chip"><Icon name="folder" size={13} /> <strong>{activeJob.savedCount || 0}</strong> saved</span>
                    {Number(activeJob.progress?.ingest?.skipped || 0) > 0 && (
                      <span className="mp-chip"><strong>{activeJob.progress.ingest.skipped}</strong> already in another folder</span>
                    )}
                    {Number(activeJob.progress?.ingest?.duplicatesIgnored || 0) > 0 && (
                      <span className="mp-chip"><strong>{activeJob.progress.ingest.duplicatesIgnored}</strong> duplicate</span>
                    )}
                    {Number(activeJob.progress?.ingest?.rejected || 0) > 0 && (
                      <span className="mp-chip"><strong>{activeJob.progress.ingest.rejected}</strong> rejected (non-mobile)</span>
                    )}
                  </div>
                  <div className="mp-table-wrap">
                    <table className="mp-table ai-sc-table">
                      <thead>
                        <tr>
                          <th>Business</th>
                          <th>Phone</th>
                          <th>Email</th>
                          <th>Website</th>
                          <th>Category</th>
                          <th>Source</th>
                          <th>AI score</th>
                        </tr>
                      </thead>
                      <tbody>
                        {results.map((lead, index) => {
                          const site = String(lead.website || '')
                          const siteHref = /^https?:\/\//i.test(site) ? site : site ? `https://${site}` : ''
                          const sourceHref = /^https?:\/\//i.test(String(lead.sourceUrl || '')) ? lead.sourceUrl : ''
                          return (
                            <tr key={`${lead.email || lead.phone || lead.name}-${index}`}>
                              <td>
                                <div className="mp-biz-name">{lead.name || '—'}</div>
                                {lead.address ? <div className="mp-biz-address" title={lead.address}>{lead.address}</div> : null}
                              </td>
                              <td>{lead.phone ? <span className="mp-phone">{lead.phone}</span> : <span className="mp-muted">—</span>}</td>
                              <td>{lead.email ? <span className="mp-email">{lead.email}</span> : <span className="mp-muted">—</span>}</td>
                              <td>
                                {siteHref ? (
                                  <a className="mp-site" href={siteHref} target="_blank" rel="noopener noreferrer">
                                    {site.replace(/^https?:\/\//i, '').replace(/\/+$/, '').slice(0, 34)}
                                  </a>
                                ) : <span className="mp-muted">—</span>}
                              </td>
                              <td>{lead.category || <span className="mp-muted">—</span>}</td>
                              <td>
                                {sourceHref ? (
                                  <a className="mp-btn mp-btn-ghost ai-sc-source-btn" href={sourceHref} target="_blank" rel="noopener noreferrer" title={sourceHref}>
                                    <Icon name="external" size={12} /> Source
                                  </a>
                                ) : <span className="mp-muted">—</span>}
                              </td>
                              <td>
                                <span className={`ai-sc-score ${confidenceClass(lead.confidence)}`}>{Number(lead.confidence) || 0}</span>
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </>
          ) : (
            <div className="mp-empty-note">Select a job to view results.</div>
          )}
        </section>

      <section className="mp-card mp-folders-card" aria-label="Saved folders">
        <div className="mp-folders-head">
          <div className="mp-card-head">
            <span className="mp-card-icon"><Icon name="folder" size={19} /></span>
            <div>
              <h2>Folders</h2>
              <p>Click a folder to open its saved leads and check them.</p>
            </div>
          </div>
          <button
            type="button"
            className="mp-mini-btn"
            onClick={() => { loadFolders(); if (openFolderId) loadFolderLeads(openFolderId, folderCategory, folderSearch) }}
          >
            Refresh
          </button>
        </div>
        {folders.length === 0 ? (
          <div className="mp-empty-note">No folders yet. Create one above with + New folder.</div>
        ) : (
          <div className="mp-folder-cards">
            {folders.map((folder) => {
              const active = String(folder.id) === String(openFolderId)
              const count = Number(folder.leadCount) || 0
              return (
                <button
                  key={folder.id}
                  type="button"
                  className={`mp-folder-card${active ? ' is-active' : ''}`}
                  onClick={() => {
                    if (String(folder.id) !== String(openFolderId)) {
                      setFolderCategory('')
                      setFolderSearch('')
                      setFolderSearchInput('')
                    }
                    setOpenFolderId(String(folder.id))
                  }}
                  title={folder.ownerName ? `Owned by ${folder.ownerName}` : folder.name}
                >
                  <span className="mp-folder-card-icon"><Icon name="folder" size={16} /></span>
                  <span className="mp-folder-card-body">
                    <strong>{folder.name}</strong>
                    <span>{folder.ownerName ? `${folder.ownerName} · ` : ''}{count} lead{count === 1 ? '' : 's'}</span>
                  </span>
                </button>
              )
            })}
          </div>
        )}
        {openFolderId && (
          <div className="mp-folder-view">
            <div className="mp-folder-view-head">
              <div>
                <h3>{openFolder?.name || 'Folder'}</h3>
                <p>
                  {openFolder?.ownerName ? `Owner: ${openFolder.ownerName} · ` : ''}
                  {folderLeadsLoading
                    ? 'Loading leads…'
                    : (folderCategory || folderSearch)
                      ? `${folderLeadsTotal} of ${folderAllTotal} leads${folderCategory ? ` in ${folderCategory}` : ''}${folderSearch ? `${folderCategory ? ' · ' : ' '}matching "${folderSearch}"` : ''}`
                      : `${folderLeadsTotal} saved lead${folderLeadsTotal === 1 ? '' : 's'}`}
                </p>
              </div>
              <div className="mp-folder-view-actions">
                {openFolder?.canManage && (
                  <button type="button" className="mp-mini-btn" onClick={() => renameFolder(openFolder)} title="Rename this folder">Rename</button>
                )}
                <button type="button" className="mp-mini-btn is-primary" onClick={downloadFolderExcel} disabled={folderExporting || folderLeadsTotal === 0}>
                  {folderExporting ? 'Preparing…' : 'Download Excel'}
                </button>
                <button type="button" className="mp-mini-btn" onClick={() => loadFolderLeads(openFolderId, folderCategory, folderSearch)} disabled={folderLeadsLoading}>Refresh leads</button>
                <button type="button" className="mp-mini-btn" onClick={() => setOpenFolderId('')}>Close</button>
              </div>
            </div>
            <div className="mp-filters mp-folder-filters">
              <div className="mp-search mp-folder-search">
                <Icon name="search" size={14} />
                <input
                  type="search"
                  value={folderSearchInput}
                  onChange={(e) => setFolderSearchInput(e.target.value)}
                  placeholder="Search name, phone, email, address or category…"
                  aria-label="Search saved leads in this folder"
                />
              </div>
              <select
                className="mp-input mp-select mp-filter-select"
                value={folderCategory}
                onChange={(e) => setFolderCategory(e.target.value)}
                aria-label="Filter folder leads by category"
              >
                <option value="">All categories ({folderAllTotal})</option>
                {folderCategories.map((category) => (
                  <option key={category.name} value={category.name}>{category.name} ({category.count})</option>
                ))}
              </select>
              {folderCategory && (
                <button type="button" className="mp-mini-btn" onClick={() => setFolderCategory('')}>Clear category</button>
              )}
              {folderSearchInput && (
                <button type="button" className="mp-mini-btn" onClick={() => setFolderSearchInput('')}>Clear search</button>
              )}
            </div>
            {folderLeadsError && <div className="mp-banner is-error" role="alert"><span>{folderLeadsError}</span></div>}
            {folderLeadsLoading && folderLeads.length === 0 ? (
              <div className="mp-empty-note">Loading folder leads…</div>
            ) : folderLeads.length === 0 ? (
              <div className="mp-empty-note">
                {folderCategory || folderSearch
                  ? `No leads match${folderSearch ? ` "${folderSearch}"` : ''}${folderCategory ? `${folderSearch ? ' in' : ''} category "${folderCategory}"` : ''}.`
                  : 'No saved leads in this folder yet.'}
              </div>
            ) : (
              <>
                <div className="mp-table-wrap">
                  <table className="mp-table">
                    <thead>
                      <tr>
                        <th>Business</th>
                        <th>Phone</th>
                        <th>WhatsApp</th>
                        <th>Email</th>
                        <th>Category</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {folderLeads.map((lead) => {
                        const deleting = deletingLeadId === String(lead.id)
                        return (
                          <tr key={lead.id}>
                            <td>
                              <div className="mp-biz-name">{lead.name || '—'}</div>
                              {lead.address ? <div className="mp-biz-address" title={lead.address}>{lead.address}</div> : null}
                            </td>
                            <td>{lead.phone || <span className="mp-muted">—</span>}</td>
                            <td>
                              {lead.whatsappValid === true ? <span className="mp-pill is-green">Valid</span>
                                : lead.whatsappValid === false ? <span className="mp-pill is-red">Not on WA</span>
                                : <span className="mp-pill is-amber">Pending</span>}
                            </td>
                            <td>
                              {lead.email ? (
                                <>
                                  <div className="mp-email-text">{lead.email}</div>
                                  {lead.emailValid === true ? <span className="mp-pill is-green">Valid</span>
                                    : lead.emailValid === false ? <span className="mp-pill is-red">Invalid</span>
                                    : <span className="mp-pill is-amber">Pending</span>}
                                </>
                              ) : <span className="mp-muted">—</span>}
                            </td>
                            <td>{lead.category || <span className="mp-muted">—</span>}</td>
                            <td>
                              <button
                                type="button"
                                className="mp-mini-btn is-danger"
                                disabled={deleting || Boolean(deletingLeadId)}
                                onClick={() => deleteFolderLeadRow(lead)}
                              >
                                {deleting ? 'Deleting…' : 'Delete'}
                              </button>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
                {folderLeadsTotal > folderLeads.length && (
                  <div className="mp-hint">Showing first {folderLeads.length} of {folderLeadsTotal} leads.</div>
                )}
              </>
            )}
          </div>
        )}
      </section>

      {keyModalOpen && (
        <div
          className="ai-sc-modal-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !savingKey) {
              setKeyModalOpen(false)
              setKeyModalError('')
            }
          }}
        >
          <div className="ai-sc-modal" role="dialog" aria-modal="true" aria-labelledby="ai-sc-key-modal-title">
            <div className="ai-sc-modal-head">
              <div>
                <h2 id="ai-sc-key-modal-title">Add Gemini API key</h2>
                <p>Save a named key for AI Scrapper runs. The key is verified with Gemini and only shown masked after saving.</p>
              </div>
              <button
                type="button"
                className="mp-icon-btn"
                aria-label="Close add API key dialog"
                disabled={savingKey}
                onClick={() => { setKeyModalOpen(false); setKeyModalError('') }}
              >
                <Icon name="close" size={15} />
              </button>
            </div>
            {config.canViewAllKeys && (config.keys || []).length > 0 && (
              <div className="ai-sc-modal-keys">
                <div className="ai-sc-modal-keys-head">
                  <strong>Saved keys from all users</strong>
                  <span>{config.keys.length} key{config.keys.length === 1 ? '' : 's'}</span>
                </div>
                <div className="ai-sc-modal-key-list">
                  {(config.keys || []).map((key) => {
                    const active = String(selectedKeyId) === String(key.id)
                    const owner = key.isMine ? 'You' : (key.ownerName || key.ownerUserId || 'User')
                    return (
                      <div key={key.id} className={`ai-sc-modal-key${active ? ' is-active' : ''}`}>
                        <div className="ai-sc-modal-key-main">
                          <strong>{key.name}</strong>
                          <span>{key.maskedKey} · {owner}</span>
                        </div>
                        {active ? (
                          <span className="mp-pill is-blue">Selected</span>
                        ) : (
                          <button
                            type="button"
                            className="mp-mini-btn"
                            onClick={() => {
                              setSelectedKeyId(String(key.id))
                              setKeyModalOpen(false)
                              setKeyModalError('')
                              toast('success', `Selected Gemini key "${key.name}" by ${owner}.`)
                            }}
                          >
                            Use key
                          </button>
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>
            )}
            <label className="ai-sc-modal-field">
              <span className="mp-label">Key name</span>
              <input
                className="mp-input"
                autoFocus
                value={geminiKeyName}
                onChange={(e) => setGeminiKeyName(e.target.value)}
                placeholder="Key name (e.g. Personal, Office)"
                aria-label="Gemini key name"
                maxLength={80}
              />
            </label>
            <label className="ai-sc-modal-field">
              <span className="mp-label">Gemini API key</span>
              <input
                className="mp-input"
                type="password"
                autoComplete="off"
                value={geminiKeyInput}
                onChange={(e) => setGeminiKeyInput(e.target.value)}
                placeholder="Paste Gemini API key (AIza...)"
                aria-label="Gemini API key"
                onKeyDown={(e) => { if (e.key === 'Enter') saveGeminiKey() }}
              />
            </label>
            {keyModalError && <div className="mp-banner is-error" role="alert"><span>{keyModalError}</span></div>}
            <div className="ai-sc-modal-actions">
              <button
                type="button"
                className="mp-btn mp-btn-ghost"
                disabled={savingKey}
                onClick={() => { setKeyModalOpen(false); setKeyModalError('') }}
              >
                Cancel
              </button>
              <button
                type="button"
                className="mp-btn mp-btn-primary"
                onClick={saveGeminiKey}
                disabled={savingKey || !geminiKeyName.trim() || !geminiKeyInput.trim()}
              >
                {savingKey ? <span className="mp-spin" /> : <Icon name="key" size={14} />}
                <span>{savingKey ? 'Checking...' : 'Save API key'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
