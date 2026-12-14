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
  const session = incomingSession.exec(request.headers.get('cookie') ?? '')
  if (session) headers.set('cookie', `${cookieName}=${session[1]}`)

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
    return new Response(response.body, { status: response.status, headers: forwarded })
  } catch {
    return error('unavailable', 503)
  }
}
