import { randomUUID } from 'node:crypto'
import type { Sql } from 'postgres'
import type { AdminBooking, AdminService, AvailabilityException, WeeklyInterval } from '../../shared/admin/types.ts'
import { json, uuid } from '../commercial.ts'
import type { adminAuth } from './auth.ts'

type Tx = Sql
type Scope = { installation: string; merchant: string; group: string }
type BookingVisibility = (tx: Tx) => ReturnType<Sql['unsafe']>
const zone = 'America/Lima'
const dayPattern = /^\d{4}-\d{2}-\d{2}$/
const timePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/
const validDay = (day: unknown): day is string => typeof day === 'string' && dayPattern.test(day) &&
  new Date(day + 'T00:00:00Z').toJSON()?.slice(0, 10) === day && !day.startsWith('0000')
const isTime = (value: unknown): value is string => typeof value === 'string' && timePattern.test(value)
const int = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max
const trim = (value: unknown, limit: number) => typeof value === 'string' && value.trim().length <= limit ? value.trim() : null

async function lockProfessional(tx: Tx, id: string) {
  await tx`select pg_advisory_xact_lock(hashtextextended('psico:professional:' || ${id},0))`
}

function scopeMatch(tx: Tx, scope: Scope | undefined) {
  return scope
    ? tx`(b.kafka_installation_id=${scope.installation}::uuid and b.kafka_merchant_id=${scope.merchant}::uuid and b.kafka_group_id=${scope.group}::uuid)`
    : tx`false`
}

function listBookings(tx: Tx, mock: Scope, devs: Scope | undefined, visible: BookingVisibility,
  filters: { search?: string; day?: string | null; status?: string | null; payments?: boolean; upcoming?: boolean }) {
  const state = tx`(case when b.status='held' and a.expires_at<=statement_timestamp() then 'expired' else b.status end)`
  return tx<AdminBooking[]>`
    select b.id,b.reference,upper(left(coalesce(b.confirmation_reference,b.reference)::text,8)) as code,b.service_name,b.amount_minor,b.duration_minutes,b.buffer_minutes,b.attendance,
      ${state} as status,a.starts_at,a.ends_at,
      (${state}='held' and b.checkout_started_at is null and not b.financial_dispatch_blocked) as editable,
      case when b.refund_status is not null then 'refund_' || b.refund_status
        when b.capture_proof_id is not null then 'paid'
        when b.financial_dispatch_blocked then 'review'
        when i.phase='rejected' then 'declined'
        when b.checkout_started_at is not null then 'pending' else 'none' end as payment,
      i.method,case when ${scopeMatch(tx, mock)} then 'MOCK' when ${scopeMatch(tx, devs)} then 'DEVS' end as environment,
      coalesce(b.confirmed_at,i.created_at,b.checkout_started_at) as payment_at
    from psico_kass.bookings b join psico_kass.allocations a on a.booking_id=b.id and a.version=b.current_version
    left join lateral (select method,phase,created_at from psico_kass.payment_intents p where p.booking_id=b.id
      order by (p.attempt_id is not distinct from b.verified_attempt_id and b.verified_attempt_id is not null) desc,
        p.created_at desc limit 1) i on true
    where ${visible(tx)}
      ${filters.search ? tx`and (strpos(b.reference::text,${filters.search.toLowerCase()})>0 or strpos(coalesce(b.confirmation_reference::text,''),${filters.search.toLowerCase()})>0)` : tx``}
      ${filters.day ? tx`and (a.starts_at at time zone ${zone})::date=${filters.day}::date` : tx``}
      ${filters.status ? tx`and ${state}=${filters.status}` : tx``}
      ${filters.payments ? tx`and b.checkout_started_at is not null` : tx``}
      ${filters.upcoming ? tx`and b.status='confirmed' and a.starts_at>=statement_timestamp()` : tx``}
    order by ${filters.upcoming ? tx`a.starts_at asc` : tx`a.starts_at desc`},b.id
    limit ${filters.upcoming ? 8 : 150}
  `
}

