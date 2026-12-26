import { downloadMaterial, listMaterials } from './materials.ts'
import { TZDate } from '@date-fns/tz'
import type { AdminService, AvailabilityException, WeeklyInterval } from '../../shared/admin/types.ts'
import type { CommercialBooking, CommercialService } from '../../shared/commercial.ts'
import { calendarDate, generateSlots, horizonEnd, offsetDay, todayInZone } from '../../src/booking/availability.ts'
import { validateContact } from '../../src/booking/state.ts'
import type { Contact } from '../../src/booking/types.ts'
import { json, uuid } from '../commercial.ts'
import { body, HttpError, isLocal, respond, rest, tables, type RestEnv } from './supabase.ts'

import { checkoutEnvironment, liteCheckout, syncLitePayment } from './lite.ts'

export const professional = { id: 'aaff4c17-7aa1-455e-81e5-cd4df1b016ac', name: 'Kassandra Carrera', timezone: 'America/Lima' }
const datePattern = /^\d{4}-\d{2}-\d{2}$/
const timePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/
const servicePattern = /^[a-z0-9-]{1,64}$/
const buyerAge = 7 * 86400
const bookingSelect = 'id,service_id,service_name,amount_minor,duration_minutes,buffer_minutes,starts_at,ends_at,expires_at,status'

type BookingRow = {
  id: string; service_id: string; service_name: string; amount_minor: number
  duration_minutes: number; buffer_minutes: number; starts_at: string; ends_at: string; expires_at: string
  status: 'held' | 'expired' | 'cancelled' | 'payment_pending' | 'confirmed'
}
type BusyRow = Pick<BookingRow, 'starts_at' | 'status' | 'expires_at'> & { busy_until: string }

export function validDay(value: unknown): value is string {
  if (typeof value !== 'string' || !datePattern.test(value)) return false
  const day = new Date(value + 'T00:00:00Z')
  return Number.isFinite(+day) && day.toISOString().slice(0, 10) === value
}
export function localTime(instant: string) {
  const date = new TZDate(instant, professional.timezone)
  return [date.getHours(), date.getMinutes()].map(value => String(value).padStart(2, '0')).join(':')
}
const midnight = (day: string) => day + 'T00:00:00-05:00'

function serviceView(row: AdminService): CommercialService {
  return { id: row.id, name: row.name, professionalId: professional.id, currency: 'PEN', modality: 'Online',
    priceMinor: row.price_minor, duration: row.duration_minutes, buffer: row.buffer_minutes }
}

function bookingView(row: BookingRow): CommercialBooking {
  const now = new Date()
  return {
    id: row.id, reference: row.id, version: 1,
    status: row.status === 'payment_pending' ? 'held' : row.status === 'held' && Date.parse(row.expires_at) <= +now ? 'expired' : row.status,
    financialBlocked: row.status === 'payment_pending', confirmationReference: row.status === 'confirmed' ? row.id : null,
    refundStatus: null, serverNow: now.toISOString(), expiresAt: row.expires_at, startsAt: row.starts_at, endsAt: row.ends_at,
    date: todayInZone(new Date(row.starts_at)), time: localTime(row.starts_at), timezone: professional.timezone,
    serviceId: row.service_id, serviceName: row.service_name, professionalId: professional.id, professionalName: professional.name,
    amountMinor: row.amount_minor, currency: 'PEN', duration: row.duration_minutes, buffer: row.buffer_minutes, modality: 'Online',
  }
}

function owner(request: Request) {
  const name = isLocal(request) ? 'psico-rest-buyer-local' : '__Host-psico-rest-buyer'
  const value = request.headers.get('cookie')?.split(';').map(part => part.trim())
    .find(part => part.startsWith(name + '='))?.slice(name.length + 1)
  return {
    id: value && uuid.test(value) ? value : undefined,
    cookie: () => name + '=' + crypto.randomUUID() + '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' + buyerAge +
      (isLocal(request) ? '' : '; Secure'),
  }
}

