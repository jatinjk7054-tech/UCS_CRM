import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import * as XLSX from 'xlsx'
import { apiGet, apiPost, apiPatch, apiDelete } from '../api/auth'
import { UserCog, Trash2, MapPin, AlertCircle, CheckCircle2, X, MoreHorizontal, Eye, PencilLine, History, UserMinus, Search, ChevronDown, ChevronUp, ShieldOff } from 'lucide-react'
import { useUcs } from '../../../store'
import { useIsMobile } from '../../../hooks/useIsMobile'
import { useRealtime } from '../../../hooks/useRealtime'
import DonorTabs from '../components/DonorTabs'

// Soft accent palette cycled per NGO so each assignment card is instantly
// recognizable even when a donor spans several NGOs.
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

const initialsOf = (name) => (name || '?').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase()

const currency = (n) => {
  if (n == null || isNaN(n)) return '\u20B90'
  return '\u20B9' + Number(n).toLocaleString('en-IN', { maximumFractionDigits: 0 })
}

const SkeletonNum = ({ w = 48 }) => (
  <span className="sk-num" style={{ display: 'inline-block', width: w, height: 24, borderRadius: 6, background: 'linear-gradient(90deg,var(--bg) 25%,var(--line) 50%,var(--bg) 75%)', backgroundSize: '200% 100%', animation: 'sk-shimmer 1.4s infinite' }} />
)

const SkeletonRow = ({ cols }) => (
  <tr>{Array.from({ length: cols }, (_, i) => <td key={i}><span className="sk-num" style={{ display: 'inline-block', width: i === 0 ? 140 : i === 1 ? 110 : i === 2 ? 90 : i === 3 ? 80 : i === 4 ? 60 : 90, height: 14, borderRadius: 4, background: 'linear-gradient(90deg,var(--bg) 25%,var(--line) 50%,var(--bg) 75%)', backgroundSize: '200% 100%', animation: 'sk-shimmer 1.4s infinite' }} /></td>)}</tr>
)

const SkeletonCard = () => (
  <div className="donor-card">
    <div className="donor-card-head">
      <div className="donor-avatar" style={{ background: 'var(--line)' }} />
      <div style={{ flex: 1 }}><SkeletonNum w={140} /></div>
    </div>
    <SkeletonNum w={90} />
  </div>
)

const donorMeta = (d) => {
  const nameSource = String(d.name || '').trim()
  const altSource = String(d.bank_donor_name || d.agent_donor_name || '').trim()
  const name = nameSource || altSource || '-'
  const parts = name.split(' ').filter(Boolean)
  let secondary = ''
  if (altSource && altSource !== name) secondary = altSource
  else if (parts.length > 1) secondary = parts.slice(1).join(' ')
  else if (d.city) secondary = String(d.city)
  return { name, secondary, initial: String(name[0] || '?').toUpperCase() }
}

