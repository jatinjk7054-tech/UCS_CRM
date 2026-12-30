import { API_BASE } from '../lib/apiBase'

const BASE = API_BASE

export function setSession(prefix, token, user) {
  localStorage.setItem(`${prefix}_token`, token)
  localStorage.setItem(`${prefix}_user`, JSON.stringify(user))
}

export function clearSession(prefix) {
  localStorage.removeItem(`${prefix}_token`)
  localStorage.removeItem(`${prefix}_user`)
}

export function getToken(prefix) {
  return localStorage.getItem(`${prefix}_token`)
}

export function getUser(prefix) {
  try { const d = localStorage.getItem(`${prefix}_user`); return d ? JSON.parse(d) : null }
  catch { return null }
}

// A 401 means the session is gone (expired token, or "No token provided" because
// local storage was cleared). Clear it and bounce to the login screen so the
// user is never left staring at a dead panel.
function redirectToLogin() {
  try {
    if (window.location.pathname !== '/login') window.location.assign('/login')
  } catch { /* not running in a browser */ }
}

export async function api(path, options = {}) {
  const token = getToken(options._prefix || 'ucs')
  const isFormData = options.body instanceof FormData
  const headers = { ...options.headers, 'ngrok-skip-browser-warning': '1' }
  if (!isFormData) headers['Content-Type'] = 'application/json'
  if (token) headers['Authorization'] = `Bearer ${token}`
  let timedOut = false
  const timeoutController = new AbortController()
  const timeout = setTimeout(() => { timedOut = true; timeoutController.abort() }, options.timeout || 120000)
  const externalSignal = options.signal || null
  let combinedSignal = timeoutController.signal
  if (externalSignal) {
    if (typeof AbortSignal.any === 'function') {
      combinedSignal = AbortSignal.any([timeoutController.signal, externalSignal])
    } else {
      const controller = new AbortController()
      const onAbort = () => controller.abort()
      timeoutController.signal.addEventListener('abort', onAbort, { once: true })
      externalSignal.addEventListener('abort', onAbort, { once: true })
      combinedSignal = controller.signal
    }
  }
  try {
    // The API sets Cache-Control: max-age=10, stale-while-revalidate=30 on GET
    // responses, so after a save/POST the very next GET was served from the
    // browser cache and the screen looked stale until several manual refreshes.
    // Bypass the HTTP cache for API calls; live screens re-fetch after mutations.
    const res = await fetch(`${BASE}${path}`, { cache: 'no-store', ...options, headers, signal: combinedSignal })
    if (res.status === 401) {
      const err = await res.json().catch(() => ({ message: res.statusText }))
      clearSession(options._prefix || 'ucs')
      redirectToLogin()
      const e = new Error(err.message || (token ? 'Session expired. Please login again.' : 'Invalid credentials'))
      // Status must be attached on this path too, not only on !res.ok below.
      // Without it a 401 reaches callers as an untyped Error and every
      // `err.status === 401` check silently fails.
      e.status = 401
      throw e
    }
    if (!res.ok) {
      const err = await res.json().catch(() => ({ message: res.statusText }))
      const msg = String(err.message || `Request failed: ${res.status}`)
      if (msg.toLowerCase().includes('required fields are missing')) return { message: msg }
      const e = new Error(msg)
      e.status = res.status
      // Carry the server's machine-readable code through. Endpoints that can fail
      // for distinct actionable reasons (e.g. the HR WhatsApp send returning
      // hr_outside_window vs hr_send_failed) return a `code`, and callers that
      // need to branch on it can only do so if it survives the throw.
      if (err.code) e.code = err.code
      // Temporary Data Access denials are not generic permission errors: the
      // FRO's admin grant was revoked or expired while a page was open. Fire a
      // window event so the panel can show a banner and refresh its lists —
      // the wrapper itself must not log them out (their own station still works).
      if (res.status === 403 && typeof err.code === 'string' && err.code.startsWith('TEMP_ACCESS')) {
        try {
          window.dispatchEvent(new CustomEvent('temp-access-denied', { detail: { code: err.code, message: msg } }))
        } catch { /* non-browser env */ }
      }
      // Same reasoning for a structured error body: a 409 that explains *which*
      // rows failed and why is only actionable if those rows survive the throw.
      // The message alone ("3 of 8 donors cannot be deleted") leaves the caller
      // unable to show what to fix, which is the entire point of sending it.
      e.data = err
      // A 404 whose body is not JSON is Express's default "Cannot GET /path":
      // the route is not mounted on this server. That is a deployment problem,
      // not a permissions problem, and the two must be distinguishable. A JSON
      // 404 is a refused or absent conversation; a non-JSON one is a missing
      // route. Reporting both as "your session expired" sends people to
      // re-login for no reason and hides the real cause.
      if (res.status === 404) {
        const type = res.headers.get('content-type') || ''
        e.routeMissing = !type.includes('application/json')
      }
      throw e
    }
    if (options.raw) return res
    return res.json()
  } catch (err) {
    // An aborted fetch rejects with a DOMException whose raw message is
    // "signal is aborted without reason" — meaningless to users. It happens on
    // the client timeout above, or when a caller passes its own signal and
    // cancels a request that is no longer needed. Translate each into an
    // actionable error and mark caller-initiated cancellations so components
    // can ignore them silently.
    if (err && err.name === 'AbortError') {
      if (timedOut) {
        const e = new Error('The request timed out. Please try again.')
        e.status = 408
        throw e
      }
      const e = new Error('Request cancelled')
      e.cancelled = true
      throw e
    }
    throw err
  } finally {
    clearTimeout(timeout)
  }
}

