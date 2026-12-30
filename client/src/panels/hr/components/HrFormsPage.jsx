import { useState, useEffect, useMemo } from 'react'
import { useHR } from '../store'
import { deptLabel } from '../../../lib/labels'
import { isSignatureSigned } from '../signatureUtils'
import { formCompletion } from './HRForms'
import HRForms from './HRForms'
import { downloadFormsPdf } from './forms/downloadFormsPdf'
import { toast } from '../../../components/Toast'
import './hrLettersForms.css'

/* ───────────────────────── helpers ───────────────────────── */

const initialsOf = (name) => String(name || '').trim().split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?'
const titleCase = (s) => String(s || '').replace(/[_-]+/g, ' ').trim().replace(/\b\w/g, c => c.toUpperCase())

const progressTone = (pct) => (pct === 100 ? 'is-complete' : pct >= 50 ? 'is-mid' : 'is-low')
const employmentStatus = (w) => String(w.employment_status || (w.is_active ? 'active' : 'inactive') || 'active').toLowerCase()
const statusPillClass = (st) => {
  if (st === 'active') return 'is-sky'
  if (st === 'absconded') return 'is-red'
  if (st === 'offboarded') return 'is-gray'
  return 'is-neutral'
}

function findNgo(ngos, ngoId) {
  return (ngos || []).find(n => n.id === ngoId) || null
}

function buildPrintData(w, ngos) {
  const rec = findNgo(ngos, w.ngo_id)
  return {
    personal: {
      fullName: w.name || '',
      email: w.email || '',
      phone: w.phone || '',
      altPhone: w.alternate_phone || '',
      fatherHusband: w.father_husband_name || '',
      gender: w.gender || '',
      dob: w.dob ? String(w.dob).slice(0, 10) : '',
      maritalStatus: w.marital_status || '',
      address: w.address || '',
      city: w.city || '',
      state: w.state || '',
      pincode: w.pincode || '',
      panNumber: w.pan_number || '',
      aadhaarNumber: w.aadhar_number || '',
      permanentAddress: w.permanent_address || '',
      corrAddress: w.correspondence?.address || '',
      corrCity: w.correspondence?.city || '',
      corrState: w.correspondence?.state || '',
      corrPincode: w.correspondence?.pincode || '',
    },
    education: (w.education || []).map((e) => ({
      degree: e.degree || '',
      institution: e.institution || '',
      university: e.university || '',
      year: (e.year_of_passing || e.year)?.toString() || '',
      percentage: e.percentage?.toString() || '',
    })),
    organizations: (w.previous_organizations || []).map((o) => ({
      name: o.organization_name || o.name || '',
      role: o.role || o.designation || '',
      fromYear: o.from_year?.toString() || '',
      toYear: o.to_year?.toString() || '',
    })),
    family: (w.family || []).map((f) => ({
      name: f.name || '',
      relationship: f.relationship || '',
      occupation: f.occupation || '',
      phone: f.phone || '',
      dob: f.dob ? String(f.dob).slice(0, 10) : '',
    })),
    references: (w.references || []).map((r) => ({
      name: r.name || '',
      designation: r.designation || '',
      organization: r.organization || '',
      phone: r.phone || '',
    })),
    bank: {
      bankName: w.bank_name || '',
      accountHolder: w.account_holder_name || '',
      ifsc: w.ifsc_code || '',
      accountNo: w.account_number || '',
    },
    declarationDate: w.declaration_date ? String(w.declaration_date).slice(0, 10) : w.created_at ? String(w.created_at).slice(0, 10) : '',
    place: w.declaration_place || 'Mumbai',
    photo_url: w.photo_url || '',
    signature_url: isSignatureSigned(w) ? (w.signature_url || '') : '',
    signature_signed_at: w.signature_signed_at || null,
    signature_source: w.signature_source || null,
    ngoName: rec?.name || w.ngo_name || '',
    ngoCode: rec?.code || w.ngo_code || '',
  }
}

/* ───────────────────────── Component ───────────────────────── */

