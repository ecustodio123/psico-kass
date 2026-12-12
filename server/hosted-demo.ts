import { isHostedDemoConfirmation, merchantApiVersion, type CheckoutMethod, type HostedDemoConfirmation, type MerchantCheckout, type MerchantOrderAuthorization } from '@kafka-pay/core'
import { json, uuid } from './commercial.ts'
import { FinanceError, financeStore, verifyEvidence, type Actor, type Obligation, type Scenario } from './finance-store.ts'

const secret = /^[a-f0-9]{64}$/
const scenarios: readonly Scenario[] = ['success', 'rejected', 'unknown', 'pending', 'lost']
const hex = (bytes: ArrayBuffer | Uint8Array) =>
  Array.from(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('')
const encoder = new TextEncoder()
async function digest(value: string) {
  return hex(await crypto.subtle.digest('SHA-256', encoder.encode(value)))
}
function addressBucket(address?: string) {
  if (!address || !/^[a-f0-9:.]{1,45}$/i.test(address)) return null
  try {
    const ip = new URL(address.includes(':') ? `http://[${address}]` : `http://${address}`).hostname
    if (!ip.startsWith('[')) return /^\d+\.\d+\.\d+\.\d+$/.test(ip) ? ip : null
    const [left, right = ''] = ip.slice(1, -1).split('::')
    const start = left ? left.split(':') : []
    const end = right ? right.split(':') : []
    const words = [...start, ...Array(8 - start.length - end.length).fill('0'), ...end]
    if (words.slice(0, 6).join(':') === '0:0:0:0:0:ffff') {
      return words.slice(6).flatMap(word => [parseInt(word, 16) >> 8, parseInt(word, 16) & 255]).join('.')
    }
    return words.slice(0, 4).join(':')
  } catch {
    return null
  }
}
const requiredId = (value: unknown) => {
  if (typeof value !== 'string' || !uuid.test(value)) throw new FinanceError('edge_protocol_error', 502)
  return value.toLowerCase()
}
const exact = (value: Record<string, unknown>, keys: string[]) => Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key))