function holdInput(input: Record<string, unknown>) {
  const { serviceId, professionalId, date, time, contact } = input
  if (typeof serviceId !== 'string' || !servicePattern.test(serviceId) || professionalId !== professional.id ||
    !validDay(date) || typeof time !== 'string' || !timePattern.test(time) || !contact || typeof contact !== 'object') {
    throw new HttpError('invalid_request')
  }
  const values = contact as Partial<Contact>
  if (typeof values.name !== 'string' || values.name.length > 120 ||
    typeof values.email !== 'string' || values.email.length > 120 ||
    typeof values.phone !== 'string' || values.phone.length > 25 ||
    !['adult','guardian'].includes(values.audience ?? '') || values.accepted !== true ||
    Object.keys(validateContact(values as Contact)).length) throw new HttpError('invalid_request')
  return {
    p_service: serviceId, p_day: date, p_time: time, p_name: values.name.trim(), p_email: values.email.trim(),
    p_phone: values.phone.trim(), p_audience: values.audience,
  }
}

export async function readWeeklyAvailability(key: string, token?: string, scope?: string) {
  const query = { select: 'id,weekday,opens,closes', order: 'weekday,opens' }
  try {
    const weekly = await rest<WeeklyInterval[]>(key, tables.weekly, {
      token, query: { ...query, select: query.select + ',service_id', ...(scope ? { or: scope } : {}) },
    })
    return { weekly, serviceAvailability: true }
  } catch (error) {
    if (!(error instanceof HttpError) || error.databaseCode !== '42703') throw error
    const weekly = await rest<WeeklyInterval[]>(key, tables.weekly, { token, query })
    return { weekly, serviceAvailability: false }
  }
}

async function availability(key: string, service: CommercialService) {
  const now = new Date()
  const today = todayInZone(now)
  const end = horizonEnd(today)
  const scope = `(service_id.is.null,service_id.eq.${service.id})`
  const { weekly, serviceAvailability } = await readWeeklyAvailability(key, undefined, scope)
  const [exceptions, busy] = await Promise.all([
    rest<AvailabilityException[]>(key, tables.exceptions, {
      query: { select: 'day,opens,closes', ...(serviceAvailability ? { or: scope } : {}), and: `(day.gte.${today},day.lte.${end})` },
    }),
    rest<BusyRow[]>(key, tables.bookings, { query: {
      select: 'starts_at,busy_until,status,expires_at', and: `(starts_at.gte.${midnight(offsetDay(today, -1))},starts_at.lt.${midnight(offsetDay(end, 1))})`,
      or: `(status.in.(confirmed,payment_pending),and(status.eq.held,expires_at.gt.${now.toISOString()}))`,
    } }),
  ])
  const serviceWeekly = weekly.filter(row => row.service_id === service.id)
  const windows = serviceWeekly.length ? serviceWeekly : weekly.filter(row => row.service_id == null)
  const slots = []
  for (let day = today; day <= end; day = offsetDay(day, 1)) {
    const weekday = calendarDate(day).getDay() || 7
    const window = (row: { opens: string; closes: string }) => ({ start: row.opens.slice(0, 5), end: row.closes.slice(0, 5) })
    const occupied = busy.filter(row =>
      Date.parse(row.starts_at) < Date.parse(midnight(offsetDay(day, 1))) &&
      Date.parse(row.busy_until) > Date.parse(midnight(day))
    ).map(row => ({
      date: day, time: todayInZone(new Date(row.starts_at)) === day ? localTime(row.starts_at) : '00:00',
      end: todayInZone(new Date(row.busy_until)) === day ? localTime(row.busy_until) : '24:00',
      status: 'occupied' as const,
    }))
    slots.push(...generateSlots({ day, now, sessionStart: today, occupied,
      service: { ...service, price: service.priceMinor / 100, active: true },
      schedule: { windows: windows.filter(row => row.weekday === weekday).map(window),
        blocked: exceptions.filter(row => row.day === day).map(window) },
    }))
  }
  return { today, end, slots, timezone: professional.timezone }
}

