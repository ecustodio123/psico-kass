import { expect, test, type Page } from '@playwright/test'
import { createHmac } from 'node:crypto'
import { mkdir } from 'node:fs/promises'
import { localAdmin, presenterCode } from '../support/demo'
import type { Availability, CommercialBooking, CommercialService } from '../../shared/commercial'

const origin = 'http://127.0.0.1:43871'
const headers = { origin }
const shots = '.hallmark/shots/psico-8'
const admin = localAdmin()
test.skip(process.env.PSICO_DEVS_E2E !== '1', 'Requiere el Installer y el fixture local de PSICO-8')
test.beforeAll(async () => {
  const bridge = process.env.KAFKA_DEMO_BRIDGE_KEY!
  const loopback = createHmac('sha256', bridge).update('psico-public:127.0.0.1').digest('hex')
  // Consecutive local test runs share the same socket address. Expire only its fixture windows.
  await admin`update psico_kass.public_booking_limits set expires_at=clock_timestamp()
    where fingerprint=${loopback} and lane in ('guest_ip','hold_ip')`
})
test.afterAll(() => admin.end())

async function open(page: Page) {
  const external: string[] = []
  await page.route('https://**/*', route => {
    external.push(new URL(route.request().url()).hostname)
    return route.abort()
  })
  await page.goto('/reservar')
  await expect(page.getByRole('table', { name: /Calendario/ })).toBeVisible()
  const [service] = await page.request.get('/api/commercial/services').then(r => r.json()) as CommercialService[]
  const availability = await page.request.get('/api/commercial/availability?' + new URLSearchParams({
    serviceId: service.id, professionalId: service.professionalId,
  })).then(r => r.json()) as Availability
  const slot = availability.slots.find(item => item.date > availability.today && item.status === 'available')!
  expect(slot).toBeTruthy()
  const date = new Date(slot.date + 'T12:00:00Z')
  const monthName = new Intl.DateTimeFormat('es-PE', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(date)
  const dayName = new Intl.DateTimeFormat('es-PE', { dateStyle: 'full', timeZone: 'UTC' }).format(date)
  const month = page.getByRole('heading', { name: monthName, exact: false })
  for (let i = 0; i < 3 && !await month.isVisible(); i++) await page.getByRole('button', { name: 'Mes siguiente' }).click()
  await page.getByRole('button', { name: dayName, exact: true }).click()
  await page.getByRole('button', { name: slot.time, exact: true }).click()
  await page.getByRole('button', { name: 'Continuar', exact: true }).click()
  await page.getByLabel('Nombre completo').fill('Ana Ejemplo')
  await page.getByLabel('Correo electrónico').fill('ana@example.test')
  await page.getByLabel('Número de contacto').fill('900000000')
  await page.getByLabel(/soy mayor de edad/i).check()
  await page.getByRole('checkbox', { name: /datos ficticios/i }).check()
  await page.getByRole('button', { name: 'Revisar y continuar' }).click()
  await expect(page.getByRole('button', { name: 'Simular pago con tarjeta' })).toBeVisible()
  await expect(page.getByText(/Total autorizado/)).toBeVisible()
  const booking = await page.request.get('/api/commercial/bookings').then(r => r.json()) as CommercialBooking
  expect(booking.amountMinor).toBe(6000)
  expect(booking.currency).toBe('PEN')
  expect(external).toEqual([])
  await expect(page.getByText('Yape', { exact: true })).toHaveCount(0)
  return booking
}

test('tarjeta DEVS local, confirmación idempotente y recuperación al recargar', async ({ page, browser }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const booking = await open(page)
  const path = '/api/kafka-pay/checkout/' + booking.id
  const another = await browser.newContext({ baseURL: origin })
  try {
    expect((await another.request.get(path)).status()).toBe(401)
    expect((await another.request.post('/api/commercial/guest', { headers })).ok()).toBeTruthy()
    expect((await another.request.get(path)).status()).toBe(404)
  } finally { await another.close() }
  expect((await page.request.get('/api/commercial/bookings/' + booking.id + '/checkout')).status()).toBe(409)
  await mkdir(shots, { recursive: true })
  await page.screenshot({ path: shots + '/checkout-mobile.png', fullPage: true })
  const pay = page.waitForResponse(r => r.url().endsWith(path) && r.request().method() === 'POST')
  await page.getByRole('button', { name: 'Simular pago con tarjeta' }).click()
  const result = await pay
  expect(result.status()).toBe(200)
  await expect(page.getByRole('heading', { name: 'Tu cita está confirmada' })).toBeVisible()
  const previous = await page.request.get('/api/commercial/bookings/' + booking.id).then(r => r.json()) as CommercialBooking
  const replay = await page.request.post(path, { headers: { ...headers, 'idempotency-key': result.request().headers()['idempotency-key'] },
    data: result.request().postDataJSON() })
  expect([200, 409]).toContain(replay.status())
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Tu cita está confirmada' })).toBeVisible()
  const current = await page.request.get('/api/commercial/bookings/' + booking.id).then(r => r.json()) as CommercialBooking
  expect(current.confirmationReference).toBe(previous.confirmationReference)
  await page.screenshot({ path: shots + '/confirmacion-mobile.png', fullPage: true })
})

test('verificación interrumpida, expiración y reasignación consentida con sesión del comprador cerrada', async ({ page, browser }) => {
  const booking = await open(page)
  await page.getByLabel('Resultado simulado').selectOption('3')
  await page.getByRole('button', { name: 'Simular pago con tarjeta' }).click()
  await expect(page.getByRole('button', { name: 'Consultar estado' })).toBeVisible()
  expect((await page.request.post('/api/commercial/bookings/' + booking.id + '/cancel', { headers })).status()).toBe(409)
  await admin`update psico_kass.allocations set expires_at=clock_timestamp()-interval '1 second' where booking_id=${booking.id}::uuid`
  await page.request.post('/api/commercial/logout', { headers })
  const operator = await browser.newContext({ baseURL: origin })
  try {
    const signed = await operator.request.post('/api/commercial/redeem', { headers, data: { invite: await presenterCode(admin) } })
    expect(signed.ok()).toBeTruthy()
    const base = '/api/kafka-pay/presenter/bookings/' + booking.id
    const recovery = await operator.request.post(base + '/reconcile', { headers })
    expect(recovery.ok()).toBeTruthy()
    expect((await recovery.json()).status).toBe('paid_pending_resolution')
    const first = new Date(Date.parse(booking.date + 'T12:00:00Z') + 7 * 86_400_000)
    const replacement = { date: first.toISOString().slice(0, 10), time: booking.time }
    expect((await operator.request.post(base + '/reassign', { headers, data: { ...replacement, consent: false } })).status()).toBe(400)
    const accepted = await operator.request.post(base + '/reassign', { headers, data: { ...replacement, consent: true } })
    expect(accepted.ok()).toBeTruthy()
    expect((await accepted.json()).status).toBe('confirmed')
    expect((await operator.request.post(base + '/reassign', { headers, data: { ...replacement, consent: true } })).status()).toBe(409)
  } finally { await operator.close() }
})

for (const [scenario, code] of [['1', 'declined'], ['2', 'unknown']] as const) {
  test(`tarjeta DEVS con resultado ${code} sin segundo despacho`, async ({ page }) => {
    const booking = await open(page)
    await page.getByLabel('Resultado simulado').selectOption(scenario)
    const endpoint = '/api/kafka-pay/checkout/' + booking.id
    const response = page.waitForResponse(r => r.url().endsWith(endpoint) && r.request().method() === 'POST')
    await page.getByRole('button', { name: 'Simular pago con tarjeta' }).click()
    const result = await response
    expect((await result.json()).state).toBe(code)
    expect((await page.request.get(endpoint).then(r => r.json())).state).toBe(code)
    expect((await page.request.get('/api/commercial/bookings/' + booking.id).then(r => r.json())).status).toBe('held')
    if (code === 'declined') expect((await page.request.post('/api/commercial/bookings/' + booking.id + '/cancel', { headers })).status()).toBe(200)
    else expect((await page.request.post('/api/commercial/bookings/' + booking.id + '/cancel', { headers })).status()).toBe(409)
  })
}
