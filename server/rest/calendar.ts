import { json } from '../commercial.ts'
import { rest } from './supabase.ts'

export type CalendarEnv = {
  PSICO_SUPABASE_SECRET_KEY?: string
  GOOGLE_CALENDAR_ID?: string
  GOOGLE_CALENDAR_CREDENTIALS?: string
  GOOGLE_CALENDAR_JOB_SECRET?: string
}

type PendingEvent = { booking_id: string; starts_at: string; ends_at: string }
const queue = 'psico_rest_calendar_queue'
const tokenUrl = 'https://oauth2.googleapis.com/token'
const encode = new TextEncoder()
const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

async function hasJobSecret(request: Request, expected: string) {
  const header = request.headers.get('authorization') ?? ''
  if (header.length > 256 || !header.startsWith('Bearer ')) return false
  const [actual, target] = await Promise.all([header.slice(7), expected].map(value =>
    crypto.subtle.digest('SHA-256', encode.encode(value))))
  const targetBytes = new Uint8Array(target)
  return new Uint8Array(actual).reduce((difference, byte, i) => difference | (byte ^ targetBytes[i]), 0) === 0
}

async function googleAccessToken(rawCredentials: string) {
  const credentials = JSON.parse(rawCredentials)
  if (credentials.type !== 'service_account' || typeof credentials.client_email !== 'string' ||
      typeof credentials.private_key !== 'string') throw new Error('calendar_credentials_invalid')
  const pem = credentials.private_key.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, '')
  const keyData = Uint8Array.from(atob(pem), char => char.charCodeAt(0))
  const key = await crypto.subtle.importKey('pkcs8', keyData, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign'])
  const now = Math.floor(Date.now() / 1000)
  const claims = { iss: credentials.client_email, scope: 'https://www.googleapis.com/auth/calendar.events',
    aud: tokenUrl, iat: now, exp: now + 3600 }
  const unsigned = [{ alg: 'RS256', typ: 'JWT' }, claims].map(value => b64url(encode.encode(JSON.stringify(value)))).join('.')
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, encode.encode(unsigned))
  const response = await fetch(tokenUrl, { method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(8000),
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: unsigned + '.' + b64url(new Uint8Array(signature)) }) })
  if (!response.ok) throw new Error('calendar_token_failed')
  const { access_token } = await response.json()
  if (typeof access_token !== 'string' || !access_token) throw new Error('calendar_token_failed')
  return access_token as string
}

async function createCalendarEvent(calendarId: string, token: string, row: PendingEvent) {
  const endpoint = 'https://www.googleapis.com/calendar/v3/calendars/' + encodeURIComponent(calendarId) + '/events'
  // Google permits lowercase base32hex characters. A UUID without hyphens fits.
  const id = row.booking_id.replace(/-/g, '').toLowerCase()
  const headers = { Authorization: 'Bearer ' + token }
  const response = await fetch(endpoint + '?sendUpdates=none', {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, redirect: 'manual',
    signal: AbortSignal.timeout(8000),
    body: JSON.stringify({ id, summary: 'Cita reservada',
      start: { dateTime: row.starts_at, timeZone: 'America/Lima' },
      end: { dateTime: row.ends_at, timeZone: 'America/Lima' },
      extendedProperties: { private: { psicoBooking: row.booking_id } },
    }),
  })
  if (response.ok) return true
  if (response.status !== 409) return false
  const existing = await fetch(endpoint + '/' + id, { headers, redirect: 'manual', signal: AbortSignal.timeout(8000) })
  if (!existing.ok) return false
  const event = await existing.json()
  return event.status !== 'cancelled' && event.extendedProperties?.private?.psicoBooking === row.booking_id
}

export async function calendarSync(request: Request, env: CalendarEnv) {
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405, { Allow: 'POST' })
  const secret = env.GOOGLE_CALENDAR_JOB_SECRET
  if (!secret || secret.length < 32 || !await hasJobSecret(request, secret)) return json({ error: 'not_found' }, 404)
  const key = env.PSICO_SUPABASE_SECRET_KEY
  const calendarId = env.GOOGLE_CALENDAR_ID
  const credentials = env.GOOGLE_CALENDAR_CREDENTIALS
  if (!key || !calendarId || !credentials) return json({ error: 'calendar_unavailable' }, 503)

  try {
    const rows = await rest<PendingEvent[]>(key, 'rpc/psico_rest_claim_calendar_events', { method: 'POST', body: {} })
    if (!rows.length) return json({ synced: 0, retrying: 0 })
    const token = await googleAccessToken(credentials)
    let synced = 0
    for (const row of rows) {
      const success = await createCalendarEvent(calendarId, token, row).catch(() => false)
      if (!success) continue
      await rest(key, queue, {
        method: 'PATCH', query: { booking_id: 'eq.' + row.booking_id, synced_at: 'is.null' },
        body: { synced_at: new Date().toISOString() },
      })
      synced++
    }
    return json({ synced, retrying: rows.length - synced })
  } catch {
    return json({ error: 'calendar_unavailable' }, 503)
  }
}
