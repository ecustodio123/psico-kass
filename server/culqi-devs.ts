import { isCulqiDevsConfirmation, merchantApiVersion, type MerchantOrderAuthorization } from '@kafka-pay/core'
import { json, uuid } from './commercial.ts'
import { FinanceError, financeStore, type Actor, type Obligation, type Scope } from './finance-store.ts'

export interface DevsConfig {
  scope: Scope
  checkout: string
  recovery: string
  bridge: string
  bearer: string
  receiptEmail: string
  fixtureOperator?: string
}
export function devsConfig(env: Record<string, string | undefined>, fixture = false): DevsConfig | undefined {
  if (!env.PSICO_DEVS_CHECKOUT_ENDPOINT) return undefined
  if (fixture && !env.PSICO_DEVS_FIXTURE_OPERATOR) throw new Error('El checkout local requiere el operador del fixture')
  return {
    scope: { installation: env.PSICO_DEVS_INSTALLATION_ID ?? '', merchant: env.PSICO_DEVS_MERCHANT_ID ?? '',
      group: env.PSICO_DEVS_GROUP_ID ?? '' },
    checkout: env.PSICO_DEVS_CHECKOUT_ENDPOINT,
    recovery: env.PSICO_DEVS_RECOVERY_ENDPOINT ?? '',
    bridge: env.PSICO_DEVS_BRIDGE_KEY ?? '',
    bearer: env.PSICO_DEVS_RECOVERY_BEARER ?? '',
    receiptEmail: env.PSICO_DEVS_RECEIPT_EMAIL ?? 'buyer@example.invalid',
    fixtureOperator: fixture ? env.PSICO_DEVS_FIXTURE_OPERATOR : undefined,
  }
}

