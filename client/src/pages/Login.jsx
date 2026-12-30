import { useEffect, useRef, useState } from 'react'
import gsap from 'gsap'
import { useUcs } from '../store'
import './loginNew.css'

const WORDS = ['UFS Super Admin', 'Live FRO Stations', 'Donor Pipelines', 'UCS Team Chat']

export default function Login({ onLogin }) {
  const { login } = useUcs()
  const [email, setEmail] = useState('')
  const [pass, setPass] = useState('')
  const [showPass, setShowPass] = useState(false)
  const [remember, setRemember] = useState(true)
  const [err, setErr] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [typed, setTyped] = useState('')
  const rootRef = useRef(null)

  // Typewriter effect for the rotating hero words.
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setTyped(WORDS[0])
      return undefined
    }
    let wordIdx = 0
    let charIdx = 0
    let deleting = false
    let timer = null
    const tick = () => {
      const word = WORDS[wordIdx]
      if (!deleting) {
        charIdx += 1
        setTyped(word.slice(0, charIdx))
        if (charIdx >= word.length) {
          deleting = true
          timer = window.setTimeout(tick, 1400)
        } else {
          timer = window.setTimeout(tick, 70)
        }
      } else {
        charIdx -= 1
        setTyped(word.slice(0, charIdx))
        if (charIdx <= 0) {
          deleting = false
          wordIdx = (wordIdx + 1) % WORDS.length
          timer = window.setTimeout(tick, 320)
        } else {
          timer = window.setTimeout(tick, 36)
        }
      }
    }
    timer = window.setTimeout(tick, 500)
    return () => window.clearTimeout(timer)
  }, [])

  useEffect(() => {
    const root = rootRef.current
    if (!root) return undefined
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined

    const ctx = gsap.context(() => {
      gsap.from('.ucs-login-hero-stagger', {
        y: 16,
        opacity: 0,
        duration: 0.55,
        stagger: 0.1,
        ease: 'power2.out',
      })

      gsap.from('.ucs-login-card', {
        y: 18,
        opacity: 0,
        duration: 0.6,
        delay: 0.15,
        ease: 'power2.out',
      })

      gsap.to('.ucs-login-live-dot', {
        scale: 1.4,
        opacity: 0.5,
        duration: 0.9,
        repeat: -1,
        yoyo: true,
        ease: 'sine.inOut',
      })

    }, root)

    return () => ctx.revert()
  }, [])

  const handleSubmit = async (e) => {
    e.preventDefault()
    setErr('')
    setNotice('')
    setBusy(true)
    try {
      const data = await login(email, pass)
      onLogin?.(data.user || data)
    } catch (e) {
      setErr(e.message || 'Sign in failed. Please check your credentials.')
    } finally {
      setBusy(false)
    }
  }

  const handleForgot = () => {
    setErr('')
    setNotice('Password resets are handled by your UFS Super Admin.')
  }

  return (
    <div ref={rootRef} className="ucs-login">
      <div className="ucs-login-shell">
        {/* Top Header */}
        <header className="ucs-login-header">
          <div className="ucs-login-brand">
            <div className="ucs-login-logo">UCS</div>
            <div>
              <div className="ucs-login-brand-name">UFS Admin</div>
              <div className="ucs-login-brand-sub">CRM &amp; Operations</div>
            </div>
          </div>

          <div className="ucs-login-status-pill">
            <span className="ucs-login-live-dot" aria-hidden="true" />
            <span>All stations online</span>
          </div>
        </header>

        {/* Asymmetric Split Login Workspace */}
        <main className="ucs-login-main">
          <div className="ucs-login-grid">
            {/* Left Editorial Hero + Kinetic Word-Play */}
            <section className="ucs-login-hero">
              <div className="ucs-login-hero-stagger ucs-login-eyebrow">
                <span className="material-symbols-outlined" aria-hidden="true">bolt</span>
                <span>Unified Field &amp; Donor Ops</span>
              </div>

              <div className="ucs-login-hero-stagger ucs-login-hero-copy">
                <h1 className="ucs-login-heading">
                  <span className="ucs-login-heading-line">Command center for</span>
                  <span className="ucs-login-word-slot">
                    {WORDS.map((word) => (
                      <span key={word} className="ucs-login-word-item" aria-hidden="true">{word}</span>
                    ))}
                    <span className="ucs-login-word-typed">
                      {typed}
                      <span className="ucs-login-caret" aria-hidden="true" />
                    </span>
                  </span>
                </h1>

                <p className="ucs-login-sub">
                  Monitor live collections, manage volunteer attendance, distribute donor sheets, and coordinate across BSCT, MANN, and AFLF from one fast portal.
                </p>
              </div>

              <div className="ucs-login-hero-stagger ucs-login-highlights">
                <div className="ucs-login-stat">
                  <div className="ucs-login-stat-label">Stations</div>
                  <div className="ucs-login-stat-value is-primary">24 Live</div>
                </div>
                <div className="ucs-login-stat">
                  <div className="ucs-login-stat-label">Volunteers</div>
                  <div className="ucs-login-stat-value">102</div>
                </div>
                <div className="ucs-login-stat">
                  <div className="ucs-login-stat-label">Sync</div>
                  <div className="ucs-login-stat-value is-tertiary">Real-time</div>
                </div>
              </div>
            </section>

            {/* Right Elevated Sign-In Card */}
            <section className="ucs-login-card-col" aria-label="Sign in form">
              <div className="ucs-login-card">
                <div className="ucs-login-card-head">
                  <h2>Sign in to your account</h2>
                  <p>Enter your Login ID and password to open your panel.</p>
                </div>

                {(err || notice) && (
                  <div className={`ucs-login-notice${err ? ' is-error' : ''}`} role={err ? 'alert' : 'status'}>
                    <span className="material-symbols-outlined" aria-hidden="true">{err ? 'error' : 'check_circle'}</span>
                    <span>{err || notice}</span>
                  </div>
                )}

                <form className="ucs-login-form" onSubmit={handleSubmit}>
                  <div className="ucs-login-field">
                    <label htmlFor="ucsLoginId">Email / Login ID</label>
                    <div className="ucs-login-input-wrap">
                      <span className="material-symbols-outlined ucs-login-input-ico" aria-hidden="true">person</span>
                      <input
                        id="ucsLoginId"
                        type="text"
                        value={email}
                        onChange={(e) => { setEmail(e.target.value); setErr(''); setNotice('') }}
                        placeholder="e.g. superadmin@ucs.org"
                        autoComplete="username"
                        required
                      />
                    </div>
                  </div>

                  <div className="ucs-login-field">
                    <div className="ucs-login-label-row">
                      <label htmlFor="ucsLoginPassword">Password</label>
                      <button type="button" className="ucs-login-forgot" onClick={handleForgot}>Forgot password?</button>
                    </div>
                    <div className="ucs-login-input-wrap">
                      <span className="material-symbols-outlined ucs-login-input-ico" aria-hidden="true">lock</span>
                      <input
                        id="ucsLoginPassword"
                        type={showPass ? 'text' : 'password'}
                        value={pass}
                        onChange={(e) => { setPass(e.target.value); setErr(''); setNotice('') }}
                        placeholder="Enter your password"
                        autoComplete="current-password"
                        required
                      />
                      <button
                        type="button"
                        className="ucs-login-eye"
                        aria-label={showPass ? 'Hide password' : 'Show password'}
                        title={showPass ? 'Hide password' : 'Show password'}
                        onClick={() => setShowPass((v) => !v)}
                      >
                        <span className="material-symbols-outlined" aria-hidden="true">
                          {showPass ? 'visibility_off' : 'visibility'}
                        </span>
                      </button>
                    </div>
                  </div>

                  <label className="ucs-login-remember">
                    <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
                    <span>Keep me signed in on this station</span>
                  </label>

                  <button type="submit" className="ucs-login-submit" disabled={busy}>
                    <span>{busy ? 'Signing in...' : 'Sign In'}</span>
                    <span className="material-symbols-outlined" aria-hidden="true">
                      {busy ? 'progress_activity' : 'arrow_forward'}
                    </span>
                  </button>
                </form>

                <div className="ucs-login-auth-note">
                  <span className="material-symbols-outlined" aria-hidden="true">verified_user</span>
                  <span>Protected by UCS Workspace Auth</span>
                </div>
              </div>
            </section>
          </div>
        </main>

        {/* Minimal Footer */}
        <footer className="ucs-login-footer">
          <span className="ucs-login-footer-ver">UCS CRM · v2.4</span>
          <span className="ucs-login-footer-help">Need access? Contact Super Admin</span>
        </footer>
      </div>
    </div>
  )
}
