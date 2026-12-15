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

describe('fachada Pages REST de Psico Kass', () => {
  const env = { PSICO_SUPABASE_SECRET_KEY: 'sb_secret_fixture' }

  test('no acepta otro origen, ni un pago o una confirmación mediante la API pública', async () => {
    const fetcher = vi.fn()
    vi.stubGlobal('fetch', fetcher)
    expect((await onRequest({ env, request: new Request(origin + '/api/commercial/guest', {
      method: 'POST', headers: { origin: 'https://other.example' },
    }) })).status).toBe(403)
    for (const action of ['pay', 'confirm']) {
      const path = '/api/commercial/bookings/' + sampleId + '/' + action
      expect((await onRequest({ env, request: new Request(origin + path, {
        method: 'POST', headers: { origin, cookie: '__Host-psico-rest-buyer=' + sampleId },
      }) })).status).toBe(404)
    }
    expect(fetcher).not.toHaveBeenCalled()
  })

  test('limita la lectura de cada reserva al comprador de la cookie y excluye datos de contacto', async () => {
    const upstream = vi.fn(async (_url: URL, _options: RequestInit) => Response.json([]))
    vi.stubGlobal('fetch', upstream)
    const path = '/api/commercial/bookings/' + sampleId
    expect((await onRequest({ env, request: new Request(origin + path) })).status).toBe(401)
    expect((await onRequest({ env, request: new Request(origin + path, {
      headers: { cookie: '__Host-psico-rest-buyer=' + sampleId, authorization: 'Bearer attacker' },
    }) })).status).toBe(404)
    const [url, options] = upstream.mock.calls[0]
    expect(url.origin).toBe(project)
    expect(url.searchParams.get('buyer_id')).toBe('eq.' + sampleId)
    expect(url.searchParams.get('select')).not.toMatch(/contact|audience/)
    expect(new Headers(options.headers).has('authorization')).toBe(false)
  })
})
