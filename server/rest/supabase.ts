import { json, maxBodyBytes } from '../commercial.ts'

export const project = 'https://gazyuzfdmzckxpatuxcq.supabase.co'
export type RestEnv = {
  PSICO_SUPABASE_PUBLISHABLE_KEY?: string
  PSICO_SUPABASE_SECRET_KEY?: string
  CHECKOUT_ORIGIN?: string
  CULQI_ENVIRONMENT?: string
  CULQI_PUBLIC_KEY?: string
  CULQI_SECRET_KEY?: string
  PSICO_LIVE_CARD_CHARGES?: string
}
export const tables = {
  admins: 'psico_rest_admins', services: 'psico_rest_services', weekly: 'psico_rest_weekly',
  exceptions: 'psico_rest_exceptions', bookings: 'psico_rest_bookings',
}

export class HttpError extends Error {
  constructor(readonly code: string, readonly status = 400, readonly databaseCode?: string) { super(code) }
}

export async function rest<T>(key: string, path: string, options: {
  method?: string; token?: string; query?: Record<string, string>; body?: object; representation?: boolean
} = {}): Promise<T> {
  const url = new URL(project + '/rest/v1/' + path)
  for (const [name, value] of Object.entries(options.query ?? {})) url.searchParams.append(name, value)
  const bearer = options.token ?? (key.startsWith('eyJ') ? key : undefined)
  const response = await fetch(url, {
    method: options.method ?? 'GET', redirect: 'manual', signal: AbortSignal.timeout(8000),
    headers: {
      apikey: key, ...(bearer ? { Authorization: 'Bearer ' + bearer } : {}),
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.representation ? { Prefer: 'return=representation' } : {}),
    },
    ...(options.body ? { body: JSON.stringify(options.body) } : {}),
  })
  if (!response.ok) {
    const failure = await response.json().catch(() => ({}))
    const message = failure.message
    if (response.status === 401) throw new HttpError('authentication_required', 401)
    if (response.status === 403) {
      if (failure.code === '42501' && message !== 'admin_required') throw new HttpError('unavailable', 503, failure.code)
      throw new HttpError('admin_required', 403)
    }
    if (['23P01','23505'].includes(failure.code) || message === 'overlap') throw new HttpError('overlap', 409)
    if (['slot_unavailable','idempotency_conflict','active_hold_exists'].includes(message)) throw new HttpError(message, 409)
    if (message === 'booking_rate_limited') throw new HttpError(message, 429)
    if (['22007','22008','22P02','23502','23503','23514'].includes(failure.code) || message === 'invalid_request') throw new HttpError('invalid_request')
    throw new HttpError('unavailable', 503, failure.code)
  }
  if (response.status === 204 || response.headers.get('content-length') === '0') return undefined as T
  return response.json()
}

export async function body(request: Request, limit = maxBodyBytes): Promise<Record<string, unknown>> {
  if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') throw new HttpError('invalid_request', 415)
  const reader = request.body?.getReader()
  if (!reader) throw new HttpError('invalid_request')
  const bytes = new Uint8Array(limit)
  let size = 0
  try {
    for (;;) {
      const next = await reader.read()
      if (next.done) break
      if (next.value.length + size > bytes.length) {
        await reader.cancel()
        throw new HttpError('invalid_request', 413)
      }
      bytes.set(next.value, size)
      size += next.value.length
    }
    const value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, size)))
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new HttpError('invalid_request')
    return value
  } catch (error) {
    if (error instanceof HttpError) throw error
    throw new HttpError('invalid_request')
  } finally {
    reader.releaseLock()
  }
}

export async function respond(request: Request, handle: () => Promise<Response>) {
  const origin = request.headers.get('origin')
  if ((origin && origin !== new URL(request.url).origin) || (request.method !== 'GET' && !origin)) {
    return json({ error: 'origin_denied' }, 403)
  }
  try {
    return await handle()
  } catch (error) {
    if (error instanceof HttpError) return json({ error: error.code }, error.status)
    return json({ error: 'unavailable' }, 503)
  }
}

export function isLocal(request: Request) {
  const url = new URL(request.url)
  return url.protocol === 'http:' && url.hostname === '127.0.0.1'
}
