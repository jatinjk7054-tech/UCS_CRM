import { api } from './auth'

// Social Panel → WhatsApp Employee Report. The server enforces that only the
// flagged Digital Head can read this endpoint.
const call = (path, opts) => api(path, { _prefix: 'ucs', ...opts })

export const fetchSocialWhatsAppEmployeeReport = (params = {}) => {
  const qs = new URLSearchParams(
    Object.entries(params).filter(([, value]) => value != null && value !== ''),
  ).toString()
  return call(`/social/reports/whatsapp-employees${qs ? `?${qs}` : ''}`)
}

export const fetchSocialEmailEmployeeReport = (params = {}) => {
  const qs = new URLSearchParams(
    Object.entries(params).filter(([, value]) => value != null && value !== ''),
  ).toString()
  return call(`/social/reports/email-employees${qs ? `?${qs}` : ''}`)
}
