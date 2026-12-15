import { json, uuid } from '../commercial.ts'

const productionCookie = '__Host-psico-admin'
const developmentCookie = 'psico-admin-local'
const jwt = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/

export function adminAuth(base: string, key: string, local: boolean) {
  const upstream = new URL(base)
  if (upstream.username || upstream.password || upstream.search || upstream.hash ||
    (upstream.protocol !== 'https:' && !(local && upstream.protocol === 'http:' && upstream.hostname === '127.0.0.1'))) {
    throw new Error('URL administrativa inválida')
  }
  const name = local ? developmentCookie : productionCookie
  function cookie(token: string, age: number) {
    return name + '=' + token + '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' + age + (local ? '' : '; Secure')
  }
  const tokenFrom = (request: Request) => request.headers.get('cookie')?.split(';').map(item => item.trim())
    .find(item => item.startsWith(name + '='))?.slice(name.length + 1) ?? ''

  async function auth(path: string, method: string, token?: string, body?: object) {
    return fetch(base.replace(/\/$/, '') + '/' + path, {
      method, redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(5000),
      headers: { ...(key ? { apikey: key } : {}), ...(token ? { authorization: 'Bearer ' + token } : {}),
        ...(body ? { 'content-type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    })
  }
  async function subject(token: string) {
    if (token.length > 3500 || !jwt.test(token)) return null
    const result = await auth('user', 'GET', token)
    if ([401, 403].includes(result.status)) return null
    if (!result.ok) throw new Error('Auth no disponible')
    const user = await result.json()
    return user.email_confirmed_at && !user.is_anonymous && typeof user.id === 'string' && uuid.test(user.id)
      ? user.id as string : null
  }
  async function revoke(token: string) {
    if (token.length <= 3500 && jwt.test(token)) {
      await auth('logout?scope=local', 'POST', token).catch(() => {})
    }
  }

  return {
    cookie,
    tokenFrom,
    revoke,
    subject: (request: Request) => subject(tokenFrom(request)),
    async login(email: string, password: string) {
      const result = await auth('token?grant_type=password', 'POST', undefined, { email, password })
      if (result.status === 429) return { error: 'rate_limited', status: 429 } as const
      if (result.status >= 500) return { error: 'unavailable', status: 503 } as const
      if (!result.ok) return { error: 'invalid_credentials', status: 401 } as const
      const session = await result.json()
      const id = typeof session.access_token === 'string' && await subject(session.access_token)
      if (!id || !Number.isSafeInteger(session.expires_in) || session.expires_in < 1) {
        return { error: 'invalid_credentials', status: 401 } as const
      }
      return { id, token: session.access_token as string, age: Math.min(3600, session.expires_in) }
    },
    async logout(request: Request) {
      await revoke(tokenFrom(request))
      return json({ active: false }, 200, { 'set-cookie': cookie('', 0) })
    },
  }
}
