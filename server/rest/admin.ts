import { adminComplaints } from './complaints.ts'
import { site } from '../../src/config/site.ts'
import { listMaterials, uploadMaterial } from './materials.ts'
import type { AdminBooking, AdminService, AvailabilityException } from '../../shared/admin/types.ts'
import { todayInZone } from '../../src/booking/availability.ts'
import { adminAuth } from '../admin/auth.ts'
import { json, uuid } from '../commercial.ts'
import { localTime, readWeeklyAvailability, validDay } from './agenda.ts'
import { body, HttpError, isLocal, project, respond, rest, tables, type RestEnv } from './supabase.ts'

const account = { name: `Administración ${site.brand.name}` }
const time = /^(?:[01]\d|2[0-3]):[0-5]\d$/
const confirmedSelect = 'id,service_name,amount_minor,duration_minutes,buffer_minutes,starts_at,ends_at,payment_verified_at'

function text(value: unknown, max: number) {
  if (typeof value !== 'string' || value.length > max) throw new HttpError('invalid_request')
  return value.trim()
}
function availabilityService(value: unknown) {
  if (value === undefined || value === null || value === '') return null
  if (typeof value !== 'string' || !/^[a-z0-9-]{1,64}$/.test(value)) throw new HttpError('invalid_request')
  return value
}
function integer(value: unknown, min: number, max: number) {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) throw new HttpError('invalid_request')
  return value
}
function interval(value: { opens?: unknown; closes?: unknown }) {
  const opens = text(value?.opens, 5)
  const closes = text(value?.closes, 5)
  if (!time.test(opens) || (!time.test(closes) && closes !== '24:00') || closes <= opens) throw new HttpError('invalid_request')
  return { opens, closes }
}
type ConfirmedRow = Omit<AdminBooking, 'reference' | 'code' | 'method' | 'environment' | 'payment_at'> & { payment_verified_at: string }
function booking({ payment_verified_at, ...row }: ConfirmedRow, method: AdminBooking['method'] = null,
  environment: AdminBooking['environment'] = null): AdminBooking {
  return { ...row, reference: row.id, code: row.id.slice(0, 8).toUpperCase(),
    method, environment, payment_at: payment_verified_at }
}