const AssignmentBlock = ({ list, isOpen, onToggle }) => {
  const hasMore = list.length > 3
  const visible = isOpen ? list : list.slice(0, 3)
  return (
    <div className="assign-cell-inner">
      <div className="assign-pills">
        {visible.map((a, i) => {
          const station = a.station && String(a.station).trim() ? String(a.station).trim() : ''
          const isDnd = String(a.status || '').toLowerCase() === 'dnd'
          // A DND is about the NGO, not about a missing agent. Show just
          // "NGO · DND" instead of "Unassigned agent · DND".
          const label = isDnd ? (a.ngo || a.ngo_name || a.name || 'DND') : (a.name || '—')
          return (
            <span
              key={a.id ?? `${a.name}|${a.station}|${i}`}
              className={`assign-pill${!isDnd && !station ? ' missing' : ''}${isDnd ? ' dnd' : ''}`}
              title={isDnd ? `${label} · DND` : `${a.name || '—'}${station ? ` · ${station}` : ' · no station'}`}
            >
              <span className="assign-pill-name">{label}</span>
              {!isDnd && station && <span className="assign-pill-station">· {station}</span>}
              {isDnd && <span className="assign-pill-dnd">· DND</span>}
            </span>
          )
        })}
      </div>
      {hasMore && (
        <button className="assign-expand" onClick={onToggle} aria-label={isOpen ? 'Show less assignments' : 'Show more assignments'} title={isOpen ? 'Show less assignments' : 'Show more assignments'}>
          {isOpen ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
        </button>
      )}
    </div>
  )
}

const DONOR_FIELDS = [
  ['name', 'Full Name'], ['mobile_number', 'Mobile Number'], ['mobile_2', 'Mobile 2'], ['email', 'Email'],
  ['address_1', 'Address Line 1'], ['address_2', 'Address Line 2'],
  ['pan_number', 'PAN Card'],
]

const fieldVal = (d, key) => {
  const v = d?.[key]
  if (v == null) return ''
  return String(v).slice(0, 10)
}

const inputStyle = { width: '100%', padding: '7px 9px', borderRadius: 6, border: '1px solid var(--line)', fontSize: 13, color: 'var(--ink)', background: '#fff', boxSizing: 'border-box' }

const filterSelectStyle = (has) => ({ padding: '7px 10px', borderRadius: 8, border: `1px solid ${has ? 'var(--sage)' : 'var(--line)'}`, fontSize: 12.5, background: has ? 'var(--sage-soft, #eff6ff)' : '#fff', color: 'var(--ink)', minWidth: 150, maxWidth: 190, fontFamily: 'inherit' })

// DND chooser: a donor can be assigned in several NGOs. Marking DND must name
// the NGO it applies to, otherwise the other NGOs lose a perfectly good lead.
function MarkDndModal({ donor, assignments, onClose, onSaved }) {
  const options = useMemo(() => {
    const map = new Map()
    for (const a of assignments || []) {
      if (!a?.ngo_id) continue
      const key = String(a.ngo_id)
      if (!map.has(key)) {
        map.set(key, {
          ngo_id: a.ngo_id,
          ngo_name: a.ngo_name || 'NGO',
          stations: [],
          agents: [],
          statuses: [],
        })
      }
      const o = map.get(key)
      if (a.station && !o.stations.includes(a.station)) o.stations.push(a.station)
      if (a.worker_name && !o.agents.includes(a.worker_name)) o.agents.push(a.worker_name)
      if (a.status && !o.statuses.includes(a.status)) o.statuses.push(a.status)
    }
    return [...map.values()]
  }, [assignments])

  const [selected, setSelected] = useState(() => {
    const firstLive = options.find(o => !o.statuses.every(s => String(s).toLowerCase() === 'dnd'))
    return String((firstLive || options[0])?.ngo_id || '')
  })
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  const submit = async () => {
    if (!selected || busy) return
    setBusy(true)
    setErr('')
    try {
      await apiPost(`/accounts/donors/${donor.id}/dnd`, {
        ngo_id: selected === '__all__' ? '' : selected,
        note,
      })
      onSaved?.()
    } catch (e) {
      setErr(e.message || 'Could not mark DND')
      setBusy(false)
    }
  }

  return (
    <div className="modal-overlay" onClick={e => { e.stopPropagation(); onClose() }} style={{ zIndex: 320 }}>
      <div className="modal" style={{ maxWidth: 520, width: '94%' }} onClick={e => e.stopPropagation()}>
        <div className="modal-head" style={{ justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{ width: 34, height: 34, borderRadius: 9, background: '#fef2f2', color: '#b91c1c', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <ShieldOff size={17} />
            </div>
            <div>
              <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--ink)' }}>Mark donor DND</div>
              <div style={{ fontSize: 11.5, color: 'var(--ink-soft)', marginTop: 1 }}>
                {donor.name || donor.mobile_number || 'Donor'} · choose the NGO this DND applies to
              </div>
            </div>
          </div>
          <button onClick={onClose} className="btn btn-icon" title="Close"><X size={16} /></button>
        </div>

        <div className="modal-body" style={{ padding: 18, maxHeight: '64vh', overflowY: 'auto' }}>
          {options.length === 0 ? (
            <div style={{ fontSize: 12.5, color: 'var(--ink-soft)', padding: '18px 0', textAlign: 'center' }}>
              This donor has no active NGO assignment to mark DND.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {options.map(o => {
                const key = String(o.ngo_id)
                const active = selected === key
                const alreadyDnd = o.statuses.length > 0 && o.statuses.every(s => String(s).toLowerCase() === 'dnd')
                return (
                  <label
                    key={key}
                    style={{
                      display: 'flex', alignItems: 'flex-start', gap: 10, cursor: 'pointer',
                      border: `1px solid ${active ? 'var(--sage)' : 'var(--line)'}`,
                      background: active ? 'var(--sage-soft, #eff6ff)' : '#fff',
                      borderRadius: 9, padding: '10px 12px',
                    }}
                  >
                    <input type="radio" name="dnd-ngo" value={key} checked={active} onChange={() => setSelected(key)} style={{ marginTop: 3 }} />
                    <div style={{ minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                        <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--ink)' }}>{o.ngo_name}</span>
                        {alreadyDnd && (
                          <span style={{ fontSize: 9.5, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '.04em', color: '#b91c1c', background: '#fee2e2', borderRadius: 999, padding: '2px 7px' }}>
                            Already DND
                          </span>
                        )}
                      </div>
                      <div style={{ fontSize: 11.5, color: 'var(--ink-soft)', marginTop: 2 }}>
                        {o.stations.length > 0 ? o.stations.join(', ') : 'No station'}
                        {' · '}
                        {o.agents.length > 0 ? o.agents.join(', ') : 'No agent'}
                      </div>
                    </div>
                  </label>
                )
              })}

              {options.length > 1 && (
                <label
                  style={{
                    display: 'flex', alignItems: 'flex-start', gap: 10, cursor: 'pointer',
                    border: `1px dashed ${selected === '__all__' ? '#fca5a5' : '#fecaca'}`,
                    background: selected === '__all__' ? '#fef2f2' : '#fff7ed',
                    borderRadius: 9, padding: '10px 12px',
                  }}
                >
                  <input type="radio" name="dnd-ngo" value="__all__" checked={selected === '__all__'} onChange={() => setSelected('__all__')} style={{ marginTop: 3 }} />
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 700, color: '#b91c1c' }}>All NGOs ({options.length})</div>
                    <div style={{ fontSize: 11, color: '#9a3412', marginTop: 2 }}>
                      Warning: donor ko har NGO me DND mark kar dega.
                    </div>
                  </div>
                </label>
              )}

              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, marginTop: 4 }}>
                <span style={{ fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.04em', color: 'var(--ink-soft)' }}>Note (optional)</span>
                <textarea
                  rows={2}
                  value={note}
                  onChange={e => setNote(e.target.value)}
                  placeholder="e.g. Donor ne call par DND bola"
                  style={{ ...inputStyle, resize: 'vertical', minHeight: 52 }}
                />
              </label>

              {err && (
                <div style={{ fontSize: 12, color: '#b91c1c', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 7, padding: '8px 10px' }}>
                  <AlertCircle size={13} style={{ verticalAlign: 'middle', marginRight: 5 }} />{err}
                </div>
              )}
            </div>
          )}
        </div>

        <div style={{ padding: '12px 18px', borderTop: '1px solid var(--line)', display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button className="btn btn-sm" onClick={onClose} disabled={busy}>Cancel</button>
          <button
            className="btn btn-sm"
            onClick={submit}
            disabled={busy || !selected || options.length === 0}
            style={{ color: '#fff', background: '#b91c1c', borderColor: '#b91c1c' }}
          >
            {busy ? 'Marking…' : 'Mark DND'}
          </button>
        </div>
      </div>
    </div>
  )
}

function DonorDetail({ donorId, onClose, onChanged, ngoOptions }) {
  const { user } = useUcs()
  const canManage = ['accounts', 'admin', 'super_admin'].includes(user?.role) || ['accounts', 'admin'].includes(user?.department)
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [editing, setEditing] = useState(false)
  const [form, setForm] = useState({})
  const [saving, setSaving] = useState(false)
  const [saveErr, setSaveErr] = useState('')
  const [agents, setAgents] = useState([])
  const [stationOpts, setStationOpts] = useState([])
  const [assignmentForm, setAssignmentForm] = useState({ ngo_id: '', worker_id: '', station: '' })
  const [editingAssignmentId, setEditingAssignmentId] = useState(null)
  const [assignmentBusy, setAssignmentBusy] = useState(false)
  const [assignmentErr, setAssignmentErr] = useState('')
  const [dndOpen, setDndOpen] = useState(false)

  useEffect(() => {
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = '' }
  }, [])

  const loadDetail = useCallback((id) => {
    setLoading(true)
    apiGet('/accounts/donors/' + id)
      .then(r => setData(r))
      .catch(e => console.error('Error:', e.message))
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => { loadDetail(donorId) }, [donorId, loadDetail])

  // Live: a donor's totals, assignment or receipt count change the moment a
  // lead is verified elsewhere. Without this the drawer kept showing the
  // pre-verification numbers until a manual reload.
  useRealtime('fro_donor_logs', { event: '*', onUpdate: () => { if (donorId) loadDetail(donorId) } })
  useRealtime('donor_profiles', { event: '*', onUpdate: () => { if (donorId) loadDetail(donorId) } })
  useRealtime('receipts', { event: '*', onInsert: () => { if (donorId) loadDetail(donorId) } })

  useEffect(() => {
    if (!canManage) return
    Promise.all([
      apiGet('/accounts/receipts/fro-workers'),
      apiGet('/accounts/stations-options'),
    ]).then(([workerRows, stationRows]) => {
      setAgents(Array.isArray(workerRows) ? workerRows : [])
      setStationOpts(stationRows?.options || [])
    }).catch(e => setAssignmentErr(e.message))
  }, [canManage])

  // Only active FROs can be assigned (the server enforces the same), so the
  // agent select is built from that list. The station registry is consulted for
  // the mapping, but a mapping that points at a now-inactive worker must not be
  // auto-selected or the save would be rejected.
  const agentChoices = useMemo(() => {
    const seen = new Set()
    return agents
      .filter(a => a?.id != null && a.name)
      .filter(a => {
        const k = String(a.id)
        if (seen.has(k)) return false
        seen.add(k)
        return true
      })
      .sort((a, b) => String(a.name).localeCompare(String(b.name)))
  }, [agents])
  const activeAgentIds = useMemo(
    () => new Set(agentChoices.map(a => String(a.id))),
    [agentChoices]
  )

  const startEdit = () => {
    if (!data?.donor) return
    const f = {}
    for (const [key] of DONOR_FIELDS) f[key] = fieldVal(data.donor, key)
    setForm(f)
    setSaveErr('')
    setEditing(true)
  }

  const cancelEdit = () => { setEditing(false); setSaveErr('') }

  const saveEdit = async () => {
    if (!data?.donor || saving) return
    const changes = {}
    for (const [key] of DONOR_FIELDS) {
      if ((form[key] || '') !== fieldVal(data.donor, key)) changes[key] = form[key]
    }
    if (Object.keys(changes).length === 0) { setEditing(false); return }
    setSaving(true)
    setSaveErr('')
    try {
      await apiPatch('/accounts/donors/' + donorId, changes)
      setEditing(false)
      loadDetail(donorId)
      if (onChanged) onChanged()
    } catch (e) {
      setSaveErr(e.message)
    } finally {
      setSaving(false)
    }
  }

  const refreshDetail = () => {
    setEditingAssignmentId(null)
    setAssignmentForm({ ngo_id: '', worker_id: '', station: '' })
    setAssignmentErr('')
    loadDetail(donorId)
    if (onChanged) onChanged()
  }

  const startAssignmentEdit = (assignment) => {
    setAssignmentErr('')
    setEditingAssignmentId(assignment.id)
    setAssignmentForm({ ngo_id: assignment.ngo_id || '', worker_id: assignment.worker_id || '', station: assignment.station || '' })
  }

  // ── Station ⇄ agent auto-fill ─────────────────────────────────────────────
  // The station registry (fro_station_assignments) already says which FRO owns
  // each station. So the admin picks the NGO and the station and the agent fills
  // itself in; picking an agent instead walks the same mapping backwards and
  // fills the NGO/station the agent is registered on.

  const changeAssignmentNgo = (ngoId) => {
    setAssignmentForm(p => {
      // Changing NGO invalidates a station (and therefore an agent) picked under
      // the previous one, so only keep a station that exists in the new NGO.
      const keep = stationOpts.find(o => String(o.ngo_id) === String(ngoId) && o.station === p.station)
      return {
        ...p,
        ngo_id: ngoId,
        station: keep ? p.station : '',
        worker_id: keep ? p.worker_id : '',
      }
    })
  }

  const changeAssignmentStation = (station) => {
    setAssignmentForm(p => {
      const opt = stationOpts.find(o => String(o.ngo_id) === String(p.ngo_id) && o.station === station)
      const mapped = opt?.fro_worker_id != null ? String(opt.fro_worker_id) : ''
      return {
        ...p,
        station,
        // The agent registered on the station wins - but only if they are still
        // an active FRO the server will accept.
        worker_id: mapped && activeAgentIds.has(mapped) ? mapped : '',
      }
    })
  }

  const changeAssignmentAgent = (workerId) => {
    setAssignmentForm(p => {
      if (!workerId) return { ...p, worker_id: '' }
      const rows = stationOpts.filter(o => o.fro_worker_id != null && String(o.fro_worker_id) === String(workerId))
      if (rows.length === 0) return { ...p, worker_id: workerId }
      // Prefer the agent's station inside the NGO already chosen, then the
      // current station. On Replace the NGO is fixed server-side, so never
      // switch it here; without a registration in that NGO, only the agent is
      // filled and the admin picks the station.
      const sameNgo = rows.filter(o => String(o.ngo_id) === String(p.ngo_id))
      const pick =
        sameNgo.find(o => o.station === p.station) ||
        sameNgo[0] ||
        (editingAssignmentId ? null : rows[0])
      if (!pick) return { ...p, worker_id: workerId }
      return {
        ...p,
        worker_id: workerId,
        ngo_id: editingAssignmentId ? p.ngo_id : String(pick.ngo_id ?? p.ngo_id),
        station: pick.station,
      }
    })
  }

  const saveAssignment = async (event) => {
    event.preventDefault()
    if (assignmentBusy) return
    const { ngo_id, worker_id, station } = assignmentForm
    if (!ngo_id || !worker_id || !String(station).trim()) {
      setAssignmentErr('Select an NGO, active FRO agent, and station')
      return
    }
    setAssignmentBusy(true)
    setAssignmentErr('')
    try {
      if (editingAssignmentId) {
        await apiPatch(`/accounts/donors/${donorId}/assignments/${editingAssignmentId}/replace`, {
          fro_worker_id: worker_id,
          station: String(station).trim(),
        })
      } else {
        await apiPost(`/accounts/donors/${donorId}/assignments`, {
          fro_worker_id: worker_id,
          ngo_id,
          station: String(station).trim(),
        })
      }
      refreshDetail()
    } catch (e) {
      setAssignmentErr(e.message)
    } finally {
      setAssignmentBusy(false)
    }
  }

  const removeAssignment = async (assignment) => {
    if (!window.confirm(`Remove ${assignment.worker_name || 'this agent'} from this donor? The worker account will not be deleted.`)) return
    setAssignmentBusy(true)
    setAssignmentErr('')
    try {
      await apiDelete(`/accounts/donors/${donorId}/assignments/${assignment.id}`)
      refreshDetail()
    } catch (e) {
      setAssignmentErr(e.message)
    } finally {
      setAssignmentBusy(false)
    }
  }

  const deleteDonor = async () => {
    const name = data?.donor?.name || data?.donor?.mobile_number || 'this donor'
    if (!window.confirm(`Permanently delete ${name}? This removes the donor profile, FRO assignments, call logs, and schedules. Financial receipts will be kept but detached. This cannot be undone.`)) return
    setAssignmentBusy(true)
    setAssignmentErr('')
    try {
      await apiDelete(`/accounts/donors/${donorId}`)
      if (onChanged) onChanged()
      onClose()
    } catch (e) {
      setAssignmentErr(e.message)
      setAssignmentBusy(false)
    }
  }

  if (loading) return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" style={{ maxWidth: 520, width: '90%', padding: 32 }} onClick={e => e.stopPropagation()}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 24 }}>
          <SkeletonNum w={44} /><div style={{ flex: 1 }}><SkeletonNum w={160} /><div style={{ marginTop: 6 }}><SkeletonNum w={100} /></div></div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginBottom: 24 }}>
          {Array.from({ length: 4 }, (_, i) => <div key={i}><SkeletonNum w={60} /><div style={{ marginTop: 6 }}><SkeletonNum w={100} /></div></div>)}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {Array.from({ length: 4 }, (_, i) => <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 12 }}><SkeletonNum w={8} /><div style={{ flex: 1 }}><SkeletonNum w={i % 2 === 0 ? 180 : 140} /></div><SkeletonNum w={70} /></div>)}
        </div>
      </div>
    </div>
  )

  if (!data || !data.donor) return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" style={{ maxWidth: 520, width: '90%', padding: 40, textAlign: 'center', color: 'var(--ink-soft)', fontSize: 13 }} onClick={e => e.stopPropagation()}>
        Failed to load donor details
      </div>
    </div>
  )

  const d = data.donor
  const receipts = data.receipts || []
  const initial = (d.name || d.bank_donor_name || d.agent_donor_name || '?')[0].toUpperCase()

  // Station choices follow the NGO, so the admin never has to eyeball which
  // stations belong to it. Without an NGO (fresh Add before choosing one) all
  // stations are offered.
  const assignmentStationChoices = assignmentForm.ngo_id
    ? stationOpts.filter(o => String(o.ngo_id) === String(assignmentForm.ngo_id))
    : stationOpts
  const selectedStationOpt = stationOpts.find(
    o => String(o.ngo_id) === String(assignmentForm.ngo_id) && o.station === assignmentForm.station
  )
  const stationMappedAgentId = selectedStationOpt?.fro_worker_id != null ? String(selectedStationOpt.fro_worker_id) : ''
  const stationAgentIsActive = !!stationMappedAgentId && activeAgentIds.has(stationMappedAgentId)

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" style={{ maxWidth: 560, width: '92%', maxHeight: '85vh', display: 'flex', flexDirection: 'column' }} onClick={e => e.stopPropagation()}>
        <div className="modal-head" style={{ justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div className="stat-icon" style={{ width: 38, height: 38, borderRadius: '50%', background: 'var(--sage)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 14, fontWeight: 700 }}>{initial}</div>
            <div>
              <div style={{ fontSize: 15, fontWeight: 600, color: 'var(--ink)' }}>{d.name || d.bank_donor_name || d.agent_donor_name || 'Donor'}</div>
              <div style={{ fontSize: 12, color: 'var(--ink-soft)', marginTop: 1 }}>{d.mobile_number || ''} &middot; <strong>{data.receiptCount}</strong> receipt{data.receiptCount !== 1 ? 's' : ''}</div>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {!editing && <button className="btn btn-sm btn-primary" onClick={startEdit}>Edit</button>}
            <button onClick={onClose} className="btn btn-icon" title="Close"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>
          </div>
        </div>
        <div className="modal-body" style={{ overflowY: 'auto', padding: 20 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 10, marginBottom: 14, background: 'var(--bg)', borderRadius: 'var(--radius)', padding: '12px 14px' }}>
            <div><div style={{ fontSize: 10, color: 'var(--ink-soft)', textTransform: 'uppercase', letterSpacing: .4 }}>First Donation</div><div style={{ fontSize: 12, color: 'var(--ink)' }}>{d.first_donation_date ? new Date(d.first_donation_date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '-'}</div></div>
            <div><div style={{ fontSize: 10, color: 'var(--ink-soft)', textTransform: 'uppercase', letterSpacing: .4 }}>Last Donation</div><div style={{ fontSize: 12, color: 'var(--ink)' }}>{d.last_donation_date ? new Date(d.last_donation_date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '-'}</div></div>
            <div><div style={{ fontSize: 10, color: 'var(--ink-soft)', textTransform: 'uppercase', letterSpacing: .4 }}>Lifetime Total</div><div style={{ fontSize: 12, fontWeight: 700, color: 'var(--sage)' }}>{currency(d.total_amount)}</div></div>
            <div><div style={{ fontSize: 10, color: 'var(--ink-soft)', textTransform: 'uppercase', letterSpacing: .4 }}>Donations</div><div style={{ fontSize: 12, color: 'var(--ink)' }}>{data.receiptCount}</div></div>
          </div>

          {!editing ? (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px 16px' }}>
              {DONOR_FIELDS.map(([key, label]) => {
                const v = fieldVal(data.donor, key)
                return (
                  <div key={key} style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 10, color: 'var(--ink-soft)', textTransform: 'uppercase', letterSpacing: .4 }}>{label}</div>
                    <div style={{ fontSize: 13, color: v ? 'var(--ink)' : 'var(--ink-soft)', fontFamily: key === 'pan_number' || key.startsWith('mobile') ? 'monospace' : undefined, wordBreak: 'break-word' }}>
                      {v || '\u2014'}
                    </div>
                  </div>
                )
              })}
            </div>
          ) : (
            <form onSubmit={e => { e.preventDefault(); saveEdit() }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '9px 12px' }}>
                {DONOR_FIELDS.map(([key, label]) => (
                  <label key={key} style={{ display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0 }}>
                    <span style={{ fontSize: 10, color: 'var(--ink-soft)', textTransform: 'uppercase', letterSpacing: .4 }}>{label}</span>
                    <input
                      type="text"
                      value={form[key] ?? ''}
                      onChange={e => setForm(p => ({ ...p, [key]: e.target.value }))}
                      style={inputStyle}
                    />
                  </label>
                ))}
              </div>
              {saveErr && <div style={{ fontSize: 12, color: '#dc2626', marginBottom: 10 }}>Save failed: {saveErr}</div>}
              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginBottom: 6 }}>
                <button type="button" className="btn btn-sm" onClick={cancelEdit} disabled={saving}>Cancel</button>
                <button type="submit" className="btn btn-sm btn-primary" disabled={saving}>{saving ? 'Saving...' : 'Save Changes'}</button>
              </div>
            </form>
          )}

          {canManage && (
            <div style={{ marginTop: 18, paddingTop: 14, borderTop: '1px solid var(--line)' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 10 }}>
                <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--ink-soft)', textTransform: 'uppercase', letterSpacing: .5 }}>Agent assignments</div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => { setAssignmentErr(''); setDndOpen(true) }}
                    disabled={assignmentBusy || (data.assignments || []).length === 0}
                    title="Choose the NGO this donor should be marked DND in"
                    style={{ color: '#b91c1c', borderColor: '#fecaca', display: 'inline-flex', alignItems: 'center', gap: 5 }}
                  >
                    <ShieldOff size={13} /> Mark DND
                  </button>
                  <button className="btn btn-sm" onClick={() => { setEditingAssignmentId(null); setAssignmentForm({ ngo_id: ngoOptions[0]?.id || '', worker_id: '', station: '' }); setAssignmentErr('') }} disabled={assignmentBusy}>Add agent</button>
                </div>
              </div>
              {(data.assignments || []).length === 0 ? (
                <div style={{ fontSize: 12, color: 'var(--ink-soft)', padding: '8px 0' }}>No active agent assigned.</div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                  {data.assignments.map(a => {
                    const isDnd = String(a.status || '').toLowerCase() === 'dnd'
                    return (
                    <div key={a.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px', border: '1px solid var(--line)', borderRadius: 7, background: '#fff' }}>
                      <UserCog size={14} style={{ color: 'var(--sage)', flexShrink: 0 }} />
                      <div style={{ flex: 1, minWidth: 0, fontSize: 12 }}>
                        <strong>{isDnd ? (a.ngo_name || 'NGO') : (a.worker_name || 'Unassigned')}</strong>
                        <div style={{ color: 'var(--ink-soft)', marginTop: 2 }}>
                          {isDnd ? 'DND' : `${a.ngo_name || 'NGO'} · ${a.station || 'No station'}${a.status ? ` · ${a.status.replace(/_/g, ' ')}` : ''}`}
                        </div>
                      </div>
                      <button className="btn btn-sm" onClick={() => startAssignmentEdit(a)} disabled={assignmentBusy}>Replace</button>
                      <button className="btn btn-sm" onClick={() => removeAssignment(a)} disabled={assignmentBusy} title="Remove assignment" style={{ color: '#b91c1c' }}><Trash2 size={13} /></button>
                    </div>
                    )
                  })}
                </div>
              )}
              {(editingAssignmentId || assignmentForm.worker_id || assignmentForm.ngo_id) && (
                <form onSubmit={saveAssignment} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 10, padding: 10, background: 'var(--bg)', borderRadius: 7 }}>
                  <label style={{ display: 'flex', flexDirection: 'column', gap: 3, fontSize: 10, color: 'var(--ink-soft)', textTransform: 'uppercase' }}>
                    NGO
                    <select value={assignmentForm.ngo_id} onChange={e => changeAssignmentNgo(e.target.value)} disabled={!!editingAssignmentId} style={inputStyle}>
                      <option value="">Select NGO</option>
                      {ngoOptions.map(n => <option key={n.id} value={n.id}>{n.name}</option>)}
                    </select>
                  </label>
                  <label style={{ display: 'flex', flexDirection: 'column', gap: 3, fontSize: 10, color: 'var(--ink-soft)', textTransform: 'uppercase' }}>
                    Station
                    <select value={assignmentForm.station} onChange={e => changeAssignmentStation(e.target.value)} style={inputStyle}>
                      <option value="">Select station</option>
                      {assignmentStationChoices.map(o => <option key={`${o.ngo_id}|${o.station}`} value={o.station}>{o.station}</option>)}
                    </select>
                  </label>
                  <label style={{ display: 'flex', flexDirection: 'column', gap: 3, fontSize: 10, color: 'var(--ink-soft)', textTransform: 'uppercase' }}>
                    Active FRO agent {stationAgentIsActive ? '(auto from station)' : ''}
                    <select value={assignmentForm.worker_id} onChange={e => changeAssignmentAgent(e.target.value)} style={inputStyle}>
                      <option value="">Select agent</option>
                      {agentChoices.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                    </select>
                  </label>
                  {assignmentForm.station && !stationMappedAgentId && (
                    <div style={{ gridColumn: '1 / -1', fontSize: 11, color: '#b45309', marginTop: -2 }}>
                      No agent is mapped to {assignmentForm.station} yet — choose the agent manually, or pick a different station.
                    </div>
                  )}
                  {assignmentForm.station && stationMappedAgentId && !stationAgentIsActive && (
                    <div style={{ gridColumn: '1 / -1', fontSize: 11, color: '#b45309', marginTop: -2 }}>
                      {selectedStationOpt?.worker_name || 'The agent'} is registered on {assignmentForm.station} but is not an active FRO — choose an active agent.
                    </div>
                  )}
                  {assignmentForm.worker_id && !assignmentForm.station && (
                    <div style={{ gridColumn: '1 / -1', fontSize: 11, color: '#b45309', marginTop: -2 }}>
                      This agent has no station registered — pick the NGO and station, or assign the agent to a station first.
                    </div>
                  )}
                  <div style={{ display: 'flex', alignItems: 'flex-end', gap: 7, gridColumn: '1 / -1' }}>
                    <button type="submit" className="btn btn-sm btn-primary" disabled={assignmentBusy}>{assignmentBusy ? 'Saving...' : editingAssignmentId ? 'Save replacement' : 'Assign agent'}</button>
                    <button type="button" className="btn btn-sm" onClick={() => { setEditingAssignmentId(null); setAssignmentForm({ ngo_id: '', worker_id: '', station: '' }); setAssignmentErr('') }} disabled={assignmentBusy}>Cancel</button>
                  </div>
                </form>
              )}
              {assignmentErr && <div style={{ fontSize: 12, color: '#b91c1c', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 6, padding: '7px 9px', marginTop: 8 }}><AlertCircle size={13} style={{ verticalAlign: 'middle', marginRight: 5 }} />{assignmentErr}</div>}
            </div>
          )}

          <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--ink-soft)', textTransform: 'uppercase', letterSpacing: .5, margin: '14px 0 10px' }}>Receipts</div>
          {receipts.length === 0 ? (
            <p style={{ fontSize: 12, color: 'var(--ink-soft)', textAlign: 'center', padding: 24, margin: 0 }}>No receipts found</p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              {receipts.map((r, i) => (
                <div key={r.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 0', borderBottom: i < receipts.length - 1 ? '1px solid var(--line)' : 'none' }}>
                  <div style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--ink-soft)', flexShrink: 0, opacity: .4 }} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ fontSize: 12, fontWeight: 600, fontFamily: 'monospace', color: 'var(--ink)' }}>{r.receipt_no}</span>
                      <span style={{ fontSize: 11, color: 'var(--ink-soft)' }}>{r.receipt_date ? new Date(r.receipt_date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : ''}</span>
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--ink-soft)', marginTop: 1 }}>{r.mode || ''}{r.project_id ? ` \u00B7 ${r.project_id}` : ''}</div>
                  </div>
                  <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--sage)', whiteSpace: 'nowrap' }}>{currency(r.amount)}</div>
                </div>
              ))}
            </div>
          )}
        </div>
        <div style={{ padding: '14px 20px', borderTop: '1px solid var(--line)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {canManage && <button className="btn btn-sm" onClick={deleteDonor} disabled={assignmentBusy} style={{ color: '#b91c1c', borderColor: '#fecaca' }}><Trash2 size={13} /> Delete donor</button>}
            <span style={{ fontSize: 12, color: 'var(--ink-soft)' }}>Total donations</span>
          </div>
          <span style={{ fontSize: 15, fontWeight: 700, color: 'var(--sage)' }}>{currency(data.totalAmount)} <span style={{ fontSize: 11, fontWeight: 400, color: 'var(--ink-soft)' }}>({data.receiptCount})</span></span>
        </div>
      </div>

      {dndOpen && (
        <MarkDndModal
          donor={d}
          assignments={data.assignments || []}
          onClose={() => setDndOpen(false)}
          onSaved={() => {
            setDndOpen(false)
            loadDetail(donorId)
            if (onChanged) onChanged()
          }}
        />
      )}
    </div>
  )
}

