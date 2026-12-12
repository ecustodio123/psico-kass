import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import test from 'node:test'
import { localAdmin, presenterCode } from '../support/demo.ts'
import { verifyEvidence } from '../../server/finance-store.ts'

const port = 43920
const origin = `http://127.0.0.1:${port}`
const edge = 'http://127.0.0.1:43921/functions/v1'
const admin = localAdmin()
let child
async function start(module) {
  child = spawn(process.execPath, [...(module ? ['--import', module] : []), 'server/local.ts'], {
    env: { ...process.env, PSICO_API_PORT: String(port), NODE_ENV: 'development' }, stdio: ['ignore','pipe','inherit'],
  })
  await Promise.race([
    once(child.stdout, 'data'),
    once(child, 'exit').then(([code]) => { throw new Error('Backend terminó: ' + code) }),
  ])
}
async function stop() {
  if (child && child.exitCode === null) {
    const exit = once(child, 'exit')
    child.kill()
    await exit
  }
}
async function api(path, { cookie, data, post, key, status = 200, from = origin } = {}) {
  const headers = { origin: from }
  if (cookie) headers.cookie = cookie
  if (data) headers['content-type'] = 'application/json'
  if (key) headers['idempotency-key'] = key
  const response = await fetch(origin + '/api/commercial' + path, {
    headers, method: data || post ? 'POST' : 'GET', body: data ? JSON.stringify(data) : undefined,
  })
  const body = await response.json()
  if (status !== null) assert.equal(response.status, status, path + ' ' + (body?.error ?? body?.status ?? ''))
  return { body, code: response.status, headers: response.headers, cookie: response.headers.get('set-cookie')?.split(';')[0] }
}
const booking = (id, action) => `/bookings/${id}${action ? '/' + action : ''}`
const record = (id, cookie) => api(booking(id), { cookie }).then(result => result.body)
const pay = (id, cookie, method, options = {}) => api(booking(id, 'pay'), { cookie, data: { method }, key: crypto.randomUUID(), ...options })
const checkout = (id, cookie) => api(booking(id, 'checkout'), { cookie }).then(result => result.body)
const attempts = async order => (await admin`select count(*)::int as n from kafka_pay.payment_attempts where order_id=${order}::uuid`)[0].n
const expire = id => admin`update psico_kass.allocations set expires_at=clock_timestamp()-interval '1 sec' where booking_id=${id}::uuid`
const releaseSession = id => admin`update kafka_pay_demo.sessions set expires_at=clock_timestamp()-interval '1 sec'
  where subject=(select buyer_id from psico_kass.bookings where id=${id}::uuid)`