export function adminRest(request: Request, env: RestEnv) {
  return respond(request, async () => {
    const key = env.PSICO_SUPABASE_PUBLISHABLE_KEY ?? ''
    if (!key) throw new HttpError('unavailable', 503)
    const url = new URL(request.url)
    const resource = url.pathname.slice('/api/admin/'.length)
    const method = request.method
    const auth = adminAuth(project + '/auth/v1', key, isLocal(request))
    async function authorize(token: string) {
      if (!token || token.length > 3500 || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token)) throw new HttpError('authentication_required', 401)
      const rows = await rest<{ user_id: string }[]>(key, tables.admins, { token, query: {
        select: 'user_id', limit: '1',
      } })
      if (!rows.length) throw new HttpError('admin_required', 403)
    }
    if (resource === 'login' && method === 'POST') {
      const input = await body(request)
      const email = text(input.email, 254)
      if (typeof input.password !== 'string' || !input.password || input.password.length > 512) throw new HttpError('invalid_request')
      const result = await auth.login(email, input.password)
      if ('error' in result) return json({ error: result.error }, result.status)
      await authorize(result.token)
      return json(account, 200, { 'Set-Cookie': auth.cookie(result.token, result.age) })
    }
    if (resource === 'logout' && method === 'POST') return auth.logout(request)
    const token = auth.tokenFrom(request)
    await authorize(token)
    if (resource === 'reclamaciones' || resource.startsWith('reclamaciones/')) {
      return adminComplaints(request, key, token, resource)
    }
    if (resource === 'materiales' && (method === 'GET' || method === 'POST')) {
      const serviceKey = env.PSICO_SUPABASE_SECRET_KEY
      if (!serviceKey) throw new HttpError('unavailable', 503)
      return method === 'GET' ? listMaterials(serviceKey) : uploadMaterial(request, serviceKey)
    }
    if (method === 'GET') {
      if (resource === 'session') return json(account)
      if (resource === 'payments') {
        const rows = await rest<ConfirmedRow[]>(key, tables.bookings, { token, query: {
          select: confirmedSelect, status: 'eq.confirmed', order: 'payment_verified_at.desc,id',
        } })
        const serviceKey = env.PSICO_SUPABASE_SECRET_KEY
        if (!serviceKey) throw new HttpError('unavailable', 503)
        const payments: AdminBooking[] = []
        for (let offset = 0; offset < rows.length; offset += 100) {
          const batch = rows.slice(offset, offset + 100)
          const evidence = await rest<{ id: string; reference: string; amount_minor: number; method: 'card' | 'yape'; environment: 'live' | 'test' }[]>(
            serviceKey, 'kafka_pay_lite_payments', { query: {
              select: 'id,reference,amount_minor,method,environment', id: `in.(${batch.map(row => row.id).join(',')})`,
              status: 'eq.paid', currency: 'eq.PEN',
            } },
          )
          const byId = new Map(evidence.map(payment => [payment.id, payment]))
          for (const row of batch) {
            const payment = byId.get(row.id)
            if (payment?.reference === row.id && payment.amount_minor === row.amount_minor) {
              const environment = payment.environment === 'live' ? 'LIVE' : 'DEVS'
              payments.push(booking(row, payment.method, environment))
            }
          }
        }
        return json(payments)
      }
      if (resource === 'services') return json(await rest(key, tables.services, { token, query: { order: 'name,id' } }))
      if (resource === 'home' || resource === 'bookings') {
        const today = todayInZone()
        const day = (resource === 'home' ? today : url.searchParams.get('day')) || ''
        if (day && !validDay(day)) throw new HttpError('invalid_request')
        const search = url.searchParams.get('search')?.trim().toLowerCase()
        if (search && !/^[0-9a-f-]{1,36}$/.test(search)) return json([])
        const rows = await rest<ConfirmedRow[]>(key, tables.bookings, { token, query: {
          select: confirmedSelect, status: 'eq.confirmed', order: 'starts_at,id',
          ...(day ? { starts_at: 'gte.' + day + 'T00:00:00-05:00' } : {}),
        } })
        if (resource === 'bookings') return json(rows.filter(row =>
          (!day || todayInZone(new Date(row.starts_at)) === day) && (!search || row.id.startsWith(search))).map(row => booking(row)))
        const upcoming = rows.filter(row => Date.parse(row.starts_at) >= Date.now())
        return json({ counts: { today: rows.filter(row => todayInZone(new Date(row.starts_at)) === today).length, upcoming: upcoming.length },
          upcoming: upcoming.slice(0, 8).map(row => booking(row)) })
      }
      if (resource === 'availability') {
        const { weekly, serviceAvailability } = await readWeeklyAvailability(key, token)
        const [services, exceptions, bookings] = await Promise.all([
          serviceAvailability
            ? rest<Pick<AdminService, 'id' | 'name'>[]>(key, tables.services, { token, query: { select: 'id,name', order: 'name,id' } })
            : [],
          rest<AvailabilityException[]>(key, tables.exceptions, { token, query: { order: 'day,opens' } }),
          rest<{ starts_at: string; ends_at: string; service_id?: string }[]>(key, tables.bookings, { token, query: {
            status: 'eq.confirmed', starts_at: 'gte.' + todayInZone() + 'T00:00:00-05:00', select: serviceAvailability ? 'starts_at,ends_at,service_id' : 'starts_at,ends_at',
          } }),
        ])
        return json({
          services, serviceAvailability,
          weekly: weekly.map(row => ({ ...row, opens: row.opens.slice(0, 5), closes: row.closes.slice(0, 5) })),
          exceptions: exceptions.map(row => ({ ...row, opens: row.opens.slice(0, 5), closes: row.closes.slice(0, 5),
            affected: bookings.filter(visit => (!row.service_id || row.service_id === visit.service_id) &&
              todayInZone(new Date(visit.starts_at)) === row.day &&
              localTime(visit.starts_at) < row.closes.slice(0, 5) &&
              (todayInZone(new Date(visit.ends_at)) > row.day || localTime(visit.ends_at) > row.opens.slice(0, 5))).length,
          })),
        })
      }
    }
    if (method === 'POST' && ['services','weekly','exceptions'].includes(resource)) {
      const input = await body(request)
      if (resource === 'weekly') {
        if (!Array.isArray(input.intervals) || input.intervals.length > 8) throw new HttpError('invalid_request')
        const serviceId = availabilityService(input.service_id)
        await rest(key, 'rpc/psico_rest_save_weekly', { method: 'POST', token,
          body: { p_day: integer(input.weekday, 1, 7), p_intervals: input.intervals.map(interval),
            ...(serviceId ? { p_service: serviceId } : {}) } })
      } else if (resource === 'services') {
        const id = input.id
        if (id !== undefined && (typeof id !== 'string' || !/^[a-z0-9-]{1,64}$/.test(id))) throw new HttpError('invalid_request')
        if (typeof input.active !== 'boolean') throw new HttpError('invalid_request')
        const name = text(input.name, 120)
        if (!name) throw new HttpError('invalid_request')
        const changed = await rest<AdminService[]>(key, tables.services, {
          method: id ? 'PATCH' : 'POST', token, query: id ? { id: 'eq.' + id } : {}, representation: true,
          body: { name, description: text(input.description, 300), active: input.active,
            price_minor: integer(input.price_minor, 1, 999999), duration_minutes: integer(input.duration_minutes, 5, 480),
            buffer_minutes: integer(input.buffer_minutes, 0, 180) },
        })
        if (!changed.length) throw new HttpError('not_found', 404)
      } else {
        const id = input.id
        if (id !== undefined && (typeof id !== 'string' || !uuid.test(id))) throw new HttpError('invalid_request')
        if (!validDay(input.day)) throw new HttpError('invalid_request')
        const range = input.fullDay === true ? { opens: '00:00', closes: '24:00' } : interval(input)
        const changed = await rest<AvailabilityException[]>(key, tables.exceptions, {
          method: id ? 'PATCH' : 'POST', token, query: id ? { id: 'eq.' + id } : {}, representation: true,
          body: { ...range, day: input.day, reason: text(input.reason, 160),
            ...(input.service_id !== undefined ? { service_id: availabilityService(input.service_id) } : {}) },
        })
        if (!changed.length) throw new HttpError('not_found', 404)
      }
      return json({ saved: true })
    }
    const exception = resource.match(/^exceptions\/([^/]+)$/)
    if (method === 'DELETE' && exception && uuid.test(exception[1])) {
      await rest(key, tables.exceptions, { method: 'DELETE', token, query: { id: 'eq.' + exception[1] } })
      return json({ saved: true })
    }
    throw new HttpError('not_found', 404)
  })
}
