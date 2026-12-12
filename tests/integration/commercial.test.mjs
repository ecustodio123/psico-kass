import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { request as httpRequest } from 'node:http'
import test from 'node:test'
import { localAdmin, presenterCode } from '../support/demo.ts'

const port = 43920
const origin = `http://127.0.0.1:${port}`
const base = `${origin}/api/commercial`
const admin = localAdmin()
let backend
async function start() {
  backend = spawn(process.execPath, ['server/local.ts'], {
    env: { ...process.env, PSICO_API_PORT: String(port), NODE_ENV: 'development', PSICO_HOLD_MINUTES: '10' },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  const child = backend
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('El backend no arrancó')), 5000)
    child.once('exit', code => { clearTimeout(timeout); reject(new Error(`Backend terminó: ${code}`)) })
    child.stdout.once('data', () => { clearTimeout(timeout); resolve() })
  })
}
async function stop() {
  if (backend?.exitCode === null) {
    const stopped = once(backend, 'exit')
    backend.kill()
    await stopped
  }
}

async function api(path, cookie, { method = 'GET', data, key, sendOrigin = origin, extraHeaders = {} } = {}) {
  const response = await fetch(base + path, {
    method, headers: {
      ...(cookie ? { cookie } : {}), ...(method !== 'GET' ? { origin: sendOrigin } : {}),
      ...(key ? { 'idempotency-key': key } : {}), ...(data ? { 'content-type': 'application/json' } : {}), ...extraHeaders,
    }, ...(data ? { body: JSON.stringify(data) } : {}),
  })
  assert.equal(response.headers.get('cache-control'), 'no-store')
  return { status: response.status, body: await response.json(), headers: response.headers }
}
async function redeem(invite) {
  const result = await api('/redeem', undefined, { method: 'POST', data: { invite } })
  assert.equal(result.status, 200)
  const cookie = result.headers.get('set-cookie')
  assert.match(cookie, /HttpOnly; SameSite=Strict/)
  return cookie.split(';')[0]
}
async function session(presenter) {
  const issued = await api('/presenter/invites', presenter, { method: 'POST' })
  assert.equal(issued.status, 200)
  return redeem(issued.body.invite)
}
const hold = (cookie, key, data) => api('/bookings', cookie, { method: 'POST', key, data })
const cancel = (cookie, id) => api(`/bookings/${id}/cancel`, cookie, { method: 'POST' })
const addDays = (day, count) => new Date(Date.parse(day + 'T12:00:00Z') + count * 86_400_000).toISOString().slice(0, 10)
const lima = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit' })
const dayOfWeek = day => new Date(day + 'T12:00:00Z').getUTCDay()

function dropResponse(cookie, key, data) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify(data)
    const req = httpRequest(base + '/bookings', {
      method: 'POST', headers: { cookie, origin, 'idempotency-key': key, 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) },
    }, response => {
      response.destroy()
      reject(new Error('Respuesta descartada tras el envío'))
    })
    req.on('error', reject)
    req.end(body)
  })
}

