import { createServer } from 'node:http'
import postgres from 'postgres'
import { json, maxBodyBytes, uuid } from './commercial.ts'
import { bookingApi } from './booking-api.ts'
import { adminApi } from './admin/api.ts'
import { adminAuth } from './admin/auth.ts'
import { devsConfig } from './culqi-devs.ts'

const port = Number(process.env.PSICO_API_PORT ?? 43919)
const databasePort = Number(process.env.PSICO_DB_PORT ?? 55493)
const holdMinutes = Number(process.env.PSICO_HOLD_MINUTES ?? 10)
const bridge = process.env.KAFKA_DEMO_BRIDGE_KEY ?? ''
const financePassword = process.env.PSICO_FINANCE_PASSWORD ?? ''
const recoveryId = process.env.PSICO_KAFKA_RECOVERY_ID ?? ''
const recoverySecret = process.env.PSICO_KAFKA_RECOVERY_SECRET ?? ''
const scope = {
  installation: process.env.PSICO_KAFKA_INSTALLATION ?? '',
  merchant: process.env.PSICO_KAFKA_MERCHANT ?? '',
  group: process.env.PSICO_KAFKA_GROUP ?? '',
}
const password = process.env.PSICO_DB_RUNTIME_PASSWORD ?? ''
const validPort = (value: number) => Number.isInteger(value) && value >= 1024 && value <= 65535
if (process.env.PSICO_ENABLE_LOCAL_DEMO !== '1' || process.env.NODE_ENV === 'production'
  || process.env.DENO_DEPLOYMENT_ID || process.env.SUPABASE_URL || ![bridge, financePassword, recoverySecret].every(value => /^[a-f0-9]{64}$/.test(value)) || !password
  || ![recoveryId, scope.installation, scope.merchant, scope.group].every(value => uuid.test(value))
  || !validPort(port) || !validPort(databasePort) || !Number.isInteger(holdMinutes) || holdMinutes < 1 || holdMinutes > 120) {
  throw new Error('Servidor local desactivado o configuración inválida')
}

const sql = postgres({
  host: '127.0.0.1', port: databasePort, database: 'postgres', username: 'psico_kass_runtime', password,
  max: 6, prepare: false, connect_timeout: 4, onnotice: () => {},
})
const financeSql = postgres({
  host: '127.0.0.1', port: databasePort, database: 'postgres', username: 'psico_kass_finance',
  password: financePassword, max: 4, prepare: false, connect_timeout: 4, onnotice: () => {},
})
const devs = devsConfig(process.env, true)
const adminPassword = process.env.PSICO_ADMIN_DB_PASSWORD
const adminAuthUrl = process.env.PSICO_ADMIN_AUTH_URL
const adminSql = adminPassword && adminAuthUrl ? postgres({
  host: '127.0.0.1', port: databasePort, database: 'postgres', username: 'psico_kass_admin_runtime',
  password: adminPassword, max: 3, prepare: false, connect_timeout: 4, onnotice: () => {},
}) : undefined
const admin = adminSql && adminAuthUrl ? adminApi(adminSql, adminAuth(adminAuthUrl, '', true), scope, devs?.scope) : undefined
const handle = bookingApi(sql, financeSql, {
  holdMinutes, scope, bridge, bearer: `${recoveryId}.${recoverySecret}`,
  devs,
  origin: 'http://127.0.0.1:43871', edge: 'http://127.0.0.1:43921/functions/v1',
})

const allowedPorts = new Set([port, 43871, 42873, 5173])
function isLoopbackOrigin(origin: string) {
  try {
    const url = new URL(origin)
    return origin === url.origin && url.protocol === 'http:'
      && ['127.0.0.1', 'localhost'].includes(url.hostname) && allowedPorts.has(Number(url.port))
  } catch {
    return false
  }
}

const server = createServer(async (incoming, outgoing) => {
  let response: Response
  try {
    const target = `http://${incoming.headers.host}`
    const origin = incoming.headers.origin
    const method = incoming.method ?? 'GET'
    if (!isLoopbackOrigin(target) || (origin && origin !== target) || (method !== 'GET' && origin !== target)) {
      response = json({ error: 'origin_denied' }, 403)
    } else {
      const headers = new Headers()
      for (const [name, value] of Object.entries(incoming.headers)) {
        if (typeof value === 'string') headers.set(name, value)
        else value?.forEach(item => headers.append(name, item))
      }
      const parts: Buffer[] = []
      let length = 0
      for await (const part of incoming.iterator({ destroyOnReturn: false })) {
        const chunk = Buffer.from(part)
        length += chunk.length
        if (length <= maxBodyBytes) parts.push(chunk)
        else break
      }
      if (length > maxBodyBytes) {
        incoming.resume()
        response = json({ error: 'request_too_large' }, 413)
      }
      else if (length && (method === 'GET' || method === 'HEAD')) response = json({ error: 'invalid_request' }, 400)
      else {
        const path = incoming.url ?? '/'
        if (!path.startsWith('/') || path.startsWith('//')) response = json({ error: 'invalid_request' }, 400)
        else {
          const req = new Request(target + path, {
          method, headers, ...(length > 0 ? { body: new Uint8Array(Buffer.concat(parts)) } : {}),
        })
          response = path.startsWith('/api/admin/')
            ? admin ? await admin(req) : json({ error: 'unavailable' }, 503)
            : await handle(req, incoming.socket.remoteAddress)
        }
      }
    }
  } catch {
    response = json({ error: 'unavailable' }, 503)
  }
  if (!outgoing.destroyed) {
    outgoing.writeHead(response.status, Object.fromEntries(response.headers))
    outgoing.end(await response.text())
  }
})
server.requestTimeout = 8_000
server.listen(port, '127.0.0.1', () => console.log(`API comercial local en http://127.0.0.1:${port}/api/commercial`))
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => server.close(() => { void Promise.all([sql.end({ timeout: 4 }), financeSql.end({ timeout: 4 }), adminSql?.end({ timeout: 4 })]) }))
}
