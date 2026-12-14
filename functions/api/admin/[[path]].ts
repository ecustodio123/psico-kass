const origin = 'https://psico-kass.pages.dev'
const previewOrigin = 'https://demo-admin.psico-kass.pages.dev'
const upstream = 'https://gazyuzfdmzckxpatuxcq.supabase.co/functions/v1/psico-admin'
const cookie = /(?:^|;\s*)(__Host-psico-admin=[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)(?=;|$)/
const updatedCookie = /^__Host-psico-admin=(?:[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)?; Path=\/; HttpOnly; SameSite=Strict; Max-Age=\d{1,4}; Secure$/
const responseHeaders = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }

function error(code: string, status: number) {
  return Response.json({ error: code }, { status, headers: responseHeaders })
}

export async function onRequest({ request, env }: {
  request: Request
  env: { PSICO_ADMIN_FACADE_KEY?: string; PSICO_ADMIN_ORIGIN?: string }
}) {
  const url = new URL(request.url)
  const method = request.method
  const source = request.headers.get('origin')
  const expectedOrigin = env.PSICO_ADMIN_ORIGIN ?? origin
  if (![origin, previewOrigin].includes(expectedOrigin) || url.origin !== expectedOrigin ||
    ((source || method !== 'GET') && source !== expectedOrigin)) return error('origin_denied', 403)
  if (!['GET', 'POST', 'PATCH', 'DELETE'].includes(method)) return error('method_not_allowed', 405)
  if (!/^\/api\/admin\/[a-z0-9/-]+$/.test(url.pathname) || url.pathname.includes('//')) return error('not_found', 404)
  if (!env.PSICO_ADMIN_FACADE_KEY || !/^[a-f0-9]{64}$/.test(env.PSICO_ADMIN_FACADE_KEY)) return error('unavailable', 503)
  const headers = new Headers({ authorization: 'Bearer ' + env.PSICO_ADMIN_FACADE_KEY, 'x-psico-admin-origin': expectedOrigin })
  const contentType = request.headers.get('content-type')
  const session = cookie.exec(request.headers.get('cookie') ?? '')?.[1]
  if (contentType) headers.set('content-type', contentType)
  if (source) headers.set('origin', source)
  if (session && session.length <= 3550) headers.set('cookie', session)
  try {
    const response = await fetch(upstream + url.pathname + url.search, {
      method, headers, body: request.body, redirect: 'manual',
    })
    if ((response.status >= 300 && response.status < 400) || !response.headers.get('content-type')?.includes('application/json')) {
      return error('unavailable', 503)
    }
    const outgoing = new Headers({ ...responseHeaders, 'Content-Type': 'application/json' })
    const setCookie = response.headers.get('set-cookie')
    if (setCookie && setCookie.length <= 3700 && updatedCookie.test(setCookie)) outgoing.set('set-cookie', setCookie)
    return new Response(response.body, { status: response.status, headers: outgoing })
  } catch {
    return error('unavailable', 503)
  }
}
