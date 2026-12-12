import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto'
import { createServer } from 'node:http'
import postgres from 'postgres'
import { commercialHandler, json, maxBodyBytes, uuid } from './commercial.ts'
import { commercialRepository } from './repository.ts'

const port = Number(process.env.PSICO_API_PORT ?? 43919)
const databasePort = Number(process.env.PSICO_DB_PORT ?? 55493)
const holdMinutes = Number(process.env.PSICO_HOLD_MINUTES ?? 10)
const key = process.env.PSICO_SESSION_KEY ?? ''
const password = process.env.PSICO_DB_RUNTIME_PASSWORD ?? ''
const validPort = (value: number) => Number.isInteger(value) && value >= 1024 && value <= 65535
if (process.env.PSICO_ENABLE_LOCAL_DEMO !== '1' || process.env.NODE_ENV === 'production'
  || process.env.DENO_DEPLOYMENT_ID || process.env.SUPABASE_URL || !/^[a-f0-9]{64}$/.test(key) || !password
  || !validPort(port) || !validPort(databasePort) || !Number.isInteger(holdMinutes) || holdMinutes < 1 || holdMinutes > 120) {
  throw new Error('Servidor local desactivado o configuración inválida')
}

const sql = postgres({
  host: '127.0.0.1', port: databasePort, database: 'psico_kass', username: 'psico_kass_runtime', password,
  max: 6, prepare: false, connect_timeout: 4, onnotice: () => {},
})
const lifetime = 86_400
const cookieName = 'psico-local-session'
const sign = (data: string) => createHmac('sha256', Buffer.from(key, 'hex')).update(data).digest()

function subject(request: Request) {
  const cookie = request.headers.get('cookie')?.split(';').map(value => value.trim())
    .find(value => value.startsWith(cookieName + '='))?.slice(cookieName.length + 1) ?? ''
  const [id, expires, signature, ...extra] = cookie.split('.')
  if (extra.length || !uuid.test(id) || !/^[0-9]{10,11}$/.test(expires)
    || Number(expires) <= Date.now() / 1000 || !/^[0-9a-f]{64}$/.test(signature)) return null
  return timingSafeEqual(sign(`${id}.${expires}`), Buffer.from(signature, 'hex')) ? id : null
}

const handle = commercialHandler(commercialRepository(sql, holdMinutes), {
  subject,
  bootstrap() {
    const data = `${randomUUID()}.${Math.floor(Date.now() / 1000) + lifetime}`
    const cookie = `${cookieName}=${data}.${sign(data).toString('hex')}; Path=/api/commercial; HttpOnly; SameSite=Strict; Max-Age=${lifetime}`
    return json({ active: true }, 200, { 'Set-Cookie': cookie })
  },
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
  process.once(signal, () => server.close(() => { void sql.end({ timeout: 4 }) }))
}