export function culqiDevs(store: ReturnType<typeof financeStore>, config: DevsConfig) {
  const domain = 'culqi_devs'
  const validScope = Object.values(config.scope).every(id => uuid.test(id))
  const hex = /^[a-f0-9]{64}$/
  const [credential, secret, extra] = config.bearer.split('.')
  const local = (url: URL) => url.protocol === 'http:' && url.hostname === '127.0.0.1' && !!url.port && url.pathname === '/'
  const validEndpoint = (value: string, slug: string) => {
    const url = new URL(value)
    return !url.hash && !url.search && !url.username && !url.password && (local(url) ||
      (url.protocol === 'https:' && /^[a-z0-9]{20}\.supabase\.co$/.test(url.hostname) && !url.port && url.pathname === '/functions/v1/' + slug))
  }
  if (!validScope || !hex.test(config.bridge) || !uuid.test(credential) || !hex.test(secret) || extra !== undefined
    || !validEndpoint(config.checkout, 'merchant-culqi-devs') || !validEndpoint(config.recovery, 'merchant-recovery')
    || !/^[a-z0-9._+-]+@[a-z0-9.-]+\.(?:test|invalid)$/i.test(config.receiptEmail)
    || config.fixtureOperator && (!hex.test(config.fixtureOperator) || !local(new URL(config.checkout)) || !local(new URL(config.recovery)))) {
    throw new Error('Configuración Culqi DEVS inválida')
  }

  async function call(path: string, auth: string, buyer?: string, body?: object, extraHeaders?: Record<string, string>) {
    const endpoint = buyer ? config.checkout : config.recovery
    const response = await fetch(endpoint.replace(/\/$/, '') + '/v1/' + path, {
      method: body === undefined ? 'GET' : 'POST', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(5500),
      headers: { authorization: 'Bearer ' + auth, 'x-kafka-pay-version': merchantApiVersion,
        ...(buyer ? { 'x-kafka-buyer': buyer } : {}), ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...extraHeaders },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }).catch(() => { throw new FinanceError('devs_unavailable', 503) })
    if (response.status === 404 && !buyer) return null
    if (!response.ok) throw new FinanceError('devs_unavailable', response.status < 500 ? response.status : 503,
      response.headers.get('retry-after') ?? undefined)
    return await response.json() as Record<string, unknown>
  }

  function ownProfile(booking: Obligation) {
    return booking.kafka_group_id === config.scope.group && booking.kafka_installation_id === config.scope.installation
      && booking.kafka_merchant_id === config.scope.merchant
  }

  async function recover(actor: Actor, booking: Obligation, declined = false, replacement?: { date: string; time: string }) {
    if (!ownProfile(booking) || !booking.kafka_order_id) throw new FinanceError('booking_not_found', 404)
    const proof = await call('obligations/' + booking.reference + '/confirmation', config.bearer)
    if (!proof) return null
    if (!isCulqiDevsConfirmation(proof)) throw new FinanceError('incompatible_evidence', 502)
    await store.apply(actor, booking.id, proof, declined, replacement)
    return { state: proof.financialState, eligible: proof.eligible, refunds: 'none' }
  }

  async function order(actor: Actor, id: string) {
    const booking = await store.authorize(actor, id)
    if (!booking.version_live || booking.financial_dispatch_blocked || booking.kafka_order_id && !config.fixtureOperator) return booking
    const data: MerchantOrderAuthorization = {
      buyer: actor.subject, reference: booking.reference, currency: booking.currency,
      items: [{ id: booking.service_id, label: booking.service_id === 'individual-online' ? 'Sesión psicológica online' : 'Consulta online',
        quantity: 1, unitMinor: booking.amount_minor }],
      discountMinor: 0, surchargeMinor: 0, expectedTotalMinor: booking.amount_minor,
    }
    const result = await call('orders', config.bridge, actor.subject, data, { 'x-kafka-recovery-group': config.scope.group })
    if (result?.domain !== domain || result.reference !== booking.reference || typeof result.orderId !== 'string' || !uuid.test(result.orderId)
      || typeof result.sessionId !== 'string' || !uuid.test(result.sessionId)) throw new FinanceError('edge_protocol_error', 502)
    const bound = await store.bind(actor, id, result.orderId)
    if (config.fixtureOperator) {
      await call('checkout/' + booking.reference + '/grant', config.fixtureOperator, actor.subject, { sessionId: result.sessionId })
        .catch(error => { if (!(error instanceof FinanceError) || error.status !== 409) throw error })
    }
    return bound
  }

  async function handler(request: Request, actor: Actor) {
    const path = new URL(request.url).pathname
    const get = request.method === 'GET'
    const post = request.method === 'POST'
    if (path === '/api/kafka-pay/presenter/bookings' && get && actor.role === 'presenter') return json(await store.list(actor))
    const action = /^\/api\/kafka-pay\/presenter\/bookings\/([^/]+)\/(recover|reassign|reconcile)$/.exec(path)
    if (action && post && actor.role === 'presenter' && uuid.test(action[1])) {
      const booking = await store.get(actor, action[1])
      if (!booking || !ownProfile(booking)) throw new FinanceError('booking_not_found', 404)
      let replacement: { date: string; time: string } | undefined
      if (action[2] === 'reassign') {
        const input = await request.json().catch(() => null)
        if (input?.consent !== true || typeof input.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(input.date)
          || typeof input.time !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(input.time)) throw new FinanceError('invalid_request', 400)
        replacement = { date: input.date, time: input.time }
      } else if (action[2] === 'reconcile') {
        if (!config.fixtureOperator) throw new FinanceError('forbidden', 403)
        await call('checkout/' + booking.reference + '/reconcile', config.fixtureOperator, booking.buyer_id, {})
      }
      const observation = await recover(actor, booking, false, replacement)
      if (!observation && replacement) throw new FinanceError('ineligible_evidence')
      return json({ observation, status: (await store.get(actor, booking.id))?.status })
    }
    const match = /^\/api\/kafka-pay\/checkout\/([^/]+)$/.exec(path)
    if (!match || !uuid.test(match[1])) return json({ error: 'not_found' }, 404)
    if (actor.role !== 'buyer') return json({ error: 'forbidden' }, 403)
    const id = match[1]
    if (get) {
      const booking = await order(actor, id)
      const projection = { domain, order: { reference: booking.reference, description: 'Sesión psicológica online',
        amount: { minorUnits: booking.amount_minor, currency: booking.currency } } }
      if (!booking.kafka_order_id) return json({ ...projection, state: 'unavailable' })
      const snapshot = await call('checkout/' + booking.reference, config.bridge, actor.subject)
      const amount = (snapshot?.order as typeof projection.order | undefined)?.amount
      if (snapshot?.domain !== domain || (snapshot.order as typeof projection.order | undefined)?.reference !== booking.reference
        || amount?.minorUnits !== booking.amount_minor || amount.currency !== booking.currency
        || !['ready', 'unavailable', 'processing', 'unknown', 'paid', 'declined'].includes(String(snapshot.state))) {
        throw new FinanceError('incompatible_evidence', 502)
      }
      if (booking.financial_dispatch_blocked && (snapshot.state === 'paid' || snapshot.state === 'declined')) {
        await recover(actor, booking, snapshot.state === 'declined')
      }
      const current = await store.get(actor, id)
      if (snapshot.state === 'paid' && current?.status !== 'confirmed' || booking.financial_dispatch_blocked && snapshot.state === 'ready') {
        return json({ ...projection, state: 'unknown' })
      }
      if (snapshot.state !== 'ready') return json({ ...projection, state: snapshot.state })
      if (!current?.version_live) return json({ ...projection, state: 'unavailable' })
      const auth = snapshot.authorization as { sessionId: string; expiresAt: number; method: string; publicKey: string;
        rsa?: { id: string; publicKey: string } } | undefined
      if (!auth || auth.method !== 'card' || !uuid.test(auth.sessionId) || !Number.isFinite(auth.expiresAt)
        || !/^pk_test_[a-zA-Z0-9]{16}$/.test(auth.publicKey)) throw new FinanceError('edge_protocol_error', 502)
      return json({ ...projection, state: 'ready', authorization: { method: 'card', sessionId: auth.sessionId,
        expiresAt: auth.expiresAt, publicKey: auth.publicKey,
        ...(auth.rsa ? { rsa: { id: auth.rsa.id, publicKey: auth.rsa.publicKey } } : {}) } })
    }
    if (!post) return json({ error: 'method_not_allowed' }, 405)
    if (request.headers.get('content-type')?.split(';')[0] !== 'application/json') return json({ error: 'invalid_content_type' }, 415)
    const input = await request.json().catch(() => null)
    const key = request.headers.get('idempotency-key') ?? ''
    if (!input || Object.keys(input).length !== 2 || input.sessionId !== key || !uuid.test(key)
      || typeof input.token !== 'string' || !/^tkn_test_[a-zA-Z0-9]{16}$/.test(input.token)) return json({ error: 'invalid_request' }, 400)
    const booking = await store.get(actor, id)
    if (!booking || !ownProfile(booking) || !booking.kafka_order_id) throw new FinanceError('booking_not_found', 404)
    if (booking.financial_dispatch_blocked) return json({ domain, sessionId: key, state: 'unknown' })
    const snapshot = await call('checkout/' + booking.reference, config.bridge, actor.subject)
    if (snapshot?.domain !== domain || snapshot.state !== 'ready'
      || (snapshot.authorization as { sessionId?: string } | undefined)?.sessionId !== key) {
      throw new FinanceError('session_unavailable', 409)
    }
    const item = await store.prepare(actor, id, key, 'card')
    if (!await store.dispatch(actor, id, item, key)) return json({ domain, sessionId: key, state: 'unknown' })
    let receipt
    try {
      receipt = await call('checkout/' + booking.reference, config.bridge, actor.subject, { sessionId: key, token: input.token },
        { 'idempotency-key': key, 'x-kafka-receipt-email': actor.email ?? config.receiptEmail })
    } catch {
      return json({ domain, sessionId: key, state: 'unknown' })
    }
    if (receipt?.domain !== domain || receipt.sessionId !== key
      || !['processing', 'unknown', 'paid', 'declined'].includes(String(receipt.state))) throw new FinanceError('edge_protocol_error', 502)
    if (receipt.state === 'paid' || receipt.state === 'declined') await recover(actor, booking, receipt.state === 'declined')
    const current = await store.get(actor, id)
    if (receipt.state === 'paid' && current?.status !== 'confirmed') return json({ domain, sessionId: key, state: 'unknown' })
    return json({ domain, sessionId: key, state: receipt.state })
  }
  return handler
}
