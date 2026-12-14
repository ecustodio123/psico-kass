import postgres from 'postgres'
import { json, maxBodyBytes, uuid } from '../commercial.ts'
import { adminApi } from './api.ts'
import { adminAuth } from './auth.ts'

const ref = 'gazyuzfdmzckxpatuxcq'
const projectUrl = 'https://' + ref + '.supabase.co'
const origin = 'https://psico-kass.pages.dev'
const previewOrigin = 'https://demo-admin.psico-kass.pages.dev'
const pooler = 'aws-1-sa-east-1.pooler.supabase.com'
const route = /^\/(?:functions\/v1\/)?psico-admin(\/api\/admin\/[a-z0-9/-]+)$/

function scope(input: string) {
  const [installation, merchant, group, ...extra] = input.split(',')
  if (extra.length || ![installation, merchant, group].every(value => uuid.test(value))) {
    throw new Error('Alcance administrativo inválido')
  }
  return { installation, merchant, group }
}

function matchesBearer(header: string | null, key: string) {
  const expected = 'Bearer ' + key
  if (!header || header.length !== expected.length) return false
  let difference = 0
  for (let i = 0; i < header.length; i++) difference |= header.charCodeAt(i) ^ expected.charCodeAt(i)
  return difference === 0
}

async function readBody(request: Request) {
  if (!request.body) return undefined
  const reader = request.body.getReader()
  const bytes = new Uint8Array(maxBodyBytes)
  let size = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) return bytes.slice(0, size)
      if (size + value.length > bytes.length) {
        await reader.cancel()
        return null
      }
      bytes.set(value, size)
      size += value.length
    }
  } finally {
    reader.releaseLock()
  }
}

export function hostedAdmin(env: Record<string, string | undefined>) {
  const facade = env.PSICO_ADMIN_FACADE_KEY ?? ''
  const authKey = env.PSICO_ADMIN_AUTH_PUBLISHABLE_KEY ?? ''
  const ca = (env.PSICO_ADMIN_POOLER_CA ?? '').replaceAll('\\n', '\n')
  const excluded = (env.PSICO_ADMIN_EXCLUDED_BUYER_IDS ?? '').split(',')
  const mock = scope(env.PSICO_ADMIN_MOCK_SCOPE ?? '')
  const devs = env.PSICO_ADMIN_DEVS_SCOPE ? scope(env.PSICO_ADMIN_DEVS_SCOPE) : undefined
  const dsn = new URL(env.PSICO_ADMIN_DATABASE_URL ?? 'about:blank')
  if (env.SUPABASE_URL !== projectUrl || !/^[a-f0-9]{64}$/.test(facade) || !/^sb_publishable_[\w-]+$/.test(authKey) ||
    !ca.startsWith('-----BEGIN CERTIFICATE-----') || !excluded.every(value => uuid.test(value)) ||
    dsn.protocol !== 'postgresql:' || dsn.hostname !== pooler || dsn.port !== '5432' ||
    dsn.username !== 'psico_kass_admin_runtime.' + ref || !dsn.password || dsn.pathname !== '/postgres' ||
    dsn.search !== '?sslmode=verify-full' || dsn.hash) {
    throw new Error('Configuración administrativa remota inválida')
  }

  const sql = postgres(dsn.toString(), {
    max: 2, prepare: false, connect_timeout: 4, idle_timeout: 10, onnotice: () => {},
    ssl: { ca, rejectUnauthorized: true, servername: pooler },
  })
  const handle = adminApi(sql, adminAuth(projectUrl + '/auth/v1', authKey, false), mock, devs, excluded)
  return async (request: Request) => {
    if (!matchesBearer(request.headers.get('authorization'), facade)) return json({ error: 'unauthorized' }, 401)
    const { pathname, search } = new URL(request.url)
    const path = route.exec(pathname)?.[1]
    if (!path || path.includes('//')) return json({ error: 'not_found' }, 404)
    const method = request.method
    if (!['GET', 'POST', 'PATCH', 'DELETE'].includes(method)) return json({ error: 'method_not_allowed' }, 405)
    const target = request.headers.get('x-psico-admin-origin') ?? origin
    const source = request.headers.get('origin')
    if (![origin, previewOrigin].includes(target) || ((source || method !== 'GET') && source !== target)) {
      return json({ error: 'origin_denied' }, 403)
    }
    if (target === previewOrigin && method !== 'GET' &&
      !(method === 'POST' && ['/api/admin/login', '/api/admin/logout'].includes(path))) {
      return json({ error: 'method_not_allowed' }, 405)
    }
    try {
      const body = await readBody(request)
      if (body === null) return json({ error: 'request_too_large' }, 413)
      return await handle(new Request(target + path + search, { method, headers: request.headers, body }))
    } catch {
      return json({ error: 'unavailable' }, 503)
    }
  }
}
