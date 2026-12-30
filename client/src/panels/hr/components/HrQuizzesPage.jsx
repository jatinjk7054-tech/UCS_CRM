import { useCallback, useEffect, useMemo, useState } from 'react'
import { api } from '../../../api/auth'
import './hrQuizzes.css'

const PASS_MARK = 70
const QUEUE_LIMIT = 8

const verdictOf = (r) => (String(r?.verdict || '').toLowerCase() === 'eligible' ? 'eligible' : 'not-eligible')
const roleOf = (r) => r?.role_label || r?.role || ''
const fullName = (r) => `${r?.first_name || ''} ${r?.surname || ''}`.trim() || 'Unnamed candidate'
const initialOf = (r) => {
  const n = fullName(r).trim()
  return (n.charAt(0) || '?').toUpperCase()
}
const fmtDateTime = (ts) => {
  if (!ts) return '—'
  const d = new Date(ts)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}
const fmtShortDate = (ts) => {
  if (!ts) return '—'
  const d = new Date(ts)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })
}

function scoreTone(r) {
  if (verdictOf(r) === 'eligible') return 'is-sky'
  const pct = Number(r?.percentage) || 0
  return pct >= 40 ? 'is-amber' : 'is-red'
}
function avatarTone(r) {
  if (verdictOf(r) === 'eligible') return 'is-sky'
  const pct = Number(r?.percentage) || 0
  return pct >= 40 ? 'is-amber' : 'is-red'
}