test('Hosted Demo, recuperación F.2b y agenda contra servicios reales', { timeout: 45000 }, async t => {
  await start()
  try {
    const presenter = (await api('/redeem', { data: { invite: await presenterCode(admin) } })).cookie
    async function invite() {
      return (await api('/presenter/invites', { cookie: presenter, post: true })).body.invite
    }
    async function buyer() { return (await api('/redeem', { data: { invite: await invite() } })).cookie }
    const initial = await invite()
    const first = await api('/redeem', { data: { invite: initial } })
    assert.match(first.headers.get('set-cookie'), /HttpOnly; SameSite=Strict/)
    assert.deepEqual(first.body, { role: 'buyer' })
    const buyer1 = first.cookie
    const buyer2 = await buyer()
    const [service] = (await api('/services', { cookie: buyer1 })).body
    const catalog = { professionalId: service.professionalId, serviceId: service.id }
    async function slot(cookie, i = 0) {
      const data = (await api('/availability?' + new URLSearchParams(catalog), { cookie })).body
      const { date, time } = data.slots.filter(s => s.status === 'available')[i]
      return { date, time }
    }
    async function hold(cookie, when) {
      return (await api('/bookings', { cookie, data: { ...catalog, ...(when ?? await slot(cookie)) }, key: crypto.randomUUID() })).body
    }
    const act = (id, name, data, status = 200) => api('/presenter' + booking(id, name), { cookie: presenter, post: true, data, status })
    const scenario = (id, value) => act(id, 'scenario', { scenario: value })

    await t.test('invitación de un uso, origen y comprador verificado', async () => {
      await api('/redeem', { data: { invite: initial }, status: 401 })
      await api('/session', { status: 401 })
      await api('/logout', { cookie: buyer1, post: true, from: 'http://127.0.0.1:43871', status: 403 })
      await api('/presenter/bookings', { cookie: buyer1, status: 403 })
      assert.deepEqual((await api('/session', { cookie: buyer1 })).body, { active: true, role: 'buyer' })
    })
    await t.test('pérdida real de la respuesta Edge al crear la orden y recuperación tras reinicio', async () => {
      const b = await hold(buyer2)
      await stop()
      await start('./tests/support/drop-order-response.mjs')
      await api(booking(b.id, 'checkout'), { cookie: buyer2, status: 503 })
      const [order] = await admin`select order_id from kafka_pay_demo.orders where reference=${b.reference}::uuid`
      assert.ok(order?.order_id)
      const [unbound] = await admin`select kafka_order_id from psico_kass.bookings where id=${b.id}::uuid`
      assert.equal(unbound.kafka_order_id, null)
      await stop()
      await start()
      assert.equal((await checkout(b.id, buyer2)).checkout.orderId, order.order_id)
      assert.equal((await admin`select count(*)::int as n from kafka_pay_demo.orders where reference=${b.reference}::uuid`)[0].n, 1)
      await api(booking(b.id, 'cancel'), { cookie: buyer2, post: true })
    })
    let confirmed, confirmedOrder
    await t.test('orden estable, tarjeta, concurrencia e idempotencia del cumplimiento', async () => {
      const b = await hold(buyer1)
      const [a, duplicate] = await Promise.all([checkout(b.id, buyer1), checkout(b.id, buyer1)])
      confirmedOrder = a.checkout.orderId
      assert.equal(duplicate.checkout.orderId, confirmedOrder)
      assert.deepEqual(a.checkout.summary.total, { minorUnits: 6000, currency: 'PEN' })
      const key = crypto.randomUUID()
      const responses = await Promise.all(['card', 'card', 'yape'].map(method => pay(b.id, buyer1, method, { key, status: null })))
      assert.equal(responses.filter(r => r.code === 200).length, 1)
      assert.equal(await attempts(confirmedOrder), 1)
      confirmed = await record(b.id, buyer1)
      assert.equal(confirmed.status, 'confirmed')
      const results = await Promise.all([act(b.id, 'recover'), act(b.id, 'recover')])
      assert.ok(results.every(value => value.body.status === 'confirmed'))
      assert.equal((await record(b.id, buyer1)).confirmationReference, confirmed.confirmationReference)
      await act(b.id, 'refund', undefined, 409)
      await api(booking(b.id, 'checkout'), { cookie: buyer2, status: 404 })
      await pay(b.id, buyer2, 'card', { status: 404 })
      await api(booking(b.id, 'checkout'), { cookie: presenter, status: 403 })
    })
    await t.test('rechazo definitivo y reintento autorizado en Yape', async () => {
      const b = await hold(buyer2)
      const { checkout: view } = await checkout(b.id, buyer2)
      for (const extra of [{ amount: 1 }, { currency: 'USD' }, { scenario: 'success' }]) {
        await pay(b.id, buyer2, 'card', { data: { method: 'card', ...extra }, status: 400 })
      }
      await scenario(b.id, 'rejected')
      await pay(b.id, buyer2, 'card')
      const declined = await checkout(b.id, buyer2)
      assert.equal(declined.checkout.state, 'declined')
      assert.equal(declined.blocked, false)
      await scenario(b.id, 'success')
      await pay(b.id, buyer2, 'yape')
      assert.equal((await record(b.id, buyer2)).status, 'confirmed')
      assert.equal(await attempts(view.orderId), 2)
    })
    await t.test('incertidumbre, cancelación, recarga y reinicio conservan bloqueo', async () => {
      const current = await buyer()
      const b = await hold(current)
      const o = (await checkout(b.id, current)).checkout.orderId
      await scenario(b.id, 'unknown')
      await pay(b.id, current, 'card')
      for (const method of ['card', 'yape']) await pay(b.id, current, method, { status: 409 })
      await api(booking(b.id, 'cancel'), { cookie: current, post: true, status: 409 })
      await stop()
      await start()
      assert.equal((await checkout(b.id, current)).blocked, true)
      await expire(b.id)
      assert.equal((await record(b.id, current)).status, 'expired')
      assert.equal((await record(b.id, current)).financialBlocked, true)
      const alternative = await hold(buyer1, { date: b.date, time: b.time })
      await api(booking(alternative.id, 'cancel'), { cookie: buyer1, post: true })
      await pay(b.id, current, 'yape', { status: 409 })
      assert.equal(await attempts(o), 1)
    })
    await t.test('respuesta perdida, sesión expirada y reasignación consentida sin segundo cargo', async () => {
      const current = await buyer()
      const b = await hold(current)
      const o = (await checkout(b.id, current)).checkout.orderId
      await scenario(b.id, 'lost')
      await pay(b.id, current, 'yape')
      assert.equal((await record(b.id, current)).financialBlocked, true)
      await expire(b.id)
      await releaseSession(b.id)
      await api(booking(b.id, 'checkout'), { cookie: current, status: 401 })
      const other = await hold(buyer1, { date: b.date, time: b.time })
      const reconciled = await act(b.id, 'reconcile')
      assert.equal(reconciled.body.status, 'paid_pending_resolution')
      assert.equal(reconciled.body.observation.eligible, true)
      await act(b.id, 'reassign', { date: b.date, time: b.time, consent: false }, 400)
      await act(b.id, 'reassign', { date: b.date, time: b.time, consent: true }, 409)
      const replacement = await slot(buyer1, 1)
      const results = await Promise.all([
        act(b.id, 'reassign', { ...replacement, consent: true }, null),
        act(b.id, 'reassign', { ...replacement, consent: true }, null),
      ])
      assert.deepEqual(results.map(result => result.code).sort(), [200, 409])
      assert.equal(await attempts(o), 1)
      const allocations = await admin`select version,status from psico_kass.allocations where booking_id=${b.id}::uuid order by version`
      assert.deepEqual([...allocations], [{ version: 1, status: 'expired' }, { version: 2, status: 'confirmed' }])
      await api(booking(other.id, 'cancel'), { cookie: buyer1, post: true })
    })
    await t.test('sesión revocada, devolución total oficial y prueba histórica', async () => {
      const current = await buyer()
      const b = await hold(current)
      const o = (await checkout(b.id, current)).checkout.orderId
      await scenario(b.id, 'lost')
      await pay(b.id, current, 'card')
      await act(b.id, 'revoke')
      await api('/session', { cookie: current, status: 401 })
      await expire(b.id)
      assert.equal((await act(b.id, 'reconcile')).body.status, 'paid_pending_resolution')
      const r = await act(b.id, 'refund')
      assert.equal(r.body.status, 'refunded')
      assert.equal(r.body.observation.refunds, 'total')
      assert.equal(r.body.observation.eligible, false)
      const [row] = await admin`select capture_proof_id,confirmation_reference,refund_status from psico_kass.bookings where id=${b.id}::uuid`
      assert.ok(row.capture_proof_id)
      assert.equal(row.confirmation_reference, null)
      assert.equal(row.refund_status, 'total')
      assert.equal(await attempts(o), 1)
    })
    await t.test('F.2b impide confirmar si el ledger tiene una devolución pendiente', async () => {
      const current = await buyer()
      const b = await hold(current)
      const o = (await checkout(b.id, current)).checkout.orderId
      await scenario(b.id, 'lost')
      await pay(b.id, current, 'card')
      const response = await fetch(edge + `/merchant-hosted-demo/v1/orders/${o}/reconcile`, {
        method: 'POST', headers: { authorization: 'Bearer ' + process.env.KAFKA_DEMO_BRIDGE_KEY,
          'x-kafka-pay-version': '1', 'x-demo-origin': 'http://127.0.0.1:43871',
          'x-demo-session': presenter.split('=')[1], 'content-type': 'application/json' }, body: '{}',
      })
      assert.equal(response.status, 200)
      // Hosted Demo completes its public refund immediately. Seed only its pending ledger state for this test.
      const fixture = await admin.begin(async tx => {
        await tx`select set_config('kafka_pay.buyer','webhook-lab',true), set_config('kafka_pay.operator','on',true)`
        const [inserted] = await tx`insert into kafka_pay.refunds(capture_id,requester,key,fingerprint,amount,currency,kind,reason,profile)
          select c.attempt_id,b.buyer_id::text,gen_random_uuid()::text,repeat('a',64),c.amount,c.currency,'total','buyer_request','pending'
          from kafka_pay.refund_captures c join psico_kass.bookings b on b.kafka_order_id=c.order_id where b.id=${b.id}::uuid returning id`
        await tx`update kafka_pay.refunds set state='processing',dispatched_at=clock_timestamp() where id=${inserted.id}::uuid`
        await tx`update kafka_pay.refunds set state='pending',external_id='mock_refund_' || replace(id::text,'-','') where id=${inserted.id}::uuid`
        return inserted.id
      })
      assert.ok(fixture)
      await stop()
      await start()
      const result = await act(b.id, 'recover')
      assert.deepEqual(result.body.observation, { state: 'paid', eligible: false, refunds: 'pending' })
      assert.equal(result.body.status, 'paid_pending_resolution')
      assert.equal((await record(b.id, current)).confirmationReference, null)
      await act(b.id, 'reassign', { ...await slot(buyer1, 1), consent: true }, 409)
      assert.equal(await attempts(o), 1)
      await expire(b.id)
    })
    await t.test('credencial F.2b de solo lectura y rechazo de evidencia incompatible', async () => {
      const version = { 'x-kafka-pay-version': '1' }
      const authorization = 'Bearer ' + process.env.PSICO_KAFKA_RECOVERY_ID + '.' + process.env.PSICO_KAFKA_RECOVERY_SECRET
      const path = `/merchant-recovery/v1/obligations/${confirmed.reference}/confirmation`
      const response = await fetch(edge + path, { headers: { ...version, authorization } })
      assert.equal(response.status, 200)
      const proof = await response.json()
      for (const endpoint of [
        path, `/merchant-hosted-demo/v1/orders/${confirmedOrder}/refund`,
      ]) {
        const write = await fetch(edge + endpoint, {
          method: 'POST', headers: { ...version, authorization, 'content-type': 'application/json', 'x-demo-origin': 'http://127.0.0.1:43871' }, body: '{}',
        })
        assert.ok(!write.ok)
      }
      const [obligation] = await admin`select * from psico_kass.bookings where id=${confirmed.id}::uuid`
      assert.doesNotThrow(() => verifyEvidence(obligation, proof))
      for (const mutation of [{ amountMinor: 1 }, { currency: 'USD' }, { simulated: false }, { groupId: crypto.randomUUID() },
        { attemptId: crypto.randomUUID() }, { reference: crypto.randomUUID() }, { orderId: crypto.randomUUID() },
        { capture: { ...proof.capture, proofId: 'incompatible' } }]) {
        assert.throws(() => verifyEvidence(obligation, { ...proof, ...mutation }), { code: 'incompatible_evidence' })
      }
    })
  } finally {
    await stop()
    await admin.end()
  }
})
