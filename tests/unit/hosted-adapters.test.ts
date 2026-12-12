import { afterEach, describe, expect, test, vi } from 'vitest'
import { onRequest } from '../../functions/api/commercial/[[path]]'
import { hostedCommercial } from '../../server/psico-edge'

const origin = 'https://psico-kass.pages.dev'
const project = 'https://gazyuzfdmzckxpatuxcq.supabase.co'
const upstream = project + '/functions/v1/psico-commercial'
const host = 'aws-1-sa-east-1.pooler.supabase.com'
const facade = 'a'.repeat(64)
const sampleId = '11111111-1111-1111-1111-111111111111'
const fakeDsn = (role: string) =>
  `postgresql://${role}.gazyuzfdmzckxpatuxcq:local-fixture@${host}:6543/postgres?sslmode=verify-full`
const edgeEnv = {
  SUPABASE_URL: project,
  KAFKA_DEMO_ORIGIN: origin,
  KAFKA_DEMO_POOLER_HOST: host,
  KAFKA_DEMO_BRIDGE_KEY: 'b'.repeat(64),
  KAFKA_RECOVERY_BEARER: sampleId + '.' + 'c'.repeat(64),
  PSICO_KAFKA_INSTALLATION: sampleId,
  PSICO_KAFKA_MERCHANT: sampleId,
  PSICO_KAFKA_GROUP: sampleId,
  PSICO_POOLER_CA: '-----BEGIN CERTIFICATE-----',
  PSICO_AGENDA_DATABASE_URL: fakeDsn('psico_kass_runtime'),
  PSICO_FINANCE_DATABASE_URL: fakeDsn('psico_kass_finance'),
  PSICO_FACADE_KEY: facade,
}

afterEach(() => vi.unstubAllGlobals())

describe('entrada Edge de Psico Kass', () => {
  test('exige la identidad del proyecto y un DSN restringido al rol y pooler aprobados', () => {
    expect(() => hostedCommercial({ ...edgeEnv, SUPABASE_URL: 'https://other.example' })).toThrow()
    expect(() => hostedCommercial({ ...edgeEnv, PSICO_FINANCE_DATABASE_URL: fakeDsn('postgres') })).toThrow()
    expect(() => hostedCommercial({ ...edgeEnv, PSICO_AGENDA_DATABASE_URL: fakeDsn('psico_kass_runtime').replace('verify-full', 'require') })).toThrow()
  })

  test('rechaza solicitudes sin puente, escrituras de otro origen y cuerpos excesivos', async () => {
    const edge = hostedCommercial(edgeEnv)
    const bearer = { authorization: 'Bearer ' + facade }
    expect((await edge(new Request(upstream + '/api/commercial/session'))).status).toBe(401)
    expect((await edge(new Request(upstream + '/api/commercial/redeem', {
      method: 'POST', headers: { ...bearer, origin: 'https://other.example' }, body: '{}',
    }))).status).toBe(403)
    expect((await edge(new Request(upstream + '/api/commercial/redeem', {
      method: 'POST', headers: { ...bearer, origin }, body: 'x'.repeat(2049),
    }))).status).toBe(413)
    expect(await (await edge(new Request(upstream + '/api/commercial/session', { headers: bearer }))).json())
      .toEqual({ error: 'authentication_required' })
  })
})

describe('fachada Pages de Psico Kass', () => {
  const env = { PSICO_COMMERCIAL_URL: upstream, PSICO_FACADE_KEY: facade }

  test('solo reenvía al proyecto fijo y conserva idempotencia y control de caché', async () => {
    const session = 'd'.repeat(64)
    const upstreamHeaders = new Headers({ 'retry-after': '5', 'x-private-test': 'fixture' })
    upstreamHeaders.append('set-cookie', '__cf_bm=fixture; Domain=.supabase.co; Expires=Fri, 11 Dec 2026 00:00:00 GMT')
    upstreamHeaders.append('set-cookie', `__Host-kp-demo=${session}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=3600`)
    const proxy = vi.fn(async (_url: string, _init: RequestInit) => Response.json({ ok: true }, { headers: upstreamHeaders }))
    vi.stubGlobal('fetch', proxy)
    const path = '/api/commercial/bookings?view=psico'
    const response = await onRequest({ env, request: new Request(origin + path, {
      method: 'POST', headers: { origin, 'idempotency-key': sampleId, authorization: 'Bearer attacker', cookie: `__cf_bm=fixture; __Host-kp-demo=${session}` },
    }) })
    expect(proxy).toHaveBeenCalledWith(upstream + path, expect.objectContaining({ method: 'POST', redirect: 'manual' }))
    const forwarded = proxy.mock.calls[0][1].headers as Headers
    expect(forwarded.get('authorization')).toBe('Bearer ' + facade)
    expect(forwarded.get('idempotency-key')).toBe(sampleId)
    expect(forwarded.get('cookie')).toBe(`__Host-kp-demo=${session}`)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(response.headers.get('retry-after')).toBe('5')
    expect(response.headers.getSetCookie()).toEqual([
      `__Host-kp-demo=${session}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=3600`,
    ])
    expect(response.headers.has('x-private-test')).toBe(false)
  })

  test('rechaza redirecciones sin reenviar el puente ni la sesión', async () => {
    const proxy = vi.fn(async () => Response.json({ error: 'moved' }, {
      status: 307, headers: { location: 'https://other.example/' },
    }))
    vi.stubGlobal('fetch', proxy)
    const response = await onRequest({ env, request: new Request(origin + '/api/commercial/session') })
    expect(response.status).toBe(503)
    expect(response.headers.has('location')).toBe(false)
    expect(proxy).toHaveBeenCalledTimes(1)
  })

  test('rechaza otro origen y endpoints de configuración alternativos', async () => {
    const proxy = vi.fn()
    vi.stubGlobal('fetch', proxy)
    expect((await onRequest({ env, request: new Request(origin + '/api/commercial/redeem', { method: 'POST' }) })).status).toBe(403)
    expect((await onRequest({
      env: { ...env, PSICO_COMMERCIAL_URL: 'https://other.example' },
      request: new Request(origin + '/api/commercial/session'),
    })).status).toBe(503)
    expect(proxy).not.toHaveBeenCalled()
  })
})