export function hostedDemo(store: ReturnType<typeof financeStore>, configuration: {
  origin: string
  edge: string
  bridge: string
  bearer: string
}) {
  const { origin, edge, bridge, bearer } = configuration
  const secure = new URL(origin).protocol === 'https:'
  const cookieName = secure ? '__Host-kp-demo' : 'kp-demo-local'
  const cookieScope = secure ? 'Path=/; Secure' : 'Path=/api/commercial'
  const cookieValue = (value: string, age: number) =>
    `${cookieName}=${value}; ${cookieScope}; HttpOnly; SameSite=Strict; Max-Age=${age}`
  const identityRequests = new WeakMap<Request, Promise<{ actor: Actor; token: string; publicBuyer: boolean } | null>>()
  const rateKey = crypto.subtle.importKey('raw', encoder.encode(bridge), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const observations = new Map<string, { at: number; pending: boolean; result: Promise<HostedDemoConfirmation | null> }>()
  let retryAt = 0
  const sending = new Set<string>()

  async function postBody(request: Request) {
    if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
      throw new FinanceError('invalid_content_type', 415)
    }
    const input = await request.json().catch(() => null)
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new FinanceError('invalid_request', 400)
    return input as Record<string, unknown>
  }

  async function upstream(path: string, token?: string, body?: object, key?: string): Promise<Record<string, unknown>> {
    const response = await fetch(edge + '/merchant-hosted-demo' + path, {
      redirect: 'error', signal: AbortSignal.timeout(5500), method: body === undefined ? 'GET' : 'POST',
      headers: {
        authorization: `Bearer ${bridge}`, 'x-demo-origin': origin, 'x-kafka-pay-version': merchantApiVersion,
        ...(token ? { 'x-demo-session': token } : {}), ...(key ? { 'idempotency-key': key } : {}),
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }).catch(() => { throw new FinanceError('edge_unavailable', 503) })
    const result = await response.json().catch(() => ({}))
    if (!response.ok) throw new FinanceError(
      typeof result?.error === 'string' ? result.error : 'edge_unavailable', response.status,
      response.headers.get('retry-after') ?? undefined,
    )
    return result
  }

  async function verifyIdentity(token: string): Promise<Actor> {
    const result = await upstream('/v1/me', token)
    if (result.domain !== 'hosted_demo' || (result.role !== 'buyer' && result.role !== 'presenter')) {
      throw new FinanceError('authentication_required', 401)
    }
    return { subject: requiredId(result.subject), role: result.role }
  }

  async function clientFingerprint(address?: string) {
    const bucket = addressBucket(address)
    if (!bucket) throw new FinanceError('unavailable', 503)
    return hex(await crypto.subtle.sign('HMAC', await rateKey, encoder.encode('psico-public:' + bucket)))
  }

  async function redeem(invite: string, hash: string, buyerOnly = false) {
    const result = await upstream('/v1/redeem', undefined, { invite })
    if (typeof result.token !== 'string' || !secret.test(result.token)) throw new FinanceError('edge_protocol_error', 502)
    const actor = await verifyIdentity(result.token)
    if ((buyerOnly && actor.role !== 'buyer') || !await store.accept(hash, actor)) throw new FinanceError('invalid_invite', 401)
    return json({ role: actor.role }, 200, { 'Set-Cookie': cookieValue(result.token, 3600) })
  }

  function checkLimit(wait: number) {
    if (wait) throw new FinanceError('rate_limited', 429, String(wait))
  }

  function identity(request: Request) {
    const known = identityRequests.get(request)
    if (known) return known
    const task = (async () => {
      const token = request.headers.get('cookie')?.split(';').map(value => value.trim())
        .find(value => value.startsWith(cookieName + '='))?.slice(cookieName.length + 1) ?? ''
      if (!secret.test(token)) return null
      try {
        const actor = await verifyIdentity(token)
        const access = await store.access(actor)
        if (access) return { actor, token, publicBuyer: access.public_buyer }
        return null
      } catch (error) {
        if (error instanceof FinanceError && error.status === 401) return null
        throw error
      }
    })()
    identityRequests.set(request, task)
    return task
  }

  async function readEvidence(obligation: Obligation, fresh = false) {
    const now = Date.now()
    if (now < retryAt) throw new FinanceError('recovery_rate_limited', 429, String(Math.ceil((retryAt - now) / 1000)))
    const previous = observations.get(obligation.reference)
    if (previous && (previous.pending || (!fresh && now - previous.at < 6000))) return previous.result
    for (const [reference, entry] of observations) if (now - entry.at > 12_000) observations.delete(reference)
    if (observations.size >= 128) throw new FinanceError('recovery_rate_limited', 429, '6')
    const result = (async () => {
      const response = await fetch(edge + `/merchant-recovery/v1/obligations/${obligation.reference}/confirmation`, {
        redirect: 'error', signal: AbortSignal.timeout(5500),
        headers: { authorization: `Bearer ${bearer}`, 'x-kafka-pay-version': merchantApiVersion },
      }).catch(() => { throw new FinanceError('recovery_unavailable', 503) })
      if (response.status === 404) return null
      if (response.status === 429) {
        const wait = Math.max(1, Number(response.headers.get('retry-after')) || 60)
        retryAt = Date.now() + wait * 1000
        throw new FinanceError('recovery_rate_limited', 429, String(wait))
      }
      if (!response.ok) throw new FinanceError('recovery_unavailable', 503)
      const proof: unknown = await response.json().catch(() => null)
      if (!isHostedDemoConfirmation(proof)) throw new FinanceError('incompatible_evidence', 502)
      verifyEvidence(obligation, proof)
      return proof
    })()
    const entry = { at: now, pending: true, result }
    observations.set(obligation.reference, entry)
    try { return await result } catch (error) {
      if (observations.get(obligation.reference)?.result === result) observations.delete(obligation.reference)
      throw error
    } finally { entry.pending = false }
  }

  async function get(actor: Actor, id: string) {
    const obligation = await store.get(actor, id)
    if (!obligation) throw new FinanceError('booking_not_found', 404)
    return obligation
  }
  const atOrder = (id: string, action: string) => `/v1/orders/${id}/${action}`

  async function ensureOrder(actor: Actor, token: string, id: string) {
    const obligation = await store.authorize(actor, id)
    if (obligation.kafka_order_id || !obligation.version_live) return obligation
    // A lost response is recovered by the same commercial reference before another authorization.
    const existing = await readEvidence(obligation)
    if (existing) return store.bind(actor, id, existing.orderId)
    const request: MerchantOrderAuthorization = {
      buyer: actor.subject, reference: obligation.reference, currency: obligation.currency,
      items: [{ id: obligation.reference, label: 'Concepto de demostración', quantity: 1, unitMinor: obligation.amount_minor }],
      discountMinor: 0, surchargeMinor: 0, expectedTotalMinor: obligation.amount_minor,
    }
    const order = await upstream('/v1/orders', token, request)
    if (order.domain !== 'hosted_demo') throw new FinanceError('edge_protocol_error', 502)
    const bound = await store.bind(actor, id, requiredId(order.id))
    observations.delete(obligation.reference)
    return bound
  }

  async function checkout(obligation: Obligation, token: string) {
    if (!obligation.kafka_order_id) return null
    const data = await upstream(atOrder(obligation.kafka_order_id, 'checkout'), token)
    if (data.domain !== 'hosted_demo' || data.orderId !== obligation.kafka_order_id
      || !['ready','processing','unknown','paid','declined'].includes(String(data.state))) throw new FinanceError('edge_protocol_error', 502)
    // The private response contains additional activity fields. Forward only the public React contract.
    const { orderId, summary, state, methods } = data as unknown as MerchantCheckout
    if (summary?.total?.minorUnits !== obligation.amount_minor || summary.total.currency !== obligation.currency
      || !Array.isArray(methods) || methods.some(item => item.method !== 'card' && item.method !== 'yape')) {
      throw new FinanceError('incompatible_evidence', 502)
    }
    return { orderId, summary, state, methods }
  }

  async function recover(actor: Actor, obligation: Obligation, declined = false, fresh = false) {
    if (!obligation.checkout_started_at) return null
    const proof = await readEvidence(obligation, fresh)
    if (proof) await store.apply(actor, obligation.id, proof, declined)
    return proof
  }

  async function pay(actor: Actor, token: string, id: string, method: CheckoutMethod, key: string) {
    if (sending.has(id)) throw new FinanceError('financial_dispatch_locked')
    sending.add(id)
    try {
      const obligation = await get(actor, id)
      if (!obligation.kafka_order_id || !obligation.version_live) throw new FinanceError('booking_not_payable')
      const projection = await checkout(obligation, token)
      if (!projection || !['ready', 'declined'].includes(projection.state) ||
        !projection.methods.some(item => item.method === method && item.available)) throw new FinanceError('financial_dispatch_locked')
      const item = await store.prepare(actor, id, key, method)
      if (item.phase !== 'preparing') return
      const interaction = await upstream(atOrder(obligation.kafka_order_id, 'session'), token, { method }, item.session_key)
      const interactionId = requiredId(interaction.id)
      if (!await store.dispatch(actor, id, item, interactionId)) return
      observations.delete(obligation.reference)
      let definitiveDecline = false
      try {
        const payment = await upstream(atOrder(obligation.kafka_order_id, 'pay'), token,
          { session: interactionId, method, scenario: item.scenario }, item.dispatch_key)
        if (typeof payment.id === 'string' && uuid.test(payment.id)) {
          await store.recordAttempt(actor, id, item, payment.id)
          definitiveDecline = payment.status === 'declined'
        }
      } catch (error) {
        if (!(error instanceof FinanceError) || error.status < 500) throw error
        // A missing response is never interpreted as rejection or permission to charge again.
      }
      await recover(actor, obligation, definitiveDecline, true)
    } finally {
      sending.delete(id)
    }
  }

  function publicObservation(proof: HostedDemoConfirmation | null) {
    return proof ? { state: proof.financialState, eligible: proof.eligible, refunds: proof.refunds.status } : null
  }

  async function handle(request: Request, agenda: (request: Request) => Promise<Response>, address?: string): Promise<Response> {
    const url = new URL(request.url)
    const path = url.pathname
    const post = request.method === 'POST'
    try {
      if (path === '/api/commercial/guest' && post) {
        if (request.body) throw new FinanceError('invalid_request', 400)
        const current = await identity(request)
        if (current) return json({ role: current.actor.role })
        const invite = hex(crypto.getRandomValues(new Uint8Array(32)))
        const hash = await digest(invite)
        checkLimit(await store.prepareGuest(hash, await clientFingerprint(address)))
        return await redeem(invite, hash, true)
      }
      if (path === '/api/commercial/redeem' && post) {
        const input = await postBody(request)
        if (!exact(input, ['invite']) || typeof input.invite !== 'string' || !secret.test(input.invite)) throw new FinanceError('invalid_invite', 400)
        const hash = await digest(input.invite)
        if (!await store.canRedeem(hash)) throw new FinanceError('invalid_invite', 401)
        return await redeem(input.invite, hash)
      }
      if (path === '/api/commercial/session' && request.method === 'GET') {
        const current = await identity(request)
        return current ? json({ active: true, role: current.actor.role }) : json({ error: 'authentication_required' }, 401)
      }
      if (path === '/api/commercial/logout' && post) {
        const current = await identity(request)
        if (current) await upstream('/v1/logout', current.token, {})
        return json({ active: false }, 200, { 'Set-Cookie': cookieValue('', 0) })
      }
      const presenterRoute = path.startsWith('/api/commercial/presenter/')
      const financeRoute = path.match(/^\/api\/commercial\/bookings\/([^/]+)\/(checkout|pay)$/)
      const current = await identity(request)
      if (current?.publicBuyer) {
        checkLimit(await store.takeLimit('requests', await digest(current.actor.subject)))
        if (path === '/api/commercial/bookings' && post) {
          checkLimit(await store.takeLimit('hold_ip', await clientFingerprint(address)))
        }
      }
      if (!presenterRoute && !financeRoute) return agenda(request)
      if (!current) throw new FinanceError('authentication_required', 401)
      const { actor, token } = current

      if (financeRoute) {
        if (actor.role !== 'buyer') throw new FinanceError('forbidden', 403)
        const [, id, action] = financeRoute
        if (!uuid.test(id)) throw new FinanceError('invalid_request', 400)
        if (action === 'checkout' && request.method === 'GET') {
          let obligation = await ensureOrder(actor, token, id)
          const projection = await checkout(obligation, token)
          if (obligation.financial_dispatch_blocked && (projection?.state === 'paid' || projection?.state === 'declined')) {
            await recover(actor, obligation, projection.state === 'declined')
            obligation = await get(actor, id)
          }
          return json({ checkout: projection, blocked: obligation.financial_dispatch_blocked, status: obligation.status })
        }
        if (action === 'pay' && post) {
          const input = await postBody(request)
          const key = request.headers.get('idempotency-key') ?? ''
          if (!exact(input, ['method']) || (input.method !== 'yape' && input.method !== 'card') || !uuid.test(key)) {
            throw new FinanceError('invalid_request', 400)
          }
          await pay(actor, token, id, input.method, key)
          return json({ accepted: true })
        }
      }

      if (presenterRoute) {
        if (actor.role !== 'presenter') throw new FinanceError('forbidden', 403)
        const route = path.slice('/api/commercial/presenter/'.length)
        if (route === 'invites' && post) {
          const result = await upstream('/v1/invites', token, {})
          if (typeof result.invite !== 'string' || !secret.test(result.invite)) throw new FinanceError('edge_protocol_error', 502)
          await store.issue(await digest(result.invite))
          return json({ invite: result.invite })
        }
        if (route === 'bookings' && request.method === 'GET') return json(await store.list(actor))
        const action = route.match(/^bookings\/([^/]+)\/(scenario|recover|reconcile|reassign|refund|revoke)$/)
        if (post && action && uuid.test(action[1])) {
          const [, id, operation] = action
          const obligation = await get(actor, id)
          if (operation === 'scenario') {
            const input = await postBody(request)
            if (!exact(input, ['scenario']) || !scenarios.includes(input.scenario as Scenario)) throw new FinanceError('invalid_request', 400)
            await store.scenario(actor, id, input.scenario as Scenario)
          } else if (operation === 'revoke') {
            await upstream('/v1/revoke', token, { subject: obligation.buyer_id })
          } else {
            if (!obligation.kafka_order_id && operation !== 'recover') throw new FinanceError('order_not_found', 404)
            if (operation === 'recover' || operation === 'reconcile') {
              let projection = null
              if (operation === 'reconcile') {
                await upstream(atOrder(obligation.kafka_order_id!, 'reconcile'), token, {})
                projection = await checkout(obligation, token)
              }
              const proof = await recover(actor, obligation, projection?.state === 'declined', operation === 'reconcile')
              return json({ observation: publicObservation(proof), status: (await get(actor, id)).status })
            }
            if (operation === 'reassign') {
              const input = await postBody(request)
              if (!exact(input, ['date','time','consent']) || input.consent !== true
                || typeof input.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(input.date)
                || typeof input.time !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(input.time)) {
                throw new FinanceError('invalid_request', 400)
              }
              const proof = await readEvidence(obligation, true)
              if (!proof) throw new FinanceError('ineligible_evidence')
              await store.apply(actor, id, proof, false, { date: input.date, time: input.time })
            } else if (operation === 'refund') {
              const proof = await readEvidence(obligation, true)
              if (!proof) throw new FinanceError('ineligible_evidence')
              const key = await store.refund(actor, id, proof)
              await upstream(atOrder(obligation.kafka_order_id!, 'refund'), token, { amount: 'total' }, key)
              return json({ observation: publicObservation(await recover(actor, obligation, false, true)), status: (await get(actor, id)).status })
            }
          }
          return json({ accepted: true, status: (await get(actor, id)).status })
        }
      }
      return json({ error: 'not_found' }, 404)
    } catch (error) {
      if (error instanceof FinanceError) return json({ error: error.code }, error.status,
        error.retryAfter ? { 'Retry-After': error.retryAfter } : {})
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === '23P01') {
        return json({ error: 'slot_unavailable' }, 409)
      }
      return json({ error: 'unavailable' }, 503)
    }
  }

  return { identity, handle }
}