async function bookings(tx: Tx, request: Request, path: string, mock: Scope, visible: BookingVisibility, devs?: Scope) {
  const url = new URL(request.url)
  if (request.method === 'GET') {
    if (path === 'home') {
      const [counts] = await tx`
        select count(*) filter (where b.status='confirmed' and (a.starts_at at time zone ${zone})::date
          =(statement_timestamp() at time zone ${zone})::date)::int as today,
          count(*) filter (where b.status='confirmed' and a.starts_at>=statement_timestamp())::int as upcoming,
          count(*) filter (where b.status='held' and a.expires_at>statement_timestamp())::int as pending
        from psico_kass.bookings b join psico_kass.allocations a on a.booking_id=b.id and a.version=b.current_version
        where ${visible(tx)}
      `
      return json({ counts, upcoming: await listBookings(tx, mock, devs, visible, { upcoming: true }) })
    }
    if (path !== 'bookings' && path !== 'payments') return json({ error: 'not_found' }, 404)
    const day = url.searchParams.get('day')
    const status = url.searchParams.get('status')
    const search = url.searchParams.get('search') ?? ''
    if ((day && !validDay(day)) || search.length > 36 || status &&
      !['held', 'expired', 'cancelled', 'confirmed', 'paid_pending_resolution', 'refunded'].includes(status)) {
      return json({ error: 'invalid_request' }, 400)
    }
    return json(await listBookings(tx, mock, devs, visible, { search, day, status, payments: path === 'payments' }))
  }

  const id = path.split('/')[1] ?? ''
  if (request.method !== 'PATCH' || !uuid.test(id)) return json({ error: 'not_found' }, 404)
  const input = await body(request)
  const [existing] = await tx`select b.professional_id from psico_kass.bookings b where b.id=${id}::uuid and ${visible(tx)}`
  if (!existing) return json({ error: 'not_found' }, 404)
  await lockProfessional(tx, existing.professional_id)

  if (input?.action === 'completed' || input?.action === 'no_show') {
    const [row] = await tx`
      update psico_kass.bookings b set attendance=${input.action}
      from psico_kass.allocations a where b.id=${id}::uuid and b.status='confirmed' and ${visible(tx)}
        and a.booking_id=b.id and a.version=b.current_version and a.ends_at<=statement_timestamp()
      returning b.id
    `
    return row ? json({ ok: true }) : json({ error: 'attendance_unavailable' }, 409)
  }
  const [booking] = await tx`
    select b.professional_id,b.duration_minutes,b.buffer_minutes,b.timezone,b.current_version
    from psico_kass.bookings b join psico_kass.allocations a on a.booking_id=b.id and a.version=b.current_version
    where b.id=${id}::uuid and ${visible(tx)} and b.status='held' and b.checkout_started_at is null
      and not b.financial_dispatch_blocked and a.status='held' and a.expires_at>statement_timestamp()
  `
  if (!booking) return json({ error: 'booking_locked' }, 409)
  if (input?.action === 'cancel') {
    await tx`select psico_kass.admin_cancel_unpaid(${id}::uuid)`
    return json({ ok: true })
  }
  if (input?.action !== 'reschedule' || !validDay(input.day) || !isTime(input.time)) {
    return json({ error: 'invalid_request' }, 400)
  }
  await tx`select psico_kass.release_due(${booking.professional_id}::uuid)`
  const [moved] = await tx`
    update psico_kass.allocations a set starts_at=s.starts_at,ends_at=s.ends_at,busy_until=s.busy_until,updated_at=clock_timestamp()
    from psico_kass.schedule_slots(${booking.professional_id}::uuid,statement_timestamp(),${input.day}::date,
      ${booking.duration_minutes},${booking.buffer_minutes},${id}::uuid) s
    where a.booking_id=${id}::uuid and a.version=${booking.current_version} and s.status='available'
      and (s.starts_at at time zone ${booking.timezone})::time=${input.time}::time and s.starts_at>=a.expires_at
    returning a.booking_id
  `
  return moved ? json({ ok: true }) : json({ error: 'slot_unavailable' }, 409)
}