export default function HrQuizzesPage() {
  const [rows, setRows] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [roleFilter, setRoleFilter] = useState('all')
  const [search, setSearch] = useState('')
  const [verdict, setVerdict] = useState('all')
  const [selectedId, setSelectedId] = useState(null)
  const [showAllQuestions, setShowAllQuestions] = useState(false)

  const load = useCallback(() => {
    setLoading(true)
    setError('')
    api('/quiz/results', { _prefix: 'ucs' })
      .then((data) => setRows(Array.isArray(data) ? data : []))
      .catch((e) => {
        setError(e.message || 'Could not load quiz results')
        setRows((prev) => prev || [])
      })
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => { load() }, [load])

  const allRows = rows || []

  const roleOptions = useMemo(
    () => [...new Set(allRows.map(roleOf).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
    [allRows]
  )

  const stats = useMemo(() => {
    const total = allRows.length
    const eligible = allRows.filter((r) => verdictOf(r) === 'eligible').length
    const notEligible = total - eligible
    const avg = total ? Math.round(allRows.reduce((s, r) => s + (Number(r.percentage) || 0), 0) / total) : 0
    const pct = (n) => (total ? Math.round((n / total) * 1000) / 10 : 0)
    return { total, eligible, notEligible, avg, eligiblePct: pct(eligible), notEligiblePct: pct(notEligible) }
  }, [allRows])

  // Latest 8 candidates (search and role filter apply before taking the recent slice,
  // so a search for an older candidate still surfaces them).
  const recentBase = useMemo(() => {
    const q = search.trim().toLowerCase()
    return allRows
      .filter((r) => {
        if (roleFilter !== 'all' && roleOf(r) !== roleFilter) return false
        if (!q) return true
        return `${fullName(r)} ${roleOf(r)}`.toLowerCase().includes(q)
      })
      .sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0))
      .slice(0, QUEUE_LIMIT)
  }, [allRows, roleFilter, search])

  const verdictCounts = useMemo(() => {
    const eligible = recentBase.filter((r) => verdictOf(r) === 'eligible').length
    return { all: recentBase.length, eligible, notEligible: recentBase.length - eligible }
  }, [recentBase])

  const queue = useMemo(() => {
    if (verdict === 'all') return recentBase
    return recentBase.filter((r) => verdictOf(r) === verdict)
  }, [recentBase, verdict])

  const selected = selectedId == null ? null : queue.find((r) => r.id === selectedId) || null

  const selectCandidate = (id) => {
    setSelectedId(id)
    setShowAllQuestions(false)
  }

  const questions = Array.isArray(selected?.questions) ? selected.questions : []
  const answers = selected?.answers && typeof selected.answers === 'object' ? selected.answers : {}
  const visibleQuestions = showAllQuestions ? questions : questions.slice(0, 3)

  return (
    <div className="qz-page">
      <section className="qz-top">
        <div className="qz-top-row">
          <div className="qz-title-row">
            <h1>Quizzes</h1>
            <span className="qz-pill is-soft">Pass mark {PASS_MARK}%</span>
          </div>
          <div className="qz-top-actions">
            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
              aria-label="Filter by role"
            >
              <option value="all">All roles</option>
              {roleOptions.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
            <button type="button" className="qz-btn is-primary-outline" onClick={load} disabled={loading}>
              <span className={`material-symbols-outlined${loading ? ' is-spinning' : ''}`} aria-hidden="true">refresh</span>
              <span>Refresh</span>
            </button>
          </div>
        </div>

        <div className="qz-kpis">
          <div className="qz-kpi">
            <span className="qz-kicker">TOTAL CANDIDATES</span>
            <div className="qz-kpi-row">
              <b>{loading && !rows ? '—' : stats.total}</b>
              <span className="qz-kpi-note">Screened</span>
            </div>
          </div>
          <div className="qz-kpi">
            <span className="qz-kicker">ELIGIBLE</span>
            <div className="qz-kpi-row">
              <b>{loading && !rows ? '—' : stats.eligible}</b>
              <span className="qz-chip is-sky">{stats.eligiblePct}%</span>
            </div>
          </div>
          <div className="qz-kpi">
            <span className="qz-kicker is-red">NOT ELIGIBLE</span>
            <div className="qz-kpi-row">
              <b className="is-red">{loading && !rows ? '—' : stats.notEligible}</b>
              <span className="qz-chip is-red">{stats.notEligiblePct}%</span>
            </div>
          </div>
          <div className="qz-kpi">
            <span className="qz-kicker is-primary">AVG SCORE</span>
            <div className="qz-kpi-row">
              <b className="is-primary">{loading && !rows ? '—' : `${stats.avg}%`}</b>
              <span className="qz-kpi-note">vs {PASS_MARK}% pass</span>
            </div>
          </div>
        </div>

        {error && (
          <div className="qz-error" role="alert">
            <span className="material-symbols-outlined" aria-hidden="true">warning</span>
            <span>Could not load quiz results: {error}.</span>
            <button type="button" className="qz-btn" onClick={load}>Retry</button>
          </div>
        )}
      </section>

      <section className="qz-workspace">
        {/* Candidate Queue */}
        <div className="qz-card qz-queue">
          <div className="qz-queue-head">
            <div className="qz-queue-title">
              <h2>Candidate Queue</h2>
              <span className="qz-count-pill">{recentBase.length} recent</span>
            </div>
            <label className="qz-search">
              <span className="material-symbols-outlined" aria-hidden="true">search</span>
              <input
                type="search"
                placeholder="Search candidate or role..."
                aria-label="Search quiz candidates"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
            <div className="qz-pillgroup" role="group" aria-label="Filter by verdict">
              <button
                type="button"
                className={verdict === 'all' ? 'is-active' : ''}
                aria-pressed={verdict === 'all'}
                onClick={() => setVerdict('all')}
              >
                All ({verdictCounts.all})
              </button>
              <button
                type="button"
                className={verdict === 'eligible' ? 'is-active' : ''}
                aria-pressed={verdict === 'eligible'}
                onClick={() => setVerdict('eligible')}
              >
                Eligible ({verdictCounts.eligible})
              </button>
              <button
                type="button"
                className={verdict === 'not-eligible' ? 'is-active' : ''}
                aria-pressed={verdict === 'not-eligible'}
                onClick={() => setVerdict('not-eligible')}
              >
                Not Eligible ({verdictCounts.notEligible})
              </button>
            </div>
          </div>

          <div className="qz-queue-list">
            {loading && !rows && Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="qz-queue-sk">
                <span className="qz-sk" style={{ width: 36, height: 36, borderRadius: 999, flexShrink: 0 }} />
                <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <span className="qz-sk" style={{ width: `${45 + (i % 3) * 12}%`, height: 12 }} />
                  <span className="qz-sk" style={{ width: '55%', height: 9 }} />
                </div>
                <span className="qz-sk" style={{ width: 72, height: 20, borderRadius: 999 }} />
              </div>
            ))}

            {rows && queue.length === 0 && (
              <div className="qz-empty">
                <span className="material-symbols-outlined" aria-hidden="true">quiz</span>
                <b>No candidates found</b>
                <p>Try another search, role or verdict filter. Candidates take the quiz at /recruit-quizz.</p>
              </div>
            )}

            {queue.map((r) => {
              const eligible = verdictOf(r) === 'eligible'
              const isSelected = selected && selected.id === r.id
              return (
                <button
                  key={r.id}
                  type="button"
                  className={`qz-row${isSelected ? ' is-selected' : ''}`}
                  aria-pressed={isSelected}
                  onClick={() => selectCandidate(r.id)}
                >
                  <span className="qz-row-main">
                    <span className={`qz-avatar ${avatarTone(r)}`}>{initialOf(r)}</span>
                    <span className="qz-row-copy">
                      <b>{fullName(r)}</b>
                      <span>
                        {roleOf(r) || '—'} · Age {r.age != null && r.age !== '' ? r.age : '—'} · {fmtShortDate(r.created_at)}
                      </span>
                    </span>
                  </span>
                  <span className="qz-row-side">
                    <span className={`qz-chip ${scoreTone(r)}`}>
                      {r.marks ?? '—'}/{r.max_marks ?? '—'} · {Number(r.percentage) || 0}%
                    </span>
                    <span className={`qz-verdict-text ${eligible ? 'is-ok' : 'is-bad'}`}>
                      {eligible ? 'Eligible' : 'Not Eligible'}
                    </span>
                  </span>
                </button>
              )
            })}
          </div>
        </div>

        {/* Result Inspector */}
        <div className="qz-card qz-inspector">
          {!selected ? (
            <div className="qz-inspector-empty">
              <span className="qz-empty-ico">
                <span className="material-symbols-outlined" aria-hidden="true">assignment_ind</span>
              </span>
              <h2>No candidate selected</h2>
              <p>Select a candidate from the queue to inspect their quiz score, AI feedback, and question breakdown.</p>
            </div>
          ) : (
            <>
              <div className="qz-insp-head">
                <div className="qz-insp-id">
                  <span className={`qz-insp-avatar ${verdictOf(selected) === 'eligible' ? 'is-primary' : 'is-red'}`}>
                    {initialOf(selected)}
                  </span>
                  <div className="qz-insp-copy">
                    <span className="qz-kicker is-primary">CANDIDATE RESULT</span>
                    <h2>{fullName(selected)}</h2>
                    <span>
                      {roleOf(selected) || '—'} · Age {selected.age != null && selected.age !== '' ? selected.age : '—'} / {selected.dob || '—'} · Submitted {fmtDateTime(selected.created_at)}
                    </span>
                  </div>
                </div>
                <div className="qz-insp-score">
                  <div>
                    <b>{selected.marks ?? '—'} / {selected.max_marks ?? '—'}</b>
                    <span>{Number(selected.percentage) || 0}% Score</span>
                  </div>
                  <span className={`qz-pill ${verdictOf(selected) === 'eligible' ? 'is-sky' : 'is-red'}`}>
                    {verdictOf(selected) === 'eligible' ? 'Eligible' : 'Not Eligible'}
                  </span>
                </div>
              </div>

              {selected.ai_feedback && (
                <div className="qz-ai">
                  <div className="qz-ai-head">
                    <span className="material-symbols-outlined" aria-hidden="true">auto_awesome</span>
                    <span>AI FEEDBACK</span>
                  </div>
                  <p>{selected.ai_feedback}</p>
                </div>
              )}

              <div className="qz-breakdown">
                <div className="qz-breakdown-head">
                  <span className="qz-kicker">QUESTION BREAKDOWN</span>
                  {questions.length > 3 ? (
                    <button
                      type="button"
                      className="qz-link"
                      onClick={() => setShowAllQuestions((v) => !v)}
                      title={showAllQuestions ? 'Show key items only' : 'Show all questions'}
                    >
                      {showAllQuestions ? `Showing all ${questions.length} items` : `Showing 3 key items`}
                    </button>
                  ) : (
                    <span className="qz-breakdown-note">Showing {questions.length} item{questions.length === 1 ? '' : 's'}</span>
                  )}
                </div>

                {visibleQuestions.length === 0 && (
                  <div className="qz-empty">
                    <b>No question data recorded</b>
                  </div>
                )}

                {visibleQuestions.map((q, i) => {
                  const isShort = q?.type === 'short'
                  const rawAnswer = String(answers?.[i] ?? '').trim()
                  const candidateAns = rawAnswer || 'No answer'
                  const correctAns = !isShort && q?.answer != null ? String(q.answer).trim() : ''
                  const isCorrect = !!correctAns && rawAnswer.toLowerCase() === correctAns.toLowerCase()
                  const ansClass = !correctAns ? '' : isCorrect ? 'is-ok' : 'is-bad'
                  return (
                    <div key={i} className="qz-q-card">
                      <div className="qz-q-head">
                        <span className="qz-q-title">Q{i + 1}. {q?.question || '—'}</span>
                        <span className={`qz-chip ${isShort ? 'is-amber' : 'is-amber'}`}>{isShort ? 'Short Answer' : 'MCQ'}</span>
                      </div>
                      <div className="qz-q-answers">
                        {correctAns && (
                          <span>Correct: <strong>{correctAns}</strong></span>
                        )}
                        <span>Candidate: <strong className={ansClass}>{candidateAns}</strong></span>
                      </div>
                    </div>
                  )
                })}
              </div>
            </>
          )}
        </div>
      </section>
    </div>
  )
}