export async function login(identifier, password) {
  return api('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ identifier, password }),
    _prefix: 'ucs',
  })
}

// Best-effort server-side logout: records the user's logout count + closes the
// CRM login session. Safe to call even if it fails (local session is cleared
// regardless).
export async function logout() {
  return api('/auth/logout', { method: 'POST', body: JSON.stringify({}), _prefix: 'ucs' })
}

export async function impersonateFRO(workerId, code, imposterWorkerId, stations) {
  return api('/auth/impersonate', {
    method: 'POST',
    body: JSON.stringify({
      worker_id: workerId,
      code,
      imposter_worker_id: imposterWorkerId || undefined,
      stations: Array.isArray(stations) ? stations : undefined,
    }),
    _prefix: 'ucs',
  })
}

// Stations of the FRO we want to work as + live availability (who took what).
export async function getFroWorkAsStations(workerId) {
  return api(`/auth/fro-workers/${workerId}/stations`, { _prefix: 'ucs' })
}

// Release our active work-as sessions (Exit work-as).
export async function releaseWorkAs() {
  return api('/auth/work-as/release', { method: 'POST', body: JSON.stringify({}), _prefix: 'ucs' })
}

export async function generateImpersonationCode() {
  return api('/impersonation-codes/generate', {
    method: 'POST',
    body: JSON.stringify({}),
    _prefix: 'ucs',
  })
}

export async function getFroWorkersForImpersonation() {
  return api('/auth/fro-workers', { _prefix: 'ucs' })
}

export function isImpersonating() {
  const u = getUser('ucs')
  return !!(u && u.impersonation)
}

// Switch to an impersonated FRO session, remembering the original session so we
// can switch back.
export function startImpersonation(token, user) {
  // Save the original session only once. On a chained switch (already working as
  // someone else) the current token is itself a cover, and overwriting the saved
  // original would make "Exit Acting FRO" restore the previous proxy instead of
  // the operator's own account. It also lets a second switch from a shared
  // terminal keep the exit point the person started from.
  if (!isImpersonating()) {
    const origToken = getToken('ucs')
    const origUser = getUser('ucs')
    if (origToken) localStorage.setItem('ucs_original_token', origToken)
    if (origUser) localStorage.setItem('ucs_original_user', JSON.stringify(origUser))
  }
  setSession('ucs', token, user)
}

// Restore the pre-impersonation session.
export function exitImpersonation() {
  const t = localStorage.getItem('ucs_original_token')
  const u = localStorage.getItem('ucs_original_user')
  if (t) {
    setSession('ucs', t, u ? JSON.parse(u) : null)
  } else {
    clearSession('ucs')
  }
  localStorage.removeItem('ucs_original_token')
  localStorage.removeItem('ucs_original_user')
}