const parseAssignments = (d, ngoFilter = '', agent = '', showBlankStation = false) => {
  if (!d) return []
  let list
  if (Array.isArray(d.assignment_list)) {
    list = d.assignment_list
  } else if (d.assigned_to) {
    list = String(d.assigned_to).split(/\s*,\s*/).map(s => {
      const m = s.match(/^(.+?)\s*\(([^)]*)\)(?:\s*—\s*(.*))?$/)
      if (m) return { name: m[1].trim(), station: m[2].trim(), ngo: (m[3] || '').trim() }
      const clean = s.replace(/\s*—\s*.*$/, '').trim()
      return { name: clean, station: '', ngo: '' }
    }).filter(a => a.name)
  } else return []

  // Assigned To/Station columns only show real agent entries. Drops agent-less
  // rows entirely. Station-less rows are KEPT: the assignment still exists and
  // the agent is real, and hiding it made the whole donor vanish from Master
  // Data (the row renders empty -> `if (assignments.length === 0) return null`),
  // so a number with no station could not be found or repaired from here. The
  // pill is painted with `.missing` so the gap is obvious.
  // A DND row is meaningful even when it has no agent; everything else still
  // needs an agent name to be a real assignment.
  list = list.filter(a => (a.name && String(a.name).trim() !== '')
    || String(a.status || '').toLowerCase() === 'dnd')
  if (!showBlankStation) {
    list = list.filter(a => String(a.status || '').toLowerCase() === 'dnd'
      || (a.station && String(a.station).trim() !== ''))
  }

  if (agent) list = list.filter(a => a.name && String(a.name).trim().toLowerCase() === String(agent).trim().toLowerCase())
  if (ngoFilter && list.some(a => a.ngo)) list = list.filter(a => a.ngo && a.ngo.toLowerCase().includes(ngoFilter.toLowerCase()))

  // Keep each distinct (agent, station) entry as its own row so a donor
  // assigned to the same agent at different stations renders as separate rows.
  return list
}

