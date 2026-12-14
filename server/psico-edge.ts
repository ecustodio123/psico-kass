import postgres from 'postgres'
import { authBookingApi } from './auth-booking-api.ts'
import { supabaseBuyer } from './supabase-buyer.ts'
import { bookingApi } from './booking-api.ts'
import { devsConfig } from './culqi-devs.ts'
import { json, maxBodyBytes, uuid } from './commercial.ts'

const ref = 'gazyuzfdmzckxpatuxcq'
const origin = 'https://psico-kass.pages.dev'
const projectUrl = `https://${ref}.supabase.co`
const pooler = 'aws-1-sa-east-1.pooler.supabase.com'
const route = /^\/(?:functions\/v1\/)?psico-commercial(\/api\/(?:commercial|kafka-pay)\/[a-z0-9/-]+)$/i
const hex = /^[a-f0-9]{64}$/

function equalBearer(header: string | null, token: string) {
  if (!header || header.length !== token.length + 7 || !header.startsWith('Bearer ')) return false
  let difference = 0
  for (let i = 0; i < token.length; i++) difference |= token.charCodeAt(i) ^ header.charCodeAt(i + 7)
  return difference === 0
}

async function body(request: Request) {
  if (!request.body) return undefined
  const reader = request.body.getReader()
  const buffer = new Uint8Array(maxBodyBytes)
  let size = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) return buffer.slice(0, size)
      if (size + value.byteLength > buffer.byteLength) {
        await reader.cancel()
        return null
      }
      buffer.set(value, size)
      size += value.byteLength
    }
  } finally {
    reader.releaseLock()
  }
}

export function hostedCommercial(env: Record<string, string | undefined>) {
  const bridge = env.KAFKA_DEMO_BRIDGE_KEY ?? ''
  const facade = env.PSICO_FACADE_KEY ?? ''
  const bearer = env.KAFKA_RECOVERY_BEARER ?? ''
  const ca = (env.PSICO_POOLER_CA ?? '').replaceAll('\\n', '\n')
  const scope = {
    installation: env.PSICO_KAFKA_INSTALLATION ?? '',
    merchant: env.PSICO_KAFKA_MERCHANT ?? '',
    group: env.PSICO_KAFKA_GROUP ?? '',
  }
  const [recoveryId, recoverySecret, extra] = bearer.split('.')
  const holdMinutes = Number(env.PSICO_HOLD_MINUTES ?? '10')
  const authMode = env.PSICO_BOOKING_PROFILE === 'supabase-auth'
  const maintenance = env.PSICO_BOOKING_PROFILE === 'maintenance'
  if (env.SUPABASE_URL !== projectUrl || !hex.test(facade)
    || !maintenance && !authMode && (env.KAFKA_DEMO_ORIGIN !== origin || env.KAFKA_DEMO_POOLER_HOST !== pooler
      || !Object.values(scope).every(value => uuid.test(value)) || !hex.test(bridge)
      || !uuid.test(recoveryId) || !hex.test(recoverySecret) || extra !== undefined
      || new Set([bridge, facade, recoverySecret]).size !== 3)
    || !ca.startsWith('-----BEGIN CERTIFICATE-----') || !Number.isInteger(holdMinutes) || holdMinutes < 1 || holdMinutes > 120) {
    throw new Error('Configuración de Edge comercial no válida')
  }
  function connect(value: string | undefined, role: string, max: number) {
    const dsn = new URL(value ?? 'about:blank')
    if (dsn.protocol !== 'postgresql:' || dsn.hostname !== pooler || dsn.port !== '6543'
      || dsn.username !== `${role}.${ref}` || !dsn.password || dsn.pathname !== '/postgres' || dsn.hash
      || dsn.search !== '?sslmode=verify-full') throw new Error('Conexión PostgreSQL no válida')
    return postgres(dsn.toString(), {
      max, prepare: false, connect_timeout: 4, idle_timeout: 10, ssl: { ca, rejectUnauthorized: true, servername: pooler },
      onnotice: () => {},
    })
  }
  const devs = maintenance ? undefined : devsConfig(env)
  const devsOrigin = devs && new URL(devs.checkout).origin
  if (devs && (new URL(devs.checkout).protocol !== 'https:' || devsOrigin !== new URL(devs.recovery).origin
    || (devsOrigin === projectUrl) !== authMode)) throw new Error('Destino DEVS inválido')
  if (authMode && !devs) throw new Error('Falta la instalación DEVS')
  const agenda = maintenance ? undefined : connect(env.PSICO_AGENDA_DATABASE_URL, 'psico_kass_runtime', 3)
  const financial = maintenance ? undefined : connect(env.PSICO_FINANCE_DATABASE_URL, 'psico_kass_finance', 2)
  const api = !agenda || !financial ? undefined : authMode && devs
    ? authBookingApi(agenda, financial, holdMinutes,
      supabaseBuyer(projectUrl, env.SUPABASE_ANON_KEY ?? '', env.PSICO_AUTH_PRESENTER_ID), devs)
    : bookingApi(agenda, financial, { scope, holdMinutes, origin, edge: projectUrl + '/functions/v1', bridge, bearer, devs })
  return async (request: Request) => {
    if (!equalBearer(request.headers.get('authorization'), facade)) return json({ error: 'unauthorized' }, 401)
    const method = request.method
    const sourceOrigin = request.headers.get('origin')
    if (sourceOrigin && sourceOrigin !== origin || method !== 'GET' && sourceOrigin !== origin) {
      return json({ error: 'origin_denied' }, 403)
    }
    const url = new URL(request.url)
    const path = route.exec(url.pathname)?.[1]
    if (!path || path.includes('//')) return json({ error: 'not_found' }, 404)
    if (method !== 'GET' && method !== 'POST') return json({ error: 'method_not_allowed' }, 405)
    if (!api) return json({ error: 'maintenance' }, 503, { 'Retry-After': '300' })
    try {
      const input = method === 'POST' ? await body(request) : undefined
      if (input === null) return json({ error: 'request_too_large' }, 413)
      const headers = new Headers(request.headers)
      headers.delete('authorization')
      headers.delete('content-length')
      return await api(new Request(origin + path + url.search, {
        method, headers, body: input?.length ? input.buffer as ArrayBuffer : undefined,
      }), headers.get('x-psico-client-ip') ?? undefined)
    } catch {
      return json({ error: 'unavailable' }, 503)
    }
  }
}
