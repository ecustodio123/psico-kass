interface Environment {
  PSICO_COMMERCIAL_URL: string
  PSICO_FACADE_KEY: string
}

const origin = 'https://psico-kass.pages.dev'
const upstream = 'https://gazyuzfdmzckxpatuxcq.supabase.co/functions/v1/psico-commercial'
const allowed = ['content-type', 'idempotency-key', 'origin']
const responseHeaders = ['content-type', 'retry-after', 'www-authenticate']
const cookieName = '__Host-kp-demo'
const incomingSession = /(?:^|;\s*)__Host-kp-demo=([a-f0-9]{64})(?=;|$)/
const outgoingSession = /^__Host-kp-demo=([a-f0-9]{64}|)(?=;|$)/
const authName = '__Host-psico-auth'
const jwt = '[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+'
const incomingAuth = new RegExp('(?:^|;\\s*)' + authName + '=(' + jwt + ')(?=;|$)')
const outgoingAuth = new RegExp('^' + authName + '=(' + jwt + '|)(?=;|$)')
function error(name: string, status: number) {
  return Response.json({ error: name }, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } })
}

export async function onRequest({ request, env }: { request: Request; env: Environment }) {
  const url = new URL(request.url)
  const claimedOrigin = request.headers.get('origin')
  if (url.origin !== origin || claimedOrigin && claimedOrigin !== origin || request.method !== 'GET' && claimedOrigin !== origin) {
    return error('origin_denied', 403)
  }
  if (request.method !== 'GET' && request.method !== 'POST') return error('method_not_allowed', 405)
  if (!/^\/api\/(?:commercial|kafka-pay)\/[a-z0-9/-]+$/i.test(url.pathname) || url.pathname.includes('//')) return error('not_found', 404)
  if (env.PSICO_COMMERCIAL_URL !== upstream || !/^[a-f0-9]{64}$/.test(env.PSICO_FACADE_KEY)) return error('unavailable', 503)
  const headers = new Headers({ authorization: 'Bearer ' + env.PSICO_FACADE_KEY })
  for (const key of allowed) {
    const value = request.headers.get(key)
    if (value) headers.set(key, value)
  }
  const clientIp = request.headers.get('CF-Connecting-IP')
  if (clientIp) headers.set('x-psico-client-ip', clientIp)
  const incoming = request.headers.get('cookie') ?? ''
  const session = incomingSession.exec(incoming)
  const auth = incomingAuth.exec(incoming)
  const cookiesToSend = [session && `${cookieName}=${session[1]}`,
    auth && auth[1].length <= 3000 && `${authName}=${auth[1]}`].filter(Boolean)
  if (cookiesToSend.length) headers.set('cookie', cookiesToSend.join('; '))

  try {
    const response = await fetch(upstream + url.pathname + url.search, {
      method: request.method, headers, body: request.body, redirect: 'manual',
    })
    if (response.status >= 300 && response.status < 400) return error('unavailable', 503)
    if (!response.headers.get('content-type')?.includes('application/json')) return error('unavailable', 503)
    const forwarded = new Headers({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' })
    for (const key of responseHeaders) {
      const value = response.headers.get(key)
      if (value) forwarded.set(key, value)
    }
    // Workers exposes getAll for Set-Cookie. Reading with get may fold unrelated
    // gateway cookies into the __Host cookie and cause the browser to reject it.
    const upstreamHeaders = response.headers as Headers & { getAll?: (name: string) => string[] }
    const cookies = upstreamHeaders.getAll?.('Set-Cookie') ?? upstreamHeaders.getSetCookie()
    const updatedSession = cookies.map(cookie => outgoingSession.exec(cookie)).find(Boolean)
    if (updatedSession) {
      const value = updatedSession[1]
      forwarded.set('set-cookie', `${cookieName}=${value}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${value ? 3600 : 0}`)
    }
    for (const cookie of cookies) {
      const updatedAuth = outgoingAuth.exec(cookie)
      if (!updatedAuth || updatedAuth[1].length > 3000) continue
      const expires = Number(/(?:^|;\s*)Max-Age=(\d+)(?=;|$)/i.exec(cookie)?.[1])
      if (!Number.isSafeInteger(expires) || expires > 3600) continue
      forwarded.append('set-cookie', `${authName}=${updatedAuth[1]}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${expires}`)
    }
    return new Response(response.body, { status: response.status, headers: forwarded })
  } catch {
    return error('unavailable', 503)
  }
}