const hasBlankStationEntry = (d) =>
  Array.isArray(d.assignment_list) &&
  d.assignment_list.some(a => a.id && a.name && !(a.station && String(a.station).trim() !== ''))

// Assignments to render for one Master Data row. The donor must stay visible if
// it has ANY live assignment, even one with neither an agent nor a station yet:
// parseAssignments drops agent-less entries by design, and when those were the
// only entries the row rendered empty and the donor disappeared from search.
// Donors with no assignment list at all are still left to the page's own
// unassigned/New Data surfaces.
const dedupeDnd = (list) => {
  const seen = new Set()
  return list.filter(a => {
    if (String(a.status || '').toLowerCase() !== 'dnd') return true
    const key = String(a.ngo || a.ngo_id || a.name || 'dnd').toLowerCase()
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

const displayAssignments = (d, ngoFilter, agentFilter) => {
  if (d.isNewData) return [{ name: 'Unassigned (New Data)', station: '' }]
  const parsed = parseAssignments(d, ngoFilter, agentFilter, true)
  if (parsed.length > 0) return dedupeDnd(parsed)
  const fallback = (Array.isArray(d.assignment_list) ? d.assignment_list : [])
    .map(a => ({
      id: a.id,
      name: a.name || 'Unassigned agent',
      station: a.station || '',
      ngo: a.ngo || '',
      status: a.status || '',
    }))
  // A donor with no live assignment must still render (and stay searchable):
  // show it as unassigned instead of dropping the whole row.
  return fallback.length > 0 ? dedupeDnd(fallback) : [{ name: 'Unassigned', station: '' }]
}

// Mini modal to manage an orphaned donor's agent-assignments: set the missing
// station, swap in a different agent, or delete the assignment outright.
// Station choices come from the real registry so saved strings always match
// queue matching exactly; agents are active FROs from /receipts/fro-workers.
function SetStationModal({ donor, ngoOptions, onClose, onSaved }) {
  const [entries, setEntries] = useState(() =>
    (Array.isArray(donor.assignment_list) ? donor.assignment_list : [])
      .filter(a => a.id && a.name && !(a.station && String(a.station).trim() !== ''))
  )
  const [agents, setAgents] = useState([])
  const [stationOpts, setStationOpts] = useState([])
  const [picks, setPicks] = useState({})
  const [busyId, setBusyId] = useState(null)
  const [confirmId, setConfirmId] = useState(null)
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState('')

  useEffect(() => {
    apiGet('/accounts/stations-options')
      .then(r => setStationOpts(r.options || []))
      .catch(e => setErr(e.message))
    apiGet('/accounts/receipts/fro-workers')
      .then(r => setAgents(Array.isArray(r) ? r : []))
      .catch(() => {})
  }, [])

  const ngoNameOf = (id) => (ngoOptions.find(n => n.id === id) || {}).name || ''
  // Station choices scoped to the assignment's own NGO first; fall back to the
  // full registry when that NGO has no registered stations yet.
  const optionsFor = (entry) => {
    const own = stationOpts.filter(o => o.ngo_id === entry.ngo_id)
    return own.length > 0 ? own : stationOpts
  }

  const pickOf = (e) => picks[e.id] || { worker_id: '', station: '' }
  const setPick = (id, patch) => setPicks(p => ({ ...p, [id]: { ...(p[id] || { worker_id: '', station: '' }), ...patch } }))
  const changedEntries = () => entries.filter(e => {
    const p = pickOf(e)
    return (p.worker_id && p.worker_id !== e.worker_id) || p.station
  })

  const save = async () => {
    const targets = changedEntries()
    if (targets.length === 0) { setErr('Change an agent or pick a station first'); return }
    for (const t of targets) if (!pickOf(t).station) { setErr('Pick a station for every row you are saving'); return }
    setSaving(true); setErr('')
    try {
      for (const t of targets) {
        const p = pickOf(t)
        await apiPatch(`/accounts/donors/${donor.id}/assignments/${t.id}/replace`, {
          fro_worker_id: p.worker_id || t.worker_id,
          station: p.station,
        })
      }
      onSaved()
    } catch (e) {
      setErr(e.message)
    } finally {
      setSaving(false)
    }
  }

  const removeAssignment = async (entry) => {
    setBusyId(entry.id); setErr('')
    try {
      await apiDelete(`/accounts/donors/${donor.id}/assignments/${entry.id}`)
      const left = entries.filter(e => e.id !== entry.id)
      setEntries(left)
      setConfirmId(null)
      if (left.length === 0) onSaved()
    } catch (e) {
      setErr(e.message)
    } finally {
      setBusyId(null)
    }
  }

  const changedCount = changedEntries().length
  const agentNameOf = (id) => (agents.find(a => String(a.id) === String(id)) || {}).name || ''

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" style={{ maxWidth: 540, width: '94%', borderRadius: 'var(--radius)', overflow: 'hidden' }} onClick={e => e.stopPropagation()}>
        <div style={{ padding: '18px 22px 14px', borderBottom: '1px solid var(--line)', background: 'linear-gradient(180deg,#fafbf8, #fff)' }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <div style={{ width: 38, height: 38, borderRadius: 10, background: 'var(--sage-soft, #eff6ff)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#1e40af', flexShrink: 0 }}>
                <UserCog size={19} />
              </div>
              <div>
                <h3 style={{ fontSize: 15, fontWeight: 600, margin: 0, color: 'var(--ink)' }}>Manage Assignments</h3>
                <div style={{ fontSize: 12, color: 'var(--ink-soft)', marginTop: 2, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span style={{ fontWeight: 500, color: 'var(--ink)' }}>{donor.name || 'Donor'}</span>
                  {donor.mobile_number && <span>· {donor.mobile_number}</span>}
                  {donor.city && <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}><MapPin size={11} />{donor.city}</span>}
                </div>
              </div>
            </div>
            <button onClick={onClose} title="Close" style={{ background: 'transparent', border: 'none', color: 'var(--ink-soft)', padding: 6, borderRadius: 8, display: 'flex' }}>
              <X size={16} />
            </button>
          </div>
        </div>

        <div style={{ padding: '16px 22px', maxHeight: '62vh', overflowY: 'auto' }}>
          <p style={{ fontSize: 12, color: 'var(--ink-soft)', margin: '0 0 14px' }}>
            These assignments are missing a station. Set one, swap the agent, or remove the assignment entirely.
          </p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {entries.map(e => {
              const tone = ngoTone(e.ngo_id)
              const p = pickOf(e)
              const modified = (p.worker_id && p.worker_id !== e.worker_id) || p.station
              return (
                <div
                  key={e.id}
                  style={{
                    border: `1px solid ${modified ? 'var(--sage)' : 'var(--line)'}`,
                    borderRadius: 'var(--radius-sm)',
                    padding: '12px 14px',
                    position: 'relative',
                    background: modified ? '#f7f9f5' : '#fff',
                    boxShadow: modified ? '0 0 0 1px var(--sage)' : 'none',
                    transition: 'border-color .15s, box-shadow .15s',
                  }}
                >
                  {modified && (
                    <span title="Unsaved change" style={{ position: 'absolute', top: -5, right: -5, width: 11, height: 11, borderRadius: '50%', background: 'var(--warning, #e67e22)', border: '2px solid #fff' }} />
                  )}
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, background: tone.bg, color: tone.fg, borderRadius: 20, padding: '3px 10px', fontSize: 11, fontWeight: 600 }}>
                      <span style={{ width: 6, height: 6, borderRadius: '50%', background: tone.dot }} />
                      {ngoNameOf(e.ngo_id) || 'NGO'}
                    </span>
                    {confirmId === e.id ? (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span style={{ fontSize: 11, color: 'var(--danger)' }}>Remove agent & history?</span>
                        <button onClick={() => removeAssignment(e)} disabled={busyId === e.id} style={{ background: 'var(--danger, #d9534f)', color: '#fff', border: 'none', borderRadius: 6, padding: '4px 10px', fontSize: 11, fontWeight: 600 }}>
                          {busyId === e.id ? 'Removing…' : 'Yes, remove'}
                        </button>
                        <button onClick={() => setConfirmId(null)} style={{ background: '#fff', color: 'var(--ink-soft)', border: '1px solid var(--line)', borderRadius: 6, padding: '4px 10px', fontSize: 11 }}>No</button>
                      </div>
                    ) : (
                      <button
                        onClick={() => setConfirmId(e.id)}
                        disabled={busyId === e.id}
                        title="Delete assignment — frees the donor completely"
                        style={{ display: 'inline-flex', alignItems: 'center', gap: 5, background: '#fef2f2', color: '#dc2626', border: '1px solid #fecaca', borderRadius: 6, padding: '4px 9px', fontSize: 11, opacity: busyId === e.id ? .5 : 1 }}
                      >
                        <Trash2 size={12} /> Remove
                      </button>
                    )}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                    <div style={{ width: 26, height: 26, borderRadius: '50%', background: tone.bg, color: tone.fg, fontSize: 10, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                      {initialsOf(p.worker_id ? agentNameOf(p.worker_id) : e.name)}
                    </div>
                    <div style={{ fontSize: 12 }}>
                      <span style={{ fontWeight: 600, color: 'var(--ink)' }}>{p.worker_id ? (agentNameOf(p.worker_id) || e.name) : e.name}</span>
                      {!p.station && <span style={{ color: 'var(--warning, #e67e22)' }}> · no station yet</span>}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 10 }}>
                    <label style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <span style={{ fontSize: 10, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '.06em', color: 'var(--ink-soft)' }}>Agent</span>
                      <select
                        value={p.worker_id}
                        onChange={ev => setPick(e.id, { worker_id: ev.target.value })}
                        style={{ padding: '7px 9px', borderRadius: 8, border: '1px solid var(--line)', fontSize: 13, background: '#fff', color: 'var(--ink)' }}
                      >
                        {(e.worker_id && !agents.some(a => String(a.id) === String(e.worker_id))
                          ? [{ id: e.worker_id, name: `${e.name}` }]
                          : []
                        ).concat(agents).map(a => (
                          <option key={a.id} value={a.id}>{a.name}{String(a.id) === String(e.worker_id) ? ' — current' : ''}</option>
                        ))}
                      </select>
                    </label>
                    <label style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <span style={{ fontSize: 10, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '.06em', color: p.station && !modified ? 'var(--success)' : 'var(--ink-soft)' }}>Station</span>
                      <select
                        value={p.station}
                        onChange={ev => setPick(e.id, { station: ev.target.value })}
                        style={{ padding: '7px 9px', borderRadius: 8, border: `1px solid ${p.station ? 'var(--success)' : 'var(--line)'}`, fontSize: 13, background: '#fff', color: 'var(--ink)' }}
                      >
                        <option value="">— pick station —</option>
                        {optionsFor(e).map(o => <option key={o.ngo_id + '|' + o.station} value={o.station}>{o.station}</option>)}
                      </select>
                    </label>
                  </div>
                  {modified && (
                    <div style={{ marginTop: 8, fontSize: 11, color: '#1e40af', background: 'var(--sage-soft, #eff6ff)', borderRadius: 6, padding: '5px 9px' }}>
                      On save → <strong>{agentNameOf(p.worker_id) || e.name}</strong> picks up this donor at <strong>{p.station}</strong>. Old assignment kept in history.
                    </div>
                  )}
                </div>
              )
            })}
            {entries.length === 0 && (
              <div style={{ textAlign: 'center', padding: '28px 0', color: 'var(--success)' }}>
                <CheckCircle2 size={28} style={{ marginBottom: 8 }} />
                <div style={{ fontSize: 13, fontWeight: 500 }}>All assignments resolved</div>
                <div style={{ fontSize: 12, color: 'var(--ink-soft)' }}>Reloading…</div>
              </div>
            )}
          </div>
          {err && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: '#b91c1c', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 8, padding: '9px 12px', marginTop: 14 }}>
              <AlertCircle size={14} /> {err}
            </div>
          )}
        </div>

        <div style={{ padding: '13px 22px', borderTop: '1px solid var(--line)', background: '#fafbf8', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span style={{ fontSize: 12, color: changedCount > 0 ? 'var(--warning, #e67e22)' : 'var(--ink-soft)', fontWeight: changedCount > 0 ? 600 : 400 }}>
            {changedCount > 0 ? `${changedCount} unsaved change${changedCount > 1 ? 's' : ''}` : 'No changes yet'}
          </span>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn btn-sm" onClick={onClose} disabled={saving}>Cancel</button>
            <button className="btn btn-sm btn-primary" onClick={save} disabled={saving || changedCount === 0}>
              {saving ? 'Saving…' : `Save${changedCount > 0 ? ` (${changedCount})` : ''}`}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

function RemoveAssignmentModal({ donor, ngoOptions, onClose, onChanged }) {
  const [entries, setEntries] = useState(() => (Array.isArray(donor?.assignment_list) ? donor.assignment_list : []).filter(a => a && a.id))
  const [confirmId, setConfirmId] = useState(null)
  const [busyId, setBusyId] = useState(null)
  const [err, setErr] = useState('')
  const ngoName = (id) => (ngoOptions.find(n => String(n.id) === String(id)) || {}).name || ''

  const remove = async (entry) => {
    setBusyId(entry.id); setErr('')
    try {
      await apiDelete(`/accounts/donors/${donor.id}/assignments/${entry.id}`)
      const left = entries.filter(e => e.id !== entry.id)
      setEntries(left)
      setConfirmId(null)
      if (onChanged) onChanged()
    } catch (e) {
      setErr(e.message)
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" style={{ maxWidth: 470, width: '92%', borderRadius: 'var(--radius)', overflow: 'hidden' }} onClick={e => e.stopPropagation()}>
        <div style={{ padding: '16px 20px 12px', borderBottom: '1px solid var(--line)' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
            <div>
              <h3 style={{ fontSize: 15, fontWeight: 600, margin: 0, color: 'var(--ink)' }}>Remove assignment</h3>
              <div style={{ fontSize: 12, color: 'var(--ink-soft)', marginTop: 2 }}>{donor?.name} {donor?.mobile_number ? `\u00B7 ${donor.mobile_number}` : ''}</div>
            </div>
            <button onClick={onClose} title="Close" style={{ background: 'transparent', border: 'none', color: 'var(--ink-soft)', padding: 6, borderRadius: 8, display: 'flex', cursor: 'pointer' }}><X size={16} /></button>
          </div>
        </div>
        <div style={{ padding: '14px 20px' }}>
          <p style={{ fontSize: 12.5, color: 'var(--ink-soft)', margin: '0 0 4px' }}>Choose an assignment to remove. Donation history stays intact.</p>
          {entries.length === 0 ? (
            <p style={{ fontSize: 13, color: 'var(--ink-soft)', textAlign: 'center', padding: '18px 0' }}>No assignments to remove.</p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              {entries.map((a, i) => (
                <div key={a.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 0', borderBottom: i < entries.length - 1 ? '1px solid var(--line)' : 'none' }}>
                  <div style={{ width: 26, height: 26, borderRadius: 13, background: 'var(--sage-soft, #eff6ff)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#1e40af', flexShrink: 0, fontSize: 10, fontWeight: 700 }}>{String(a.name || '?').slice(0, 2).toUpperCase()}</div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13, fontWeight: 500, color: 'var(--ink)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{a.name || '—'}</div>
                    <div style={{ fontSize: 11, color: 'var(--ink-soft)' }}>{a.station && String(a.station).trim() ? a.station : 'no station'}{a.ngo ? ` \u00B7 ${ngoName(a.ngo) || a.ngo}` : ''}</div>
                  </div>
                  {confirmId === a.id ? (
                    <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                      <button className="btn btn-sm" disabled={busyId === a.id} onClick={() => remove(a)} style={{ color: '#fff', background: '#b91c1c', borderColor: '#b91c1c' }}>{busyId === a.id ? 'Removing...' : 'Confirm'}</button>
                      <button className="btn btn-sm" onClick={() => setConfirmId(null)} disabled={busyId === a.id}>Cancel</button>
                    </div>
                  ) : (
                    <button className="btn btn-sm" disabled={busyId === a.id} onClick={() => setConfirmId(a.id)} style={{ color: '#b91c1c', borderColor: '#fecaca', flexShrink: 0 }}><Trash2 size={12} /> Remove</button>
                  )}
                </div>
              ))}
            </div>
          )}
          {err && <div style={{ fontSize: 12, color: '#b91c1c', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 6, padding: '7px 9px', marginTop: 10 }}><AlertCircle size={13} style={{ verticalAlign: 'middle', marginRight: 5 }} />{err}</div>}
        </div>
        <div style={{ padding: '12px 20px', borderTop: '1px solid var(--line)', display: 'flex', justifyContent: 'flex-end' }}>
          <button className="btn btn-sm" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  )
}

export default function Donors() {
  const { user } = useUcs()
  const isMobile = useIsMobile()
  const [donors, setDonors] = useState([])
  const [newDataRows, setNewDataRows] = useState([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [searchInput, setSearchInput] = useState('')
  const loadSeqRef = useRef(0)
  const [page, setPage] = useState(1)
  const [selectedId, setSelectedId] = useState(null)
  const [exporting, setExporting] = useState(false)
  const [ngoFilter, setNgoFilter] = useState('')
  const [ngoOptions, setNgoOptions] = useState([])
  const [stationDonor, setStationDonor] = useState(null)
  const [agentFilter, setAgentFilter] = useState('')
  const [agentOptions, setAgentOptions] = useState([])
  const [stationFilter, setStationFilter] = useState('')
  const activeFilterCount = [ngoFilter, agentFilter, stationFilter].filter(Boolean).length
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [actionsOpen, setActionsOpen] = useState(false)
  const [stationOptions, setStationOptions] = useState([])
  const [expanded, setExpanded] = useState({})
  const [rowMenu, setRowMenu] = useState(new Set())
  const [removeDonorId, setRemoveDonorId] = useState(null)
  const canManage = ['accounts', 'admin', 'super_admin'].includes(user?.role) || ['accounts', 'admin'].includes(user?.department)
  // Each server fetch is one screenful: 12 rows, then Load More appends the
  // next batch — never re-renders the whole donor table at once.
  const limit = 12

  useEffect(() => {
    apiGet('/accounts/ngos').then(res => setNgoOptions(Array.isArray(res) ? res : [])).catch(() => {})
    apiGet('/accounts/receipts/fro-workers')
      .then(res => {
        const seen = new Set()
        const dedup = (Array.isArray(res) ? res : []).filter(a => {
          const k = String(a.name || '').trim().toLowerCase()
          if (!k || seen.has(k)) return false
          seen.add(k)
          return true
        }).sort((a, b) => String(a.name).localeCompare(String(b.name)))
        setAgentOptions(dedup)
      })
      .catch(() => {})
    apiGet('/accounts/stations-options')
      .then(r => {
        const seen = new Set()
        const list = (Array.isArray(r?.options) ? r.options : Array.isArray(r) ? r : [])
          .map(o => String(o?.station || '').trim())
          .filter(s => s && !seen.has(s) && seen.add(s))
          .sort((a, b) => a.localeCompare(b))
        setStationOptions(list)
      })
      .catch(() => {})
  }, [])

  const load = useCallback(async (q, pg, ngo, ag, st) => {
    // Page 1 replaces the list; later pages append (Load More).
    if (pg === 1) setLoading(true)
    const seq = ++loadSeqRef.current
    try {
      const params = new URLSearchParams()
      if (q) params.set('search', q)
      if (ngo) params.set('ngo', ngo)
      if (ag) params.set('agent', ag)
      if (st) params.set('station', st)
      params.set('limit', String(limit))
      params.set('page', String(pg))
      const res = await apiGet('/accounts/donors?' + params.toString())
      // Ignore a slow response from an earlier keystroke — otherwise a partial
      // number's result can overwrite the full number and look "not found".
      if (seq !== loadSeqRef.current) return
      setDonors(prev => (pg === 1 ? (res.data || []) : [...prev, ...(res.data || [])]))
      setTotal(res.total || 0)
    } catch (err) { console.error('Error:', err.message) }
    finally { if (seq === loadSeqRef.current) setLoading(false) }
  }, [])

  const loadNewData = useCallback(async (ngoName) => {
    try {
      const params = new URLSearchParams()
      params.set('page', '1')
      params.set('per_page', '5000')
      const ngo = (ngoOptions || []).find(n => n.name === ngoName)
      if (ngo?.id) params.set('ngo_id', ngo.id)
      const res = await apiGet('/ngo-admin/new-data?' + params.toString())
      const rows = Array.isArray(res?.unassigned) ? res.unassigned : []
      const mapped = rows.map(r => ({
        id: `nd:${r.mobile_number || ''}:${r.ngo || ''}`,
        name: r.name || '',
        mobile_number: r.mobile_number || '',
        ngo: r.ngo || '',
        data_category: r.data_category || r.category || '',
        category: r.category || '',
        amount: r.amount || 0,
        created_at: r.created_at || null,
        assignment_list: [],
        isNewData: true,
      }))
      setNewDataRows(mapped)
    } catch (e) {
      console.error('Error loading unassigned new data:', e.message)
      setNewDataRows([])
    }
  }, [ngoOptions])

  useEffect(() => { load(search, page, ngoFilter, agentFilter, stationFilter) }, [load, search, page, ngoFilter, agentFilter, stationFilter])
  // Live: keep the Master Data list fresh when donors/receipts change elsewhere.
  useRealtime('donor_profiles', { event: '*', onInsert: () => load(search, 1, ngoFilter, agentFilter, stationFilter), onUpdate: () => load(search, 1, ngoFilter, agentFilter, stationFilter) })
  useRealtime('receipts', { event: '*', onInsert: () => load(search, 1, ngoFilter, agentFilter, stationFilter), onUpdate: () => load(search, 1, ngoFilter, agentFilter, stationFilter) })

  useEffect(() => { loadNewData(ngoFilter) }, [loadNewData, ngoFilter])

  const handleSearch = (e) => {
    // Type-ahead is debounced; `search` (which triggers the request) only moves
    // after the admin stops typing.
    setSearchInput(e.target.value)
  }

  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(searchInput.trim())
      setPage(1)
    }, 350)
    return () => clearTimeout(t)
  }, [searchInput])

  const handleNgoChange = (name) => {
    setNgoFilter(name)
    setPage(1)
  }

  const handleExport = async () => {
    setExporting(true)
    try {
      const params = new URLSearchParams()
      if (search) params.set('search', search)
      const res = await apiGet('/accounts/donors/export?' + params.toString())
      const rows = res.data || []
      if (rows.length === 0) {
        alert('No donors to export.')
        return
      }
      const ws = XLSX.utils.json_to_sheet(rows)
      const wb = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(wb, ws, 'Donors')
      XLSX.writeFile(wb, `donors_${new Date().toISOString().slice(0, 10)}.xlsx`)
    } catch (err) {
      console.error('Export error:', err.message)
      alert('Export failed: ' + err.message)
    } finally {
      setExporting(false)
    }
  }

  const closeMenus = () => { setRowMenu(new Set()) }

  const includeNewData = !agentFilter && !stationFilter
  const searchLower = search.trim().toLowerCase()
  const visibleNewData = includeNewData
    ? newDataRows.filter(d => !searchLower || String(d.name || '').toLowerCase().includes(searchLower) || String(d.mobile_number || '').toLowerCase().includes(searchLower))
    : []
  const displayDonors = (page === 1) ? [...visibleNewData, ...donors] : donors

  const toggleRowMenu = (e, id) => {
    e.stopPropagation()
    setRowMenu(s => {
      const next = new Set(s)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const buildRowMenu = (d) => (
    <>
      <button onClick={() => { setRowMenu(new Set()); setSelectedId(d.id) }}><Eye size={13} /> View donor</button>
      <button onClick={() => { setRowMenu(new Set()); setSelectedId(d.id) }}><PencilLine size={13} /> Edit assignments</button>
      <button onClick={() => { setRowMenu(new Set()); setSelectedId(d.id) }}><History size={13} /> View history</button>
      {hasBlankStationEntry(d) && (
        <button onClick={() => { setRowMenu(new Set()); setStationDonor(d) }}><UserCog size={13} /> Fix station</button>
      )}
      {canManage && (
        <>
          <div className="menu-sep" />
          <button className="danger" onClick={() => { setRowMenu(new Set()); setRemoveDonorId(d.id) }}><UserMinus size={13} /> Remove assignment</button>
        </>
      )}
    </>
  )

  return (
    <div className="donors-page">
      <DonorTabs>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          {newDataRows.length > 0 && (
            <span style={{ fontSize: 12, color: 'var(--ink-soft)', whiteSpace: 'nowrap' }}>
              Unassigned new data: {newDataRows.length}
            </span>
          )}
          <div style={{ position: 'relative' }}>
            <Search size={14} style={{ position: 'absolute', left: 9, top: '50%', transform: 'translateY(-50%)', color: 'var(--ink-soft)', pointerEvents: 'none' }} />
            <input
              className="search-input"
              placeholder="Search by name, mobile, or ID..."
              value={searchInput}
              onChange={handleSearch}
              style={{ paddingLeft: 30 }}
            />
          </div>
          <select
            value={ngoFilter}
            onChange={e => handleNgoChange(e.target.value)}
            title="Filter donors by NGO"
            style={{ height: 38, minWidth: 130, padding: '0 10px', borderRadius: 9, border: '1px solid #DCE6F1', background: '#fff', fontSize: 12.5, fontFamily: 'inherit', color: '#475569' }}
          >
            <option value="">All NGOs</option>
            {ngoOptions.map(n => <option key={n.id} value={n.name}>{n.name}</option>)}
          </select>
          <select
            value={agentFilter}
            onChange={e => { setAgentFilter(e.target.value); setPage(1) }}
            title="Filter donors by agent"
            style={{ height: 38, minWidth: 130, padding: '0 10px', borderRadius: 9, border: '1px solid #DCE6F1', background: '#fff', fontSize: 12.5, fontFamily: 'inherit', color: '#475569' }}
          >
            <option value="">All agents</option>
            {agentOptions.map(a => <option key={a.id} value={a.name}>{a.name}</option>)}
          </select>
          <select
            value={stationFilter}
            onChange={e => { setStationFilter(e.target.value); setPage(1) }}
            title="Filter donors by station"
            style={{ height: 38, minWidth: 130, padding: '0 10px', borderRadius: 9, border: '1px solid #DCE6F1', background: '#fff', fontSize: 12.5, fontFamily: 'inherit', color: '#475569' }}
          >
            <option value="">All stations</option>
            {stationOptions.map(s => <option key={s} value={s}>{s}</option>)}
          </select>
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginLeft: 'auto' }}>
            <div style={{ position: 'relative' }}>
              <button
                type="button"
                onClick={() => setActionsOpen(v => !v)}
                title="More actions"
                aria-label="More actions"
                aria-haspopup="menu"
                aria-expanded={actionsOpen}
                style={{ width: 38, height: 38, borderRadius: 9, border: '1px solid #DCE6F1', background: '#fff', color: '#475569', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
              >
                <MoreHorizontal size={17} />
              </button>
              {actionsOpen && (
                <>
                  <div style={{ position: 'fixed', inset: 0, zIndex: 40 }} onClick={() => setActionsOpen(false)} />
                  <div role="menu" style={{ position: 'absolute', right: 0, top: 'calc(100% + 6px)', zIndex: 50, width: 210, background: '#fff', border: '1px solid var(--line)', borderRadius: 12, boxShadow: '0 16px 40px rgba(15,23,42,.16)', padding: 5 }}>
                    <button
                      role="menuitem"
                      onClick={() => { setActionsOpen(false); handleExport() }}
                      disabled={exporting}
                      style={{ display: 'flex', alignItems: 'center', gap: 9, width: '100%', padding: '9px 10px', border: 'none', borderRadius: 8, background: 'transparent', fontFamily: 'inherit', fontSize: 12.5, fontWeight: 600, textAlign: 'left', cursor: exporting ? 'wait' : 'pointer', color: '#15803d' }}
                    >
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                      {exporting ? 'Exporting…' : 'Export Excel'}
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
      </DonorTabs>
      <div className="card donors-panel">
        {isMobile ? (
          <div className="donor-cards-list">
            {loading ? (
              Array.from({ length: 5 }, (_, i) => <SkeletonCard key={i} />)
            ) : displayDonors.length === 0 ? (
              <div className="card" style={{ textAlign: 'center', padding: 20, color: 'var(--ink-soft)' }}>No donors found</div>
            ) : displayDonors.map(d => {
              const assignments = displayAssignments(d, ngoFilter, agentFilter)
              if (assignments.length === 0) return null
              const isOpen = !!expanded[d.id]
              const { name, secondary, initial } = donorMeta(d)
              return (
                <div key={d.id} className="donor-card" onClick={() => { if (!d.isNewData) setSelectedId(d.id) }}>
                  <div className="donor-card-head">
                    <div className="donor-avatar">{initial}</div>
                    <div className="donor-info">
                      <div className="donor-name" title={name}>{name}</div>
                      {secondary && <div className="donor-sub" title={secondary}>{secondary}</div>}
                    </div>
                    {!d.isNewData && (
                      <span className="action-wrap">
                        <button className="kebab" onClick={e => toggleRowMenu(e, d.id)} aria-label="Row actions"><MoreHorizontal size={16} /></button>
                        {rowMenu.has(d.id) && (
                          <div className="row-menu" onClick={e => e.stopPropagation()}>
                            {buildRowMenu(d)}
                          </div>
                        )}
                      </span>
                    )}
                  </div>
                  <div className="donor-card-sub">
                    <span className="donor-card-mobile">{d.mobile_number || '-'}</span>
                  </div>
                  <div className="assign-label">Assignments</div>
                  <AssignmentBlock
                    list={assignments}
                    isOpen={isOpen}
                    onToggle={e => { e.stopPropagation(); setExpanded(s => ({ ...s, [d.id]: !isOpen })) }}
                  />
                </div>
              )
            })}
          </div>
        ) : (
          <div className="table-wrap">
            <table className="donors-table">
              <colgroup>
                <col style={{ width: '32%' }} />
                <col style={{ width: '16%' }} />
                <col style={{ width: '52%' }} />
              </colgroup>
              <thead>
                <tr>
                  <th>Donor</th>
                  <th>Mobile</th>
                  <th>Assignments</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  Array.from({ length: 6 }, (_, i) => <SkeletonRow key={i} cols={3} />)
                ) : displayDonors.length === 0 ? (
                  <tr><td colSpan={3} style={{ textAlign: 'center', padding: 20, color: 'var(--ink-soft)' }}>No donors found</td></tr>
                ) : displayDonors.map(d => {
                  const assignments = displayAssignments(d, ngoFilter, agentFilter)
                  if (assignments.length === 0) return null
                  const isOpen = !!expanded[d.id]
                  const { name, secondary, initial } = donorMeta(d)
                  return (
                    <tr key={d.id} className={d.isNewData ? '' : 'clickable-row'} onClick={() => { if (!d.isNewData) setSelectedId(d.id) }}>
                      <td className="donor-cell">
                        <div className="donor-cell-inner">
                          <div className="donor-avatar">{initial}</div>
                          <div className="donor-info">
                            <div className="donor-name" title={name}>{name}</div>
                            {secondary && <div className="donor-sub" title={secondary}>{secondary}</div>}
                          </div>
                        </div>
                      </td>
                      <td className="mobile-cell">{d.mobile_number || '-'}</td>
                      <td className="assign-cell">
                        <AssignmentBlock
                          list={assignments}
                          isOpen={isOpen}
                          onToggle={e => { e.stopPropagation(); setExpanded(s => ({ ...s, [d.id]: !isOpen })) }}
                        />
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {!loading && donors.length < total && (
        <div style={{ display: 'flex', justifyContent: 'center', marginTop: 14, marginBottom: 6 }}>
          <button className="btn btn-outline" onClick={() => setPage(p => p + 1)}
            style={{ gap: 10, padding: '9px 24px', borderRadius: 8, fontWeight: 600, fontSize: 13, border: '1px solid var(--line)', boxShadow: '0 1px 3px rgba(16,24,40,.06)' }}>
            Load more <span style={{ fontSize: 11, color: 'var(--ink-soft)', fontWeight: 700 }}>({total - donors.length} more)</span>
          </button>
        </div>
      )}

      {rowMenu.size > 0 && <div style={{ position: 'fixed', inset: 0, zIndex: 60 }} onClick={closeMenus} />}

      {selectedId && <DonorDetail donorId={selectedId} ngoOptions={ngoOptions} onClose={() => { setSelectedId(null) }} onChanged={() => load(search, page, ngoFilter, agentFilter, stationFilter)} />}

      {stationDonor && (
        <SetStationModal
          donor={stationDonor}
          ngoOptions={ngoOptions}
          onClose={() => setStationDonor(null)}
          onSaved={() => { setStationDonor(null); load(search, page, ngoFilter, agentFilter, stationFilter) }}
        />
      )}

      {removeDonorId && (() => {
        const donor = donors.find(d => String(d.id) === String(removeDonorId))
        return donor ? (
          <RemoveAssignmentModal
            donor={donor}
            ngoOptions={ngoOptions}
            onClose={() => setRemoveDonorId(null)}
            onChanged={() => load(search, page, ngoFilter, agentFilter, stationFilter)}
          />
        ) : null
      })()}

      <style>{`
        .donors-page { min-width: 0; }
        .donors-panel { overflow: visible; }
        .donors-panel > .filter-bar { padding: 14px 16px; margin: 0; border-bottom: 1px solid var(--line); background: #fff; }
        .table-wrap { overflow-x: auto; }
        /* The shared Accounts table rules are more specific than the generic
           table styles below. Keep this table scoped so every cell shares the
           same row track when the assignment list contains multiple items. */
        .panel-accounts .donors-table { table-layout: fixed; width: 100%; min-width: 820px; border-collapse: separate !important; border-spacing: 0; }
        .panel-accounts .donors-table th { font-size: 10px; font-weight: 800; letter-spacing: .7px; color: #7c8aa0; text-transform: uppercase; padding: 12px 20px; text-align: left; background: #f8fafc; border-bottom: 1px solid #e6ecf4; }
        .panel-accounts .donors-table td { padding: 12px 20px; vertical-align: middle; border-bottom: 1px solid #f0f4f9; background: #fff; }
        /* Every row gets the same height so the table reads as a neat grid —
           cells stretch, content stays vertically centered. */
        .panel-accounts .donors-table tbody tr { height: 62px; transition: background .12s ease; }
        .donors-table th, .donors-table td { border-right: 1px solid #eef2f7; }
        .donors-table th:last-child, .donors-table td:last-child { border-right: none; }
        .panel-accounts .donors-table tbody tr.clickable-row { cursor: pointer; }
        .panel-accounts .donors-table tbody tr:hover td { background: #f8fafc; }
        .panel-accounts .donors-table tbody tr:last-child td { border-bottom: none; }
        .mobile-cell { font-variant-numeric: tabular-nums; color: #475569; font-size: 13px; }
        .assign-cell { min-width: 0; }
        /* The donor cell must stay a real table-cell so every cell in a row
           shares the row's height (the tallest cell wins); the flex layout
           lives on an inner wrapper instead of the <td> itself. */
        .donor-cell { vertical-align: middle !important; }
        .donor-cell-inner { display: flex; align-items: center; gap: 10px; min-width: 0; }
        .donor-avatar { width: 34px; height: 34px; border-radius: 50%; background: var(--sage); color: #fff; display: flex; align-items: center; justify-content: center; font-size: 12px; font-weight: 700; flex-shrink: 0; }
        .donor-info { flex: 1; min-width: 0; }
        .donor-name { font-weight: 600; font-size: 13.5px; color: #102544; line-height: 1.35; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; text-overflow: ellipsis; word-break: break-word; max-height: calc(1.35em * 2); }
        .donor-sub { font-size: 11px; color: var(--ink-soft); margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; }
        .donor-card-head .donor-info { flex: 1; min-width: 0; }
        .kebab { background: transparent; border: none; color: var(--ink-soft); padding: 5px; border-radius: 8px; cursor: pointer; flex-shrink: 0; margin: 0; }
        .kebab:hover { background: var(--sage-soft, #eff6ff); color: var(--sage); }
        .action-cell { text-align: center; vertical-align: middle; }
        .action-wrap { position: relative; display: inline-flex; }
        .row-menu { position: absolute; right: 0; top: calc(100% + 6px); z-index: 80; min-width: 178px; background: #fff; border: 1px solid var(--line); border-radius: 10px; box-shadow: 0 8px 26px rgba(0,0,0,.12); padding: 5px; }
        .row-menu button { display: flex; align-items: center; gap: 8px; width: 100%; background: none; border: none; text-align: left; padding: 8px 10px; font-size: 12.5px; color: var(--ink); border-radius: 7px; cursor: pointer; }
        .row-menu button:hover { background: var(--sage-soft, #eff6ff); }
        .row-menu button.danger { color: #b91c1c; }
        .row-menu button.danger:hover { background: #fef2f2; }
        .menu-sep { height: 1px; background: var(--line); margin: 4px 6px; }
        .mobile-cell { font-family: 'SFMono-Regular', Consolas, monospace; font-size: 12px; color: var(--ink); vertical-align: middle !important; }
        .assign-cell-inner { position: relative; padding-right: 22px; }
        .assign-pills { display: flex; flex-wrap: wrap; gap: 5px 6px; }
        .assign-pill { display: inline-flex; align-items: center; gap: 4px; max-width: 100%; min-width: 0; font-size: 11.5px; padding: 4px 11px; border-radius: 999px; background: #f8fafc; border: 1px solid #e2e8f0; color: #334155; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .assign-pill-name { font-weight: 700; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
        .assign-pill-station { color: #7c8aa0; overflow: hidden; text-overflow: ellipsis; min-width: 0; font-weight: 600; }
        .assign-pill.missing { background: #fff7ed; color: #9a3412; border-color: #fdba74; }
        .assign-pill.dnd { background: #fef2f2; color: #b91c1c; border-color: #fecaca; }
        .assign-pill-dnd { color: #b91c1c; font-weight: 800; letter-spacing: .02em; }
        .assign-expand { position: absolute; right: 0; top: 50%; transform: translateY(-50%); display: flex; align-items: center; justify-content: center; background: none; border: none; color: var(--ink-soft); padding: 2px 4px; border-radius: 6px; cursor: pointer; }
        .assign-expand:hover { background: var(--sage-soft, #eff6ff); color: var(--sage); }
        .assign-label { font-size: 9.5px; font-weight: 700; letter-spacing: .6px; text-transform: uppercase; color: var(--ink-soft); margin-bottom: 4px; }
        .donor-cards-list { display: flex; flex-direction: column; gap: 10px; }
        .donor-card { position: relative; border: 1px solid var(--line); border-radius: 12px; background: #fff; padding: 12px 14px; box-shadow: 0 1px 3px rgba(30,41,59,.06); }
        .donor-card-head { display: flex; align-items: center; gap: 10px; }
        .donor-card-sub { display: flex; align-items: center; gap: 8px; margin: 6px 0 10px; flex-wrap: wrap; }
        .donor-card-mobile { font-family: 'SFMono-Regular', Consolas, monospace; font-size: 12px; color: var(--ink); }
        .donor-card .assign-expand { position: absolute; right: 14px; bottom: 6px; top: auto; transform: none; }
        @media (max-width: 900px) {
          .donors-panel > .filter-bar { align-items: stretch; }
          .donors-panel > .filter-bar > div { width: 100%; }
          .donors-panel > .filter-bar > div:last-child { margin-left: 0 !important; }
          .donors-panel .search-input { width: 100%; box-sizing: border-box; }
        }
      `}</style>
    </div>
  )
}