test('contrato comercial HTTP y PostgreSQL real', async t => {
  await start()
  const tracked = []
  try {
    const presenter = await redeem(await presenterCode(admin))
    const buyer = await session(presenter)
    const stranger = await session(presenter)
    assert.equal((await api('/bookings')).status, 401)
    const [service] = (await api('/services', buyer)).body
    const [professional] = (await api('/professionals', buyer)).body
    const query = '/availability?' + new URLSearchParams({ serviceId: service.id, professionalId: professional.id })
    const available = async () => (await api(query, buyer)).body
    const calendar = await available()
    const slot = calendar.slots.find((item, index) => {
      const next = calendar.slots[index + 1]
      return item.status === 'available' && item.date > calendar.today && next?.status === 'available'
        && item.date === next.date && Date.parse(`${next.date}T${next.time}:00-05:00`)
          - Date.parse(`${item.date}T${item.time}:00-05:00`) === 60 * 60_000
    })
    assert.ok(slot, 'Se requieren dos horarios contiguos libres para probar la frontera')
    const original = { serviceId: service.id, professionalId: professional.id, date: slot.date, time: slot.time }

    await t.test('acceso directo, cookies, aislamiento, concurrencia y límites de la agenda pública', async () => {
      const post = { method: 'POST' }
      assert.equal((await api('/guest', undefined, { ...post, sendOrigin: 'https://example.test' })).status, 403)
      assert.equal((await api('/guest', undefined, { ...post, data: { role: 'presenter' } })).status, 400)
      const createGuest = async () => {
        const result = await api('/guest', undefined, post)
        assert.equal(result.status, 200)
        assert.deepEqual(result.body, { role: 'buyer' })
        const cookie = result.headers.get('set-cookie')
        assert.match(cookie, /^kp-demo-local=[a-f0-9]{64}; Path=\/api\/commercial; HttpOnly; SameSite=Strict; Max-Age=3600$/)
        return cookie.split(';')[0]
      }
      const guest = await createGuest()
      const other = await createGuest()
      const reuse = await api('/guest', guest, post)
      assert.deepEqual(reuse.body, { role: 'buyer' })
      assert.equal(reuse.headers.get('set-cookie'), null)
      assert.deepEqual((await api('/guest', presenter, post)).body, { role: 'presenter' })
      assert.equal((await api('/presenter/bookings', guest)).status, 403)
      assert.equal((await api('/presenter/invites', guest, post)).status, 403)
      const nextTime = calendar.slots[calendar.slots.indexOf(slot) + 1].time
      const inputs = [original, { ...original, time: nextTime }]
      const keys = inputs.map(() => crypto.randomUUID())
      const results = await Promise.all(inputs.map((input, index) => hold(guest, keys[index], input)))
      assert.deepEqual(results.map(result => result.status).sort(), [200, 409])
      const n = results.findIndex(result => result.status === 200)
      assert.equal(results[1 - n].body.error, 'active_hold_exists')
      const { id, amountMinor } = results[n].body
      tracked.push([guest, id])
      assert.equal(amountMinor, 6000)
      assert.equal((await hold(guest, keys[n], inputs[n])).body.id, id)
      assert.equal((await api('/bookings', guest)).body.id, id)
      assert.equal((await api('/bookings', other)).body, null)
      assert.equal((await api(`/bookings/${id}`, other)).status, 404)
      assert.equal((await api(`/bookings/${id}/checkout`, other)).status, 404)
      assert.equal((await cancel(other, id)).status, 404)
      assert.equal((await cancel(guest, id)).status, 200)
      for (let i = 0; i < 2; i++) {
        const result = await hold(guest, crypto.randomUUID(), original)
        assert.equal(result.status, 200)
        tracked.push([guest, result.body.id])
        assert.equal((await cancel(guest, result.body.id)).status, 200)
      }
      assert.equal((await hold(guest, crypto.randomUUID(), original)).body.error, 'booking_rate_limited')
      assert.equal((await api('/logout', guest, post)).status, 200)
      assert.equal((await api(`/bookings/${id}`, guest)).status, 401)

      const [ip] = await admin`select fingerprint,hits,expires_at::text from psico_kass.public_booking_limits
        where lane='guest_ip' order by expires_at desc limit 1`
      assert.ok(ip)
      try {
        await admin`update psico_kass.public_booking_limits set hits=12,expires_at=clock_timestamp()+interval '1 minute'
          where lane='guest_ip' and fingerprint=${ip.fingerprint}`
        const denied = await api('/guest', undefined, { ...post, extraHeaders: {
          'x-psico-client-ip': '192.0.2.18', 'cf-connecting-ip': '192.0.2.18', 'x-forwarded-for': '192.0.2.18',
        }})
        assert.equal(denied.status, 429)
        assert.equal(denied.headers.get('set-cookie'), null)
        assert.ok(Number(denied.headers.get('retry-after')) > 0)
      } finally {
        await admin`update psico_kass.public_booking_limits set hits=${ip.hits},expires_at=${ip.expires_at}::timestamptz
          where lane='guest_ip' and fingerprint=${ip.fingerprint}`
      }
    })

    await t.test('catálogo, calendario de Lima, anticipación, horizonte y excepciones', async () => {
      assert.deepEqual([service.priceMinor, service.currency, service.duration, service.buffer, professional.timezone], [6000, 'PEN', 50, 10, 'America/Lima'])
      assert.equal(calendar.today, lima.format(new Date()))
      assert.equal(calendar.end, addDays(calendar.today, 59))
      assert.ok(calendar.slots.every(s => s.date >= calendar.today && s.date <= calendar.end && dayOfWeek(s.date) !== 0))
      assert.ok(!calendar.slots.some(s => s.date === addDays(calendar.today, 3)))
      const saturday = calendar.slots.find(s => dayOfWeek(s.date) === 6 && ![addDays(calendar.today,7)].includes(s.date))?.date
      const saturdayStarts = calendar.slots.filter(s => s.date === saturday).map(s => s.time)
      assert.deepEqual(saturdayStarts, ['09:00', '10:00', '11:00', '12:00'])
      for (const { date, time, status } of calendar.slots) {
        if (status === 'available') assert.ok(Date.parse(`${date}T${time}:00-05:00`) > Date.now() + 119 * 60_000)
      }
      const [boundary] = await admin`
        select jsonb_agg(jsonb_build_array(to_char(starts_at at time zone 'America/Lima', 'HH24:MI'), status) order by starts_at) as slots
        from psico_kass.slots(${service.id},${professional.id}::uuid,'2030-12-16T08:00:00-05:00'::timestamptz,'2030-12-16'::date)
      `
      assert.deepEqual(boundary.slots.slice(0, 3), [['09:00','elapsed'],['10:00','available'],['11:00','occupied']])
      const changed = calendar.slots.filter(s => s.date === addDays(calendar.today, 7))
      if (dayOfWeek(addDays(calendar.today, 7))) assert.deepEqual(changed.map(s => s.time), ['10:00','11:00','12:00','13:00','14:00','15:00'])
    })

    let winner
    let record
    await t.test('10 compradores concurrentes, una sola reserva temporal y precio congelado', async () => {
      const secondPresenter = await redeem(await presenterCode(admin))
      const buyers = await Promise.all(Array.from({ length: 10 }, (_, index) => session(index < 5 ? presenter : secondPresenter)))
      const keys = buyers.map(() => crypto.randomUUID())
      const results = await Promise.all(buyers.map((cookie, i) => hold(cookie, keys[i], original)))
      assert.equal(results.filter(r => r.status === 200).length, 1)
      assert.equal(results.filter(r => r.status === 409 && r.body.error === 'slot_unavailable').length, 9)
      const index = results.findIndex(r => r.status === 200)
      winner = { cookie: buyers[index], key: keys[index] }
      record = results[index].body
      tracked.push([winner.cookie, record.id])
      assert.equal(record.amountMinor, 6000)
      assert.equal(record.version, 1)
      assert.equal(record.status, 'held')
      assert.equal(Date.parse(record.endsAt) - Date.parse(record.startsAt), 50 * 60_000)
      assert.ok(Date.parse(record.expiresAt) - Date.parse(record.serverNow) > 9 * 60_000)
      assert.equal((await available()).slots.find(s => s.date === slot.date && s.time === slot.time).status, 'occupied')
    })

    await t.test('idempotencia, titularidad, integridad y reinicio del backend', async () => {
      const same = (await hold(winner.cookie, winner.key, original)).body
      assert.equal(same.id, record.id)
      assert.equal(same.expiresAt, record.expiresAt)
      const different = await hold(winner.cookie, winner.key, { ...original, time: '12:30' })
      assert.equal(different.status, 409)
      assert.equal(different.body.error, 'idempotency_conflict')
      assert.equal((await api(`/bookings/${record.id}`, stranger)).status, 404)
      assert.equal((await cancel(stranger, record.id)).status, 404)
      for (const extra of [{ priceMinor: 1 }, { duration: 1 }, { buyerId: crypto.randomUUID() }, { status: 'confirmed' }]) {
        assert.equal((await hold(buyer, crypto.randomUUID(), { ...original, ...extra })).status, 400)
      }
      assert.equal((await hold(buyer, crypto.randomUUID(), { ...original, date: '2026-02-30' })).status, 400)
      assert.equal((await hold(buyer, crypto.randomUUID(), { ...original, time: '09:05' })).status, 409)
      assert.equal((await hold(buyer, crypto.randomUUID(), { ...original, time: '03:00' })).status, 409)
      assert.equal((await hold(buyer, crypto.randomUUID(), { ...original, date: addDays(calendar.today, 60) })).status, 409)
      assert.equal((await api(`/bookings/${record.id}/confirm`, winner.cookie, { method: 'POST' })).status, 404)
      assert.equal((await api('/bookings', buyer, { method: 'POST', key: crypto.randomUUID(), data: original, sendOrigin: 'https://other.example' })).status, 403)
      await stop()
      await start()
      const recovered = (await api('/bookings', winner.cookie)).body
      assert.equal(recovered.id, record.id)
      assert.equal(recovered.expiresAt, record.expiresAt)
      assert.equal((await api(`/bookings/${record.id}`, winner.cookie)).body.reference, record.reference)
    })

    await t.test('exclusión de solapamientos, descanso y frontera adyacente en PostgreSQL', async () => {
      const rollback = new Error('rollback del fixture')
      async function interval(offset) {
        return admin.begin(async tx => {
          const [created] = await tx`
            insert into psico_kass.bookings (buyer_id,idempotency_key,request_payload, service_id, professional_id,
              service_name, professional_name, timezone, modality, amount_minor, currency,duration_minutes,buffer_minutes)
            select gen_random_uuid(),gen_random_uuid(),'{}',service_id,professional_id,service_name,professional_name,
              timezone,modality,amount_minor,currency,duration_minutes,buffer_minutes
            from psico_kass.bookings where id=${record.id}::uuid returning id, professional_id
          `
          await tx`
            insert into psico_kass.allocations (booking_id, version, professional_id, starts_at, ends_at, busy_until, expires_at)
            select ${created.id}::uuid,1,${created.professional_id}::uuid,
              starts_at + make_interval(mins => ${offset}), ends_at + make_interval(mins => ${offset}),
              busy_until + make_interval(mins => ${offset}),expires_at
            from psico_kass.allocations where booking_id=${record.id}::uuid
          `
          await tx`set constraints all immediate`
          throw rollback
        })
      }
      await assert.rejects(interval(30), { code: '23P01' })
      await assert.rejects(interval(50), { code: '23P01' })
      await assert.rejects(interval(60), error => error === rollback)
    })

    await t.test('expiración lógica, reutilización, respuesta perdida y cancelación idempotente', async () => {
      await admin`update psico_kass.allocations set expires_at=clock_timestamp()-interval '1 second'
        where booking_id=${record.id}::uuid and version=1`
      assert.equal((await api(`/bookings/${record.id}`, winner.cookie)).body.status, 'expired')
      assert.equal((await hold(winner.cookie, winner.key, original)).body.id, record.id)
      assert.equal((await available()).slots.find(s => s.date === slot.date && s.time === slot.time).status, 'available')
      const key = crypto.randomUUID()
      await assert.rejects(dropResponse(buyer, key, original), /Respuesta descartada/)
      const recovered = (await api('/bookings', buyer)).body
      tracked.push([buyer, recovered.id])
      assert.notEqual(recovered.id, record.id)
      assert.equal(recovered.status, 'held')
      assert.equal((await hold(buyer, key, original)).body.id, recovered.id)
      assert.equal((await admin`select status from psico_kass.allocations where booking_id=${record.id}::uuid`)[0].status, 'expired')
      assert.equal((await cancel(buyer, recovered.id)).body.status, 'cancelled')
      assert.equal((await cancel(buyer, recovered.id)).body.status, 'cancelled')
      assert.equal((await available()).slots.find(s => s.date === slot.date && s.time === slot.time).status, 'available')
    })

    await t.test('permisos efectivos, historial y arranque deshabilitado en producción', async () => {
      const [grants] = await admin`select
        has_table_privilege('psico_kass_runtime','psico_kass.bookings','SELECT') as runtime_table,
        has_table_privilege('psico_kass_runtime','psico_kass.allocations','UPDATE') as runtime_write,
        has_function_privilege('psico_kass_runtime','psico_kass.expire_holds(uuid,timestamptz)','EXECUTE') as runtime_helper,
        has_column_privilege('psico_kass_engine','psico_kass.bookings','kafka_order_id','UPDATE') as engine_financial,
        has_function_privilege('psico_kass_runtime','psico_kass.catalog()','EXECUTE') as runtime_catalog,
        pg_has_role('psico_kass_runtime','psico_kass_engine','MEMBER') as inherited
      `
      assert.deepEqual(grants, {
        runtime_table: false, runtime_write: false, runtime_helper: false, engine_financial: false,
        runtime_catalog: true, inherited: false,
      })
      await assert.rejects(admin.begin(async tx => {
        await tx`set local role psico_kass_runtime`
        return tx`select id from psico_kass.bookings`
      }), { code: '42501' })
      const policies = await admin`select relrowsecurity, relforcerowsecurity from pg_class
        where relnamespace='psico_kass'::regnamespace and relkind='r'`
      assert.equal(policies.length, 7)
      assert.ok(policies.every(row => row.relrowsecurity && row.relforcerowsecurity))
      const [publicGrants] = await admin`select
        has_schema_privilege('anon','psico_kass','USAGE') as api_private,
        has_function_privilege('anon','psico_kass.issue_guest_invite(text,uuid)','EXECUTE') as api_issuer,
        has_function_privilege('psico_kass_runtime','psico_kass.issue_guest_invite(text,uuid)','EXECUTE') as agenda_issuer,
        has_column_privilege('psico_kass_guest_issuer','kafka_pay_demo.invites','role','INSERT') as issuer_insert,
        has_table_privilege('psico_kass_guest_issuer','kafka_pay_demo.invites','SELECT,UPDATE,DELETE') as issuer_wider,
        has_table_privilege('psico_kass_guest_issuer','kafka_pay_demo.sessions','SELECT,INSERT,UPDATE,DELETE') as issuer_sessions`
      assert.deepEqual(publicGrants, {
        api_private: false, api_issuer: false, agenda_issuer: false,
        issuer_insert: true, issuer_wider: false, issuer_sessions: false,
      })
      const rejected = spawnSync(process.execPath, ['server/local.ts'], {
        env: { ...process.env, NODE_ENV: 'production' }, encoding: 'utf8', timeout: 5000,
      })
      assert.notEqual(rejected.status, 0)
      assert.match(rejected.stderr, /Servidor local desactivado/)
    })
  } finally {
    for (const [cookie, id] of tracked) await cancel(cookie, id).catch(() => {})
    await stop()
    await admin.end()
  }
})
