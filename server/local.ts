import { createServer } from 'node:http'
import postgres from 'postgres'
import { commercialHandler, json, maxBodyBytes, uuid } from './commercial.ts'
import { commercialRepository } from './repository.ts'
import { hostedDemo } from './hosted-demo.ts'
import { financeStore } from './finance-store.ts'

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
const demo = hostedDemo(financeStore(financeSql, scope), bridge, `${recoveryId}.${recoverySecret}`)
const agenda = commercialHandler(commercialRepository(sql, holdMinutes), {
  async subject(request) {
    const identity = await demo.identity(request)
    return identity?.actor.role === 'buyer' ? identity.actor.subject : null
  },
})
const handle = (request: Request) => demo.handle(request, agenda)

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
        else response = await handle(new Request(target + path, {
          method, headers, ...(length > 0 ? { body: new Uint8Array(Buffer.concat(parts)) } : {}),
        }))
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
  process.once(signal, () => server.close(() => { void Promise.all([sql.end({ timeout: 4 }), financeSql.end({ timeout: 4 })]) }))
}