export default function HrFormsPage() {
  const { fetchWorkers, fetchNGOs } = useHR()

  const [workers, setWorkers] = useState([])
  const [ngos, setNgos] = useState([])
  const [loading, setLoading] = useState(true)

  const [formSearch, setFormSearch] = useState('')
  const [formStatus, setFormStatus] = useState('all')
  const [formView, setFormView] = useState('grid')
  const [downloadingId, setDownloadingId] = useState(null)
  const [editingWorkerId, setEditingWorkerId] = useState(null)

  const load = () => {
    setLoading(true)
    Promise.all([
      fetchWorkers().catch(() => []),
      fetchNGOs().catch(() => []),
    ]).then(([ws, ns]) => {
      setWorkers(Array.isArray(ws) ? ws : [])
      setNgos(Array.isArray(ns) ? ns : [])
    }).finally(() => setLoading(false))
  }

  useEffect(() => { load() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  /* ── HR forms data ── */
  const formRows = useMemo(() => workers.map(w => ({ worker: w, comp: formCompletion(w) })), [workers])

  const formStats = useMemo(() => {
    const complete = formRows.filter(r => r.comp.pct === 100).length
    return { total: formRows.length, complete, inProgress: formRows.length - complete }
  }, [formRows])

  const filteredForms = useMemo(() => {
    const q = formSearch.trim().toLowerCase()
    return formRows.filter(({ worker: w, comp }) => {
      if (q) {
        const hit = [w.name, w.email, w.department].some(v => String(v || '').toLowerCase().includes(q))
        if (!hit) return false
      }
      if (formStatus === 'complete' && comp.pct !== 100) return false
      if (formStatus === 'incomplete' && comp.pct === 100) return false
      return true
    })
  }, [formRows, formSearch, formStatus])

  const workerNgo = (w) => {
    const rec = findNgo(ngos, w.ngo_id)
    const code = rec?.code || rec?.name || w.ngo_code || ''
    return { code: String(code || '').toUpperCase() }
  }

  const handleDownloadPdf = async (w) => {
    if (downloadingId) return
    setDownloadingId(w.id)
    try {
      const safeName = String(w.name || 'Volunteer').trim().replace(/[^\w]+/g, '_') || 'Volunteer'
      await downloadFormsPdf(buildPrintData(w, ngos), `Joining_Form_${safeName}.pdf`)
    } catch (e) {
      console.error('PDF download failed:', e)
      toast(e.message || 'Could not download the PDF', 'error')
    } finally {
      setDownloadingId(null)
    }
  }

  /* ── Open full form (existing HR Forms editor) ── */
  if (editingWorkerId) {
    return (
      <HRForms
        key={editingWorkerId}
        initialWorkerId={editingWorkerId}
        onBack={() => { setEditingWorkerId(null); load() }}
      />
    )
  }

  return (
    <div className="hlf-page">
      <header className="hlf-head">
        <div className="hlf-head-copy">
          <span className="hlf-eyebrow">
            <span className="material-symbols-outlined" aria-hidden="true">assignment</span>
            VOLUNTEER JOINING FORMS{loading ? '' : ` · ${formStats.total} FORMS`}
          </span>
          <h1>HR Forms</h1>
          <p>Track volunteer joining form completion, review submitted details and print joining forms.</p>
        </div>
      </header>

      {loading ? (
        <div className="hlf-stack is-forms" aria-busy="true" aria-label="Loading HR forms">
          <div className="hlf-metrics">
            {[0, 1, 2].map(i => (
              <div key={i} className="hlf-metric">
                <div className="hlf-metric-copy">
                  <span className="hlf-sk" style={{ width: 96 + i * 14, height: 10 }} />
                  <span className="hlf-sk" style={{ width: 54, height: 28 }} />
                </div>
                <span className="hlf-sk" style={{ width: 40, height: 40, borderRadius: 12 }} />
              </div>
            ))}
          </div>

          <div className="hlf-card hlf-forms-toolbar">
            <div className="hlf-forms-tools">
              <span className="hlf-sk" style={{ width: '100%', maxWidth: 380, minWidth: 200, height: 34, borderRadius: 8 }} />
              <span className="hlf-sk" style={{ width: 130, height: 34, borderRadius: 8 }} />
            </div>
            <div className="hlf-forms-view">
              <span className="hlf-sk" style={{ width: 64, height: 10 }} />
              <span className="hlf-sk" style={{ width: 148, height: 36, borderRadius: 12 }} />
            </div>
          </div>

          <div className="hlf-forms-grid">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="hlf-form-card" aria-hidden="true">
                <div className="hlf-form-card-main">
                  <div className="hlf-thumb">
                    <span className="hlf-sk" style={{ width: '100%', height: 78, borderRadius: '6px 6px 0 0' }} />
                  </div>
                  <div className="hlf-form-card-body">
                    <div className="hlf-form-card-head">
                      <div className="hlf-person">
                        <span className="hlf-sk" style={{ width: 36, height: 36, borderRadius: 999, flexShrink: 0 }} />
                        <div className="hlf-person-copy">
                          <span className="hlf-sk" style={{ width: 96 + (i % 3) * 22, height: 12, marginBottom: 5 }} />
                          <span className="hlf-sk" style={{ width: 56, height: 9 }} />
                        </div>
                      </div>
                      <span className="hlf-sk" style={{ width: 52, height: 20, borderRadius: 999 }} />
                    </div>
                    <div className="hlf-progress">
                      <div className="hlf-progress-top">
                        <span className="hlf-sk" style={{ width: 72, height: 9 }} />
                        <span className="hlf-sk" style={{ width: 30, height: 9 }} />
                      </div>
                      <span className="hlf-sk" style={{ width: '100%', height: 6, borderRadius: 999 }} />
                    </div>
                  </div>
                </div>
                <div className="hlf-form-card-foot">
                  <span className="hlf-sk" style={{ width: 88, height: 10, borderRadius: 4 }} />
                  <span className="hlf-sk" style={{ width: 98, height: 10, borderRadius: 4 }} />
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <section className="hlf-stack is-forms" aria-label="HR joining forms">
          {/* Overview metrics */}
          <div className="hlf-metrics">
            <div className="hlf-metric">
              <div className="hlf-metric-copy">
                <span className="hlf-metric-label">TOTAL FORMS</span>
                <span className="hlf-metric-value">{formStats.total}</span>
              </div>
              <span className="hlf-metric-ico is-primary">
                <span className="material-symbols-outlined" aria-hidden="true">folder_shared</span>
              </span>
            </div>
            <div className="hlf-metric">
              <div className="hlf-metric-copy">
                <span className="hlf-metric-label">COMPLETED (100%)</span>
                <span className="hlf-metric-value is-sky">{formStats.complete}</span>
              </div>
              <span className="hlf-metric-ico is-sky">
                <span className="material-symbols-outlined" aria-hidden="true">verified</span>
              </span>
            </div>
            <div className="hlf-metric">
              <div className="hlf-metric-copy">
                <span className="hlf-metric-label">IN PROGRESS</span>
                <span className="hlf-metric-value is-amber">{formStats.inProgress}</span>
              </div>
              <span className="hlf-metric-ico is-amber">
                <span className="material-symbols-outlined" aria-hidden="true">pending_actions</span>
              </span>
            </div>
          </div>

          {/* Search, filter & view toggle */}
          <div className="hlf-card hlf-forms-toolbar">
            <div className="hlf-forms-tools">
              <label className="hlf-search">
                <span className="material-symbols-outlined" aria-hidden="true">search</span>
                <input
                  type="search"
                  placeholder="Search by name, email, or department..."
                  aria-label="Search HR forms"
                  value={formSearch}
                  onChange={e => setFormSearch(e.target.value)}
                />
              </label>
              <select
                value={formStatus}
                onChange={e => setFormStatus(e.target.value)}
                aria-label="Filter by status"
              >
                <option value="all">All statuses</option>
                <option value="complete">100% Complete ({formStats.complete})</option>
                <option value="incomplete">In Progress ({formStats.inProgress})</option>
              </select>
            </div>
            <div className="hlf-forms-view">
              <span className="hlf-forms-count">{filteredForms.length} form{filteredForms.length === 1 ? '' : 's'}</span>
              <div className="hlf-view-toggle" role="group" aria-label="View mode">
                <button
                  type="button"
                  aria-pressed={formView === 'grid'}
                  className={formView === 'grid' ? 'is-active' : ''}
                  onClick={() => setFormView('grid')}
                >
                  <span className="material-symbols-outlined" aria-hidden="true">grid_view</span>
                  <span>Grid</span>
                </button>
                <button
                  type="button"
                  aria-pressed={formView === 'list'}
                  className={formView === 'list' ? 'is-active' : ''}
                  onClick={() => setFormView('list')}
                >
                  <span className="material-symbols-outlined" aria-hidden="true">view_list</span>
                  <span>List</span>
                </button>
              </div>
            </div>
          </div>

          {/* Forms grid */}
          {formView === 'grid' && (
            <div className="hlf-forms-grid">
              {filteredForms.length ? filteredForms.map(({ worker: w, comp }) => {
                const nm = w.name || 'Unnamed volunteer'
                const ngoW = workerNgo(w)
                const st = employmentStatus(w)
                const tone = progressTone(comp.pct)
                return (
                  <div key={w.id} className="hlf-form-card">
                    <button
                      type="button"
                      className="hlf-form-card-main"
                      onClick={() => setEditingWorkerId(w.id)}
                      aria-label={`Open full form for ${nm}`}
                    >
                      <div className="hlf-thumb" aria-hidden="true">
                        <div className="hlf-thumb-page">
                          <div className="hlf-thumb-top">
                            <span>{ngoW.code || 'FORM'} · JOINING FORM</span>
                            <span className="material-symbols-outlined">description</span>
                          </div>
                          <div className="hlf-thumb-body">
                            <div className="hlf-thumb-lines">
                              <i style={{ width: '80%' }} />
                              <i style={{ width: '58%' }} />
                              <i style={{ width: '66%' }} />
                            </div>
                            <span className="hlf-thumb-photo">
                              <span className="material-symbols-outlined">person</span>
                            </span>
                          </div>
                        </div>
                      </div>
                      <div className="hlf-form-card-body">
                        <div className="hlf-form-card-head">
                          <div className="hlf-person">
                            <span className="hlf-avatar">
                              <span className="hlf-avatar-initials">{initialsOf(nm)}</span>
                              {w.photo_url && (
                                <img src={w.photo_url} alt="" onError={(e) => { e.currentTarget.style.display = 'none' }} />
                              )}
                            </span>
                            <div className="hlf-person-copy">
                              <b>{nm}</b>
                              <span>{w.department ? deptLabel(w.department) : 'Team Member'}</span>
                            </div>
                          </div>
                          <span className={`hlf-pill ${statusPillClass(st)}`}>{titleCase(st)}</span>
                        </div>
                        <div className="hlf-progress">
                          <div className="hlf-progress-top">
                            <span>COMPLETION</span>
                            <b className={tone}>{comp.pct}%</b>
                          </div>
                          <div className={`hlf-progress-track ${tone}`}>
                            <span style={{ width: `${comp.pct}%` }} />
                          </div>
                        </div>
                      </div>
                    </button>
                    <div className="hlf-form-card-foot">
                      <button
                        type="button"
                        className="hlf-btn is-link"
                        onClick={() => handleDownloadPdf(w)}
                        disabled={downloadingId === w.id}
                      >
                        <span className="material-symbols-outlined" aria-hidden="true">download</span>
                        <span>{downloadingId === w.id ? 'Downloading…' : 'Download PDF'}</span>
                      </button>
                      <button type="button" className="hlf-btn is-link is-open" onClick={() => setEditingWorkerId(w.id)}>
                        <span>Open Full Form</span>
                        <span className="material-symbols-outlined" aria-hidden="true">arrow_forward</span>
                      </button>
                    </div>
                  </div>
                )
              }) : (
                <div className="hlf-empty-card">
                  <span className="material-symbols-outlined" aria-hidden="true">folder_open</span>
                  <b>No forms match your filters</b>
                  <p>Try a different search term or status filter.</p>
                </div>
              )}
            </div>
          )}

          {/* List view */}
          {formView === 'list' && (
            <section className="hlf-card hlf-list-card" aria-label="HR forms list">
              <div className="hlf-table-wrap">
                <table className="hlf-table">
                  <thead>
                    <tr>
                      <th>Volunteer</th>
                      <th>Department</th>
                      <th>Completion</th>
                      <th>Status</th>
                      <th className="is-right">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredForms.length ? filteredForms.map(({ worker: w, comp }) => {
                      const nm = w.name || 'Unnamed volunteer'
                      const st = employmentStatus(w)
                      const tone = progressTone(comp.pct)
                      return (
                        <tr key={w.id}>
                          <td>
                            <div className="hlf-person">
                              <span className="hlf-avatar">
                                <span className="hlf-avatar-initials">{initialsOf(nm)}</span>
                                {w.photo_url && (
                                  <img src={w.photo_url} alt="" onError={(e) => { e.currentTarget.style.display = 'none' }} />
                                )}
                              </span>
                              <div className="hlf-person-copy">
                                <b>{nm}</b>
                                <span>{w.email || '—'}</span>
                              </div>
                            </div>
                          </td>
                          <td>{w.department ? deptLabel(w.department) : '—'}</td>
                          <td>
                            <div className="hlf-table-progress">
                              <div className={`hlf-progress-track ${tone}`}>
                                <span style={{ width: `${comp.pct}%` }} />
                              </div>
                              <b className={tone}>{comp.pct}%</b>
                            </div>
                          </td>
                          <td><span className={`hlf-pill ${statusPillClass(st)}`}>{titleCase(st)}</span></td>
                          <td className="is-right">
                            <div className="hlf-row-actions">
                              <button
                                type="button"
                                className="hlf-icon-btn"
                                aria-label={`Download PDF for ${nm}`}
                                title="Download PDF"
                                disabled={downloadingId === w.id}
                                onClick={() => handleDownloadPdf(w)}
                              >
                                <span className="material-symbols-outlined" aria-hidden="true">download</span>
                              </button>
                              <button
                                type="button"
                                className="hlf-btn is-link"
                                onClick={() => setEditingWorkerId(w.id)}
                              >
                                Open
                              </button>
                            </div>
                          </td>
                        </tr>
                      )
                    }) : (
                      <tr>
                        <td colSpan={5}><div className="hlf-empty">No forms match these filters.</div></td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </section>
      )}

    </div>
  )
}
