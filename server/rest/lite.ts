import { createLitePaymentHandler, createSupabasePayments, type LiteAuthorizedOrder } from '../../vendor/kafka-pay-lite/lite/server.ts'
import { json } from '../commercial.ts'
import { HttpError, isLocal, project, rest, tables, type RestEnv } from './supabase.ts'

type OrderRow = {
  id: string
  service_name: string
  amount_minor: number
  expires_at: string
  status: 'held' | 'expired' | 'cancelled' | 'payment_pending' | 'confirmed'
}
type CheckoutRow = OrderRow & { contact_email: string }

function orderFor(row: OrderRow) {
  return { reference: row.id, description: row.service_name, amount: { currency: 'PEN' as const, minorUnits: row.amount_minor } }
}

function checkoutOrigin(request: Request, env: RestEnv) {
  const origin = new URL(request.url).origin
  const configured = env.CHECKOUT_ORIGIN?.trim().replace(/\/$/, '')
  return configured === origin && (isLocal(request) || origin === 'https://psico-kass.pages.dev') ? origin : null
}

export function checkoutEnvironment(env: RestEnv) {
  if (env.CULQI_ENVIRONMENT === 'live') return 'live'
  if (env.CULQI_ENVIRONMENT === undefined || env.CULQI_ENVIRONMENT === 'test') return 'test'
  throw new HttpError('checkout_unavailable', 503)
}

function checkout(request: Request, env: RestEnv, load: () => Promise<LiteAuthorizedOrder | null>,
  buyer?: { id: string; pending: boolean }) {
  const key = env.PSICO_SUPABASE_SECRET_KEY
  const origin = checkoutOrigin(request, env)
  const environment = checkoutEnvironment(env)
  if (!origin || !key || !env.CULQI_PUBLIC_KEY || !env.CULQI_SECRET_KEY) {
    throw new HttpError('checkout_unavailable', 503)
  }
  const payments = createSupabasePayments({ url: project, secretKey: key, environment })
  const handler = createLitePaymentHandler({
    environment, origin, publicKey: env.CULQI_PUBLIC_KEY, secretKey: env.CULQI_SECRET_KEY, loadOrder: load,
    ...(environment === 'live' && env.PSICO_LIVE_CARD_CHARGES === 'enabled' ? { liveYape: true } : {}),
    payments: buyer ? {
      ...payments,
      claim3DS: (id, reviewedAt) => buyer.pending ? payments.claim3DS(id, reviewedAt) : Promise.resolve(null),
      async reserve(id, order, method, commercialYape) {
        if (buyer.pending) throw new Error('hold_unavailable')
        // Acquire the commercial allocation before Lite can dispatch a charge.
        const changed = await rest<{ id: string }[]>(key, tables.bookings, {
          method: 'PATCH', representation: true, body: { status: 'payment_pending' },
          query: { select: 'id', id: 'eq.' + id, buyer_id: 'eq.' + buyer.id, status: 'eq.held',
            expires_at: 'gt.' + new Date().toISOString() },
        })
        if (!changed.length) throw new Error('hold_unavailable')
        return payments.reserve(id, order, method, commercialYape)
      },
    } : payments,
  })
  return { ...handler, payments, key }
}

export async function syncLitePayment(request: Request, env: RestEnv, row: OrderRow) {
  if (row.status !== 'payment_pending' || !checkoutOrigin(request, env)) return row.status
  const lite = checkout(request, env, async () => null)
  const evidence = await lite.getConfirmedPayment(orderFor(row))
  if (evidence?.attemptId === row.id) {
    const confirmed = await rest<boolean>(lite.key, 'rpc/psico_rest_confirm_lite', {
      method: 'POST', body: { p_booking: row.id, p_charge: evidence.chargeId },
    })
    if (confirmed) return 'confirmed'
  }

  // A definitive decline can release the hold. A missing or uncertain result cannot.
  const attempt = await lite.payments.read(row.id, row.id)
  if (attempt?.status !== 'declined' ||
    attempt.amount_minor !== row.amount_minor || attempt.currency !== 'PEN') return row.status
  const released = await rest<{ id: string }[]>(lite.key, tables.bookings, {
    method: 'PATCH', representation: true, body: { status: 'cancelled' },
    query: { select: 'id', id: 'eq.' + row.id, status: 'eq.payment_pending' },
  })
  return released.length ? 'cancelled' : row.status
}

export async function liteCheckout(request: Request, env: RestEnv, buyer: string, id: string) {
  const key = env.PSICO_SUPABASE_SECRET_KEY
  if (!key || !checkoutOrigin(request, env)) throw new HttpError('checkout_unavailable', 503)
  const [row] = await rest<CheckoutRow[]>(key, tables.bookings, {
    query: { select: 'id,service_name,amount_minor,expires_at,status,contact_email', id: 'eq.' + id, buyer_id: 'eq.' + buyer },
  })
  if (!row) throw new HttpError('booking_not_found', 404)
  const modes = new URL(request.url).searchParams.getAll('mode')
  const requestedMode = modes[0] ?? 'card'
  const mode = requestedMode === 'card' ? '3ds' : requestedMode
  if (modes.length > 1 || (mode !== 'yape' && mode !== '3ds')) {
    throw new HttpError('invalid_payment_mode')
  }
  const live = checkoutEnvironment(env) === 'live'
  const dispatchClosed = live ? env.PSICO_LIVE_CARD_CHARGES !== 'enabled' : !isLocal(request)
  if (dispatchClosed && request.method === 'POST') throw new HttpError('checkout_unavailable', 503)
  if (live && dispatchClosed && mode === 'yape' && row.status === 'held') {
    return json({ domain: 'culqi_live', order: orderFor(row), state: 'unavailable' })
  }
  const order: LiteAuthorizedOrder = { ...orderFor(row), attemptId: row.id, expiresAt: Date.parse(row.expires_at),
    email: row.contact_email, mode }
  const pending = row.status === 'payment_pending'
  // Lite validates the signed 3DS ticket and consumes its REVIEW version once.
  // A fresh attempt in the pending state cannot call reserve, even in 3DS mode.
  if (request.method === 'POST' && row.status !== 'held' && !(pending && mode === '3ds')) {
    if (row.status === 'payment_pending') await syncLitePayment(request, env, row)
    return json({ error: 'payment_not_dispatchable' }, 409)
  }
  const lite = checkout(request, env, async () =>
    ['held','payment_pending','confirmed'].includes(row.status) ? order : null, { id: buyer, pending })
  const response = await lite.handle(request)
  if (request.method === 'GET' && (pending || dispatchClosed) && response.ok) {
    const state = await response.clone().json()
    if (state.state === 'ready') return json({ domain: state.domain, order: state.order, state: pending ? 'unknown' : 'unavailable' })
  }
  if (request.method === 'POST' && response.ok) {
    await syncLitePayment(request, env, { ...row, status: 'payment_pending' })
  }
  return response
}
