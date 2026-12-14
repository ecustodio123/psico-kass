import { json, uuid } from './commercial.ts'
import type { Actor } from './finance-store.ts'

const cookieName = '__Host-psico-auth'
const jwt = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/
const readToken = (request: Request) => request.headers.get('cookie')?.split(';').map(part => part.trim())
  .find(part => part.startsWith(cookieName + '='))?.slice(cookieName.length + 1) ?? ''
export const authCookie = (token: string, age: number) =>
  `${cookieName}=${token}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${age}`

export function supabaseBuyer(project: string, key: string, presenterId?: string) {
  if (!key || presenterId && !uuid.test(presenterId)) throw new Error('Configuración Auth inválida')
  async function auth(path: string, input?: object, token?: string) {
    return fetch(project + '/auth/v1/' + path, {
      method: input ? 'POST' : 'GET', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(5000),
      headers: { apikey: key, ...(token ? { authorization: 'Bearer ' + token } : {}),
        ...(input ? { 'content-type': 'application/json' } : {}) },
      ...(input ? { body: JSON.stringify(input) } : {}),
    })
  }
  async function getUser(token: string): Promise<Actor | null> {
    if (token.length > 3000 || !jwt.test(token)) return null
    const response = await auth('user', undefined, token)
    if (response.status === 401 || response.status === 403) return null
    if (!response.ok) throw new Error('Auth no disponible')
    const user = await response.json()
    if (!user?.email_confirmed_at || user.is_anonymous || typeof user.id !== 'string' || !uuid.test(user.id)
      || typeof user.email !== 'string') return null
    return { subject: user.id, role: user.id === presenterId ? 'presenter' : 'buyer', email: user.email }
  }
  async function sessionResponse(response: Response) {
    if (response.status === 429) return json({ error: 'rate_limited' }, 429)
    if (response.status >= 500) return json({ error: 'unavailable' }, 503)
    if (!response.ok) return json({ error: 'authentication_required' }, 401)
    const session = await response.json()
    const actor = typeof session.access_token === 'string' && await getUser(session.access_token)
    if (!actor) return json({ error: 'authentication_required' }, 401)
    const age = Number(session.expires_in)
    if (!Number.isFinite(age) || age < 1) return json({ error: 'authentication_required' }, 401)
    return json({ role: actor.role }, 200, { 'Set-Cookie': authCookie(session.access_token, Math.min(3600, Math.floor(age))) })
  }
  return {
    session: (request: Request) => getUser(readToken(request)),
    async login(request: Request) {
      if (request.headers.get('content-type')?.split(';')[0] !== 'application/json') return json({ error: 'invalid_request' }, 400)
      const input = await request.json().catch(() => null)
      if (!input || Object.keys(input).length !== 2 || typeof input.email !== 'string'
        || input.email.length > 254 || typeof input.password !== 'string' || input.password.length > 256 || !input.password) {
        return json({ error: 'invalid_request' }, 400)
      }
      return await sessionResponse(await auth('token?grant_type=password', { email: input.email.trim(), password: input.password }))
    },
    logout: () => json({ active: false }, 200, { 'Set-Cookie': authCookie('', 0) }),
  }
}
