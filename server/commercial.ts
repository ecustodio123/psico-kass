import type { HoldRequest } from '../shared/commercial.ts'
import type { CommercialRepository } from './repository.ts'

export const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const serviceId = /^[a-z0-9-]{1,64}$/
const dateKey = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/
const timeKey = /^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/
const prefix = '/api/commercial'
export const maxBodyBytes = 2048

export function json(value: unknown, status = 200, headers: Record<string, string> = {}) {
  return Response.json(value, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers } })
}

interface Session {
  subject: (request: Request) => string | null | Promise<string | null>
  publicBuyer?: (request: Request) => boolean | Promise<boolean>
  bootstrap?: (request: Request) => Response | Promise<Response>
}

function validDate(date: string) {
  if (!dateKey.test(date)) return false
  const instant = new Date(`${date}T00:00:00Z`)
  return Number.isFinite(+instant) && instant.toISOString().slice(0, 10) === date && date >= '0001-01-01'
}

async function parseHold(request: Request): Promise<HoldRequest | null> {
  const reader = request.body?.getReader()
  if (!reader) return null
  const bytes = new Uint8Array(maxBodyBytes)
  let size = 0
  try {
    for (;;) {
      const next = await reader.read()
      if (next.done) break
      if (size + next.value.length > bytes.length) {
        await reader.cancel()
        return null
      }
      bytes.set(next.value, size)
      size += next.value.length
    }
    const input: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, size)))
    if (!input || typeof input !== 'object' || Array.isArray(input)) return null
    const values = input as Record<string, unknown>
    const { serviceId: service, professionalId, date, time } = values
    if (Object.keys(values).length !== 4 || typeof service !== 'string' || !serviceId.test(service)
      || typeof professionalId !== 'string' || !uuid.test(professionalId)
      || typeof date !== 'string' || !validDate(date) || typeof time !== 'string' || !timeKey.test(time)) return null
    return { serviceId: service, professionalId: professionalId.toLowerCase(), date, time }
  } catch {
    return null
  } finally {
    reader.releaseLock()
  }
}

const expectedErrors: Record<string, number> = {
  invalid_request: 400,
  catalog_not_found: 404,
  slot_unavailable: 409,
  idempotency_conflict: 409,
  booking_not_cancellable: 409,
  active_hold_exists: 409,
  booking_rate_limited: 429,
}

/** Fetch-compatible handler. The runtime supplies and validates the session. */
export function commercialHandler(repository: CommercialRepository, session: Session) {
  return async (request: Request): Promise<Response> => {
    const url = new URL(request.url)
    const path = url.pathname.slice(prefix.length)
    const method = request.method
    if (!url.pathname.startsWith(prefix + '/')) return json({ error: 'not_found' }, 404)

    const subject = await session.subject(request)
    if (path === '/session' && method === 'GET') {
      if (subject) return json({ active: true })
      return session.bootstrap?.(request) ?? json({ error: 'authentication_required' }, 401)
    }
    if (!subject) return json({ error: 'authentication_required' }, 401)
    const bookingRoute = path.match(/^\/bookings\/([^/]+)(\/cancel)?$/)

    try {
      if (method === 'GET' && (path === '/services' || path === '/professionals')) {
        const catalog = await repository.catalog()
        return json(path === '/services' ? catalog.services : catalog.professionals)
      }
      if (method === 'GET' && path === '/availability') {
        const service = url.searchParams.get('serviceId') ?? ''
        const professional = url.searchParams.get('professionalId') ?? ''
        if (!serviceId.test(service) || !uuid.test(professional)) return json({ error: 'invalid_request' }, 400)
        const result = await repository.availability(service, professional)
        return result ? json(result) : json({ error: 'catalog_not_found' }, 404)
      }
      if (path === '/bookings' && method === 'GET') return json(await repository.booking(subject))
      if (path === '/bookings' && method === 'POST') {
        if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
          return json({ error: 'invalid_content_type' }, 415)
        }
        const key = request.headers.get('idempotency-key') ?? ''
        const input = uuid.test(key) ? await parseHold(request) : null
        if (!input) return json({ error: 'invalid_request' }, 400)
        return json(await repository.create(subject, key, input, await session.publicBuyer?.(request)))
      }
      if (bookingRoute) {
        const [, id, cancel] = bookingRoute
        if (!uuid.test(id)) return json({ error: 'invalid_request' }, 400)
        if ((method === 'GET' && !cancel) || (method === 'POST' && cancel)) {
          if (cancel && request.body) return json({ error: 'invalid_request' }, 400)
          const result = cancel ? await repository.cancel(subject, id) : await repository.booking(subject, id)
          return result ? json(result) : json({ error: 'booking_not_found' }, 404)
        }
      }
      return json({ error: 'not_found' }, 404)
    } catch (error) {
      const code = error instanceof Error ? error.message : ''
      return Object.hasOwn(expectedErrors, code) ? json({ error: code }, expectedErrors[code]) : json({ error: 'unavailable' }, 503)
    }
  }
}