export function commercialRest(request: Request, env: RestEnv) {
  return respond(request, async () => {
    const bookingResponse = (row: BookingRow) => json({ ...bookingView(row), checkoutEnvironment: checkoutEnvironment(env) })
    const key = env.PSICO_SUPABASE_SECRET_KEY
    if (!key) throw new HttpError('unavailable', 503)
    const url = new URL(request.url)
    const path = url.pathname.slice('/api/commercial'.length)
    const method = request.method
    if (method === 'GET' && path === '/materiales') return listMaterials(key)
    const material = path.match(/^\/materiales\/([^/]+)$/)
    if (method === 'GET' && material) return downloadMaterial(key, material[1])
    const buyer = owner(request)
    if (method === 'POST' && path === '/guest') {
      return json({ role: 'buyer', checkoutEnvironment: checkoutEnvironment(env) }, 200, buyer.id ? {} : { 'Set-Cookie': buyer.cookie() })
    }
    if (method === 'GET' && path === '/professionals') return json([professional])
    if (method === 'GET' && path === '/services') {
      return json((await rest<AdminService[]>(key, tables.services, {
        query: { active: 'eq.true', order: 'name,id', select: 'id,name,price_minor,duration_minutes,buffer_minutes' },
      })).map(serviceView))
    }
    if (method === 'GET' && path === '/availability') {
      const id = url.searchParams.get('serviceId') ?? ''
      if (!servicePattern.test(id) || url.searchParams.get('professionalId') !== professional.id) throw new HttpError('invalid_request')
      const [row] = await rest<AdminService[]>(key, tables.services, { query: { active: 'eq.true', id: 'eq.' + id } })
      return row ? json(await availability(key, serviceView(row))) : json({ error: 'catalog_not_found' }, 404)
    }
    const payment = path.match(/^\/bookings\/([^/]+)\/checkout$/)
    if (payment && uuid.test(payment[1])) {
      if (!buyer.id) throw new HttpError('authentication_required', 401)
      return liteCheckout(request, env, buyer.id, payment[1])
    }
    const route = path.match(/^\/bookings\/([^/]+)(\/cancel)?$/)
    if (path !== '/bookings' && !route) throw new HttpError('not_found', 404)
    if (!buyer.id) throw new HttpError('authentication_required', 401)
    const query = { buyer_id: 'eq.' + buyer.id, select: bookingSelect }
    if (method === 'POST' && path === '/bookings') {
      const idempotencyKey = request.headers.get('idempotency-key') ?? ''
      if (!uuid.test(idempotencyKey)) throw new HttpError('invalid_request')
      const input = holdInput(await body(request))
      const id = await rest<string>(key, 'rpc/psico_rest_hold', {
        method: 'POST', body: { p_buyer: buyer.id, p_key: idempotencyKey, ...input },
      })
      const [row] = await rest<BookingRow[]>(key, tables.bookings, { query: { ...query, id: 'eq.' + id } })
      return bookingResponse(row)
    }
    if (method === 'GET' && path === '/bookings') {
      const [row] = await rest<BookingRow[]>(key, tables.bookings, {
        query: { ...query, order: 'created_at.desc', limit: '1' },
      })
      return row ? bookingResponse({ ...row, status: await syncLitePayment(request, env, row) }) : json(null)
    }
    if (!route || !uuid.test(route[1])) throw new HttpError('not_found', 404)
    const [, id, cancel] = route
    const byId = { ...query, id: 'eq.' + id }
    if (method === 'POST' && cancel) {
      const [row] = await rest<BookingRow[]>(key, tables.bookings, {
        method: 'PATCH', query: { ...byId, status: 'eq.held', expires_at: 'gt.' + new Date().toISOString() },
        body: { status: 'cancelled' }, representation: true,
      })
      if (!row) throw new HttpError('booking_not_cancellable', 409)
      return bookingResponse(row)
    }
    if (method === 'GET' && !cancel) {
      const [row] = await rest<BookingRow[]>(key, tables.bookings, { query: byId })
      if (row) return bookingResponse({ ...row, status: await syncLitePayment(request, env, row) })
    }
    throw new HttpError('booking_not_found', 404)
  })
}