async function services(tx: Tx, request: Request, professional: string) {
  if (request.method === 'GET') return json(await tx<AdminService[]>`
    select id,name,description,price_minor,duration_minutes,buffer_minutes,active from psico_kass.services
    where professional_id=${professional}::uuid order by active desc,name,id
  `)
  if (request.method !== 'POST') return json({ error: 'not_found' }, 404)
  const input = await body(request)
  const name = trim(input?.name, 120)
  const description = trim(input?.description, 300)
  if (!input || !name || description === null || !int(input.price_minor, 1, 999999) ||
    !int(input.duration_minutes, 5, 480) || !int(input.buffer_minutes, 0, 180) ||
    typeof input.active !== 'boolean' || input.id !== undefined &&
    (typeof input.id !== 'string' || !/^[a-z0-9-]{1,64}$/.test(input.id))) return json({ error: 'invalid_request' }, 400)
  if (input.active && input.price_minor !== 6000) return json({ error: 'checkout_price_limit' }, 409)
  await lockProfessional(tx, professional)
  if (typeof input.id === 'string') {
    const [current] = await tx<Pick<AdminService, 'id' | 'active' | 'duration_minutes' | 'buffer_minutes'>[]>`
      select id,active,duration_minutes,buffer_minutes from psico_kass.services
      where id=${input.id} and professional_id=${professional}::uuid
    `
    if (!current) return json({ error: 'not_found' }, 404)
    // Late confirmation still consults the service's schedule with the original duration and buffer.
    if (current.active && !input.active || current.duration_minutes !== input.duration_minutes ||
      current.buffer_minutes !== input.buffer_minutes) {
      const [row] = await tx<{ in_use: boolean }[]>`
        select exists (
          select 1 from psico_kass.bookings b join psico_kass.allocations a on a.booking_id=b.id and a.version=b.current_version
          where b.service_id=${input.id}
            and ((b.status='held' and a.expires_at>statement_timestamp())
              or b.status='paid_pending_resolution'
              or (b.financial_dispatch_blocked and b.status not in ('confirmed','refunded')))
        ) as in_use
      `
      if (row.in_use) return json({ error: 'service_in_use' }, 409)
    }
    const [updated] = await tx`
      update psico_kass.services set name=${name},description=${description},price_minor=${input.price_minor},
        duration_minutes=${input.duration_minutes},buffer_minutes=${input.buffer_minutes},active=${input.active}
      where id=${input.id} and professional_id=${professional}::uuid returning id
    `
    return updated ? json(updated) : json({ error: 'not_found' }, 404)
  }
  const id = 'servicio-' + randomUUID()
  await tx`insert into psico_kass.services(id,professional_id,name,description,price_minor,currency,duration_minutes,buffer_minutes,modality,active)
    values(${id},${professional}::uuid,${name},${description},${input.price_minor},'PEN',${input.duration_minutes},${input.buffer_minutes},'Online',${input.active})`
  return json({ id }, 201)
}

async function availability(tx: Tx, request: Request, path: string, professional: string, visible: BookingVisibility) {
  if (request.method === 'GET' && path === 'availability') {
    const weekly = await tx<WeeklyInterval[]>`
      select id,weekday,left(opens::text,5) as opens,left(closes::text,5) as closes
      from psico_kass.weekly_availability where professional_id=${professional}::uuid order by weekday,opens
    `
    const exceptions = await tx<AvailabilityException[]>`
      select e.id,e.day::text,left(e.opens::text,5) as opens,left(e.closes::text,5) as closes,e.reason,
        (select count(*)::int from psico_kass.bookings b join psico_kass.allocations a
          on a.booking_id=b.id and a.version=b.current_version
          where b.professional_id=e.professional_id and b.status='confirmed' and ${visible(tx)}
            and tstzrange(a.starts_at,a.busy_until,'[)') &&
              tstzrange((e.day+e.opens) at time zone ${zone},(e.day+e.closes) at time zone ${zone},'[)')) as affected
      from psico_kass.availability_exceptions e where e.professional_id=${professional}::uuid order by e.day,e.opens
    `
    return json({ weekly, exceptions })
  }
  if (request.method === 'DELETE' && path.startsWith('exceptions/')) {
    const id = path.split('/')[1]
    if (!uuid.test(id)) return json({ error: 'invalid_request' }, 400)
    await lockProfessional(tx, professional)
    await tx`delete from psico_kass.availability_exceptions where id=${id}::uuid and professional_id=${professional}::uuid`
    return json({ ok: true })
  }
  if (request.method !== 'POST') return json({ error: 'not_found' }, 404)
  const input = await body(request)
  if (path === 'weekly') {
    const weekday = input?.weekday
    const intervals = input?.intervals
    if (!int(weekday, 1, 7) || !Array.isArray(intervals) || intervals.length > 8) return json({ error: 'invalid_request' }, 400)
    if (intervals.some(i => !i || !isTime(i.opens) || !(isTime(i.closes) || i.closes === '24:00') || i.opens >= i.closes)) {
      return json({ error: 'invalid_request' }, 400)
    }
    await lockProfessional(tx, professional)
    await tx`delete from psico_kass.weekly_availability where professional_id=${professional}::uuid and weekday=${weekday}`
    for (const { opens, closes } of intervals as Pick<WeeklyInterval, 'opens' | 'closes'>[]) {
      await tx`insert into psico_kass.weekly_availability(professional_id,weekday,opens,closes)
        values(${professional}::uuid,${weekday},${opens}::time,${closes}::time)`
    }
    return json({ ok: true })
  }
  if (path !== 'exceptions' || !input || !validDay(input.day)) return json({ error: 'invalid_request' }, 400)
  const opens = input.fullDay === true ? '00:00' : input.opens
  const closes = input.fullDay === true ? '24:00' : input.closes
  const reason = trim(input.reason, 160)
  const id = input.id
  if (!isTime(opens) || !(isTime(closes) || closes === '24:00') || opens >= closes || reason === null ||
    (id !== undefined && (typeof id !== 'string' || !uuid.test(id)))) return json({ error: 'invalid_request' }, 400)
  await lockProfessional(tx, professional)
  if (typeof id === 'string') {
    const [row] = await tx`update psico_kass.availability_exceptions set day=${input.day}::date,opens=${opens}::time,
      closes=${closes}::time,reason=${reason} where id=${id}::uuid and professional_id=${professional}::uuid returning id`
    return row ? json(row) : json({ error: 'not_found' }, 404)
  }
  await tx`insert into psico_kass.availability_exceptions(professional_id,day,opens,closes,reason)
    values(${professional}::uuid,${input.day}::date,${opens}::time,${closes}::time,${reason})`
  return json({ ok: true }, 201)
}

