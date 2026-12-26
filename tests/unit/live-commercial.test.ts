import { afterEach, expect, it, vi } from 'vitest'
import { adminRest } from '../../server/rest/admin'
import { liteCheckout } from '../../server/rest/lite'
import { project } from '../../server/rest/supabase'
import type { RestEnv } from '../../server/rest/supabase'

const origin = 'https://psico-kass.pages.dev'
const id = '11111111-1111-4111-8111-111111111111'
const buyer = '22222222-2222-4222-8222-222222222222'
const charge = 'chr_live_' + 'B'.repeat(16)
const token = 'ype_live_' + 'C'.repeat(16)
const env: RestEnv = {
  CHECKOUT_ORIGIN: origin,
  CULQI_ENVIRONMENT: 'live',
  CULQI_PUBLIC_KEY: 'pk_live_' + 'D'.repeat(16),
  CULQI_SECRET_KEY: 'sk_live_' + 'E'.repeat(16),
  PSICO_SUPABASE_SECRET_KEY: 'sb_secret_fixture',
  PSICO_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_fixture',
  PSICO_LIVE_CARD_CHARGES: 'enabled',
}
const checkoutUrl = (mode: 'yape' | '3ds') => origin + '/api/commercial/bookings/' + id + '/checkout?mode=' + mode

afterEach(() => vi.unstubAllGlobals())

it('shares the hold across methods and confirms and lists only verified commercial Yape evidence', async () => {
  const booking = {
    id, service_name: 'Reserva ficticia', amount_minor: 6000, contact_email: 'buyer@example.invalid',
    expires_at: new Date(Date.now() + 60_000).toISOString(), status: 'held',
  }
  let payment: Record<string, unknown> | undefined
  const providerOperations: string[] = []
  const evidence = {
    id: charge, object: 'charge', source: { id: token, object: 'token', type: 'card' },
    amount: 6000, currency_code: 'PEN', metadata: { kafka_attempt_id: id },
    current_amount: 6000, amount_refunded: 0, dispute: false, duplicated: false, paid: false,
    capture: null, capture_date: null, creation_date: Math.floor(Date.now() / 1000),
    outcome: { code: 'AUT0000', type: 'venta_exitosa' },
  }
  vi.stubGlobal('fetch', vi.fn<typeof fetch>(async (target, init) => {
    const url = new URL(String(target))
    const method = init?.method ?? 'GET'
    const body = init?.body ? JSON.parse(String(init.body)) : null
    if (url.hostname === 'api.culqi.com') {
      providerOperations.push(method)
      if (method === 'POST') {
        expect(booking.status).toBe('payment_pending')
        expect(body).toMatchObject({ amount: 6000, currency_code: 'PEN', source_id: token })
        return Response.json(evidence, { status: 201 })
      }
      expect(method).toBe('GET')
      expect(url.pathname).toBe('/v2/charges/' + charge)
      return Response.json(evidence)
    }
    expect(url.origin).toBe(project)
    const table = url.pathname.split('/').at(-1)
    if (table === 'psico_rest_admins') {
      expect(new Headers(init?.headers).get('authorization')).toBe('Bearer session.fixture.jwt')
      return Response.json([{ user_id: buyer }])
    }
    if (table === 'psico_rest_bookings') {
      if (method === 'PATCH') {
        expect(url.searchParams.get('status')).toBe('eq.held')
        booking.status = body.status
      }
      return Response.json(url.searchParams.get('status') === 'eq.confirmed' && booking.status !== 'confirmed' ? [] : [booking])
    }
    if (table === 'kafka_pay_lite_payments') return Response.json(payment ? [payment] : [])
    if (table === 'kafka_pay_lite_reserve') {
      expect(body).toMatchObject({ p_id: id, p_yape_commercial: true, p_method: 'yape', p_environment: 'live' })
      payment = { id, reference: id, status: 'processing', environment: 'live', method: 'yape', currency: 'PEN', amount_minor: 6000, yape_commercial: true }
      return Response.json({ reserved: true, payment })
    }
    if (table === 'kafka_pay_lite_record') {
      expect(body).toEqual({ p_id: id, p_status: 'paid', p_charge_id: charge })
      payment = { ...payment, status: 'paid', charge_id: charge }
      return Response.json(payment)
    }
    if (table === 'psico_rest_confirm_lite') {
      expect(payment?.status).toBe('paid')
      expect(body).toEqual({ p_booking: id, p_charge: charge })
      booking.status = 'confirmed'
      return Response.json(true)
    }
    throw new Error('Unexpected simulated endpoint')
  }))
  const submit = (mode: 'yape' | '3ds') => new Request(checkoutUrl(mode), {
    method: 'POST', headers: { origin, 'Content-Type': 'application/json', 'Idempotency-Key': id },
    body: JSON.stringify({ sessionId: id, token }),
  })
  await expect(liteCheckout(submit('yape'), { ...env, PSICO_LIVE_CARD_CHARGES: undefined }, buyer, id))
    .rejects.toMatchObject({ status: 503 })
  for (const [mode, method] of [['3ds', 'card'], ['yape', 'yape']] as const) {
    const result = await liteCheckout(new Request(checkoutUrl(mode)), env, buyer, id)
    expect(await result.json()).toMatchObject({ state: 'ready', authorization: { method } })
  }
  const admin = (route: string) => adminRest(new Request(origin + '/api/admin/' + route, {
    headers: { cookie: '__Host-psico-admin=session.fixture.jwt' },
  }), env)
  expect(await (await admin('payments')).json()).toEqual([])
  expect(await (await liteCheckout(submit('yape'), env, buyer, id)).json()).toMatchObject({ state: 'paid' })
  expect(booking.status).toBe('confirmed')
  expect((await liteCheckout(submit('3ds'), env, buyer, id)).status).toBe(409)
  expect(await (await admin('bookings')).json()).toMatchObject([{ id, amount_minor: 6000 }])
  expect(await (await admin('payments')).json()).toMatchObject([{ id, method: 'yape', environment: 'LIVE', amount_minor: 6000 }])
  expect(providerOperations).toEqual(['POST', 'GET'])
})