async function body(request: Request): Promise<Record<string, unknown> | null> {
  if (request.headers.get('content-type')?.split(';')[0] !== 'application/json') return null
  const value = await request.json().catch(() => null)
  return value && typeof value === 'object' && !Array.isArray(value) ? value : null
}

export function adminApi(sql: Sql, auth: ReturnType<typeof adminAuth>, mock: Scope, devs?: Scope,
  excludedBuyers?: string[]) {
  const visible: BookingVisibility = tx => excludedBuyers
    ? tx`(psico_kass.admin_real_buyer(b.buyer_id,${tx.array(excludedBuyers)}::uuid[])
      and ${scopeMatch(tx, mock)} is not true)`
    : tx`true`
  const validDevs = devs && Object.values(devs).every(id => uuid.test(id)) ? devs : undefined
  function authorized(id: string, run: (tx: Tx, admin: { name: string }) => Promise<Response>) {
    return sql.begin(async transaction => {
      const tx = transaction as unknown as Tx
      await tx`select set_config('psico_kass.admin_subject',${id},true)`
      const [admin] = await tx<{ name: string }[]>`select display_name as name from psico_kass.admin_users`
      return admin ? run(tx, admin) : json({ error: 'admin_required' }, 403)
    })
  }
  return async (request: Request) => {
    const url = new URL(request.url)
    const path = url.pathname.slice('/api/admin/'.length)
    if (request.method !== 'GET' && request.headers.get('origin') !== url.origin) return json({ error: 'origin_denied' }, 403)
    try {
      if (path === 'logout' && request.method === 'POST') return auth.logout(request)
      if (path === 'login' && request.method === 'POST') {
        const input = await body(request)
        const email = trim(input?.email, 254)
        const password = input?.password
        if (!email || !email.includes('@') || typeof password !== 'string' || !password || password.length > 256) {
          return json({ error: 'invalid_request' }, 400)
        }
        const result = await auth.login(email, password)
        if ('error' in result) return json({ error: result.error }, result.status)
        const response = await authorized(result.id, async (_tx, admin) =>
          json(admin, 200, { 'set-cookie': auth.cookie(result.token, result.age) }))
        if (!response.ok) await auth.revoke(result.token)
        return response
      }
      const subject = await auth.subject(request)
      if (!subject) return json({ error: 'authentication_required' }, 401)
      return await authorized(subject, async (tx, admin) => {
        if (path === 'session' && request.method === 'GET') return json(admin)
        if (path === 'home' || path === 'bookings' || path === 'payments' || /^bookings\/[^/]+$/.test(path)) {
          return bookings(tx, request, path, mock, visible, validDevs)
        }
        const [professional] = await tx<{ id: string }[]>`select id from psico_kass.professionals where active order by id limit 1`
        if (!professional) return json({ error: 'unavailable' }, 503)
        if (path === 'services') return services(tx, request, professional.id)
        if (['availability', 'weekly', 'exceptions'].includes(path) || /^exceptions\/[^/]+$/.test(path)) {
          return availability(tx, request, path, professional.id, visible)
        }
        return json({ error: 'not_found' }, 404)
      })
    } catch (error) {
      if (error instanceof Error && 'code' in error) {
        if (error.code === '23P01') return json({ error: 'overlap' }, 409)
        if (error.code === 'P0001' && error.message === 'booking_locked') return json({ error: 'booking_locked' }, 409)
      }
      return json({ error: 'unavailable' }, 503)
    }
  }
}
