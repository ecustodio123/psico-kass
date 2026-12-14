import { expect, test } from '@playwright/test'
import { createHmac, randomBytes } from 'node:crypto'
import { mkdir, readFile } from 'node:fs/promises'
import type { AdminAvailability, AdminService } from '../../shared/admin/types'
import type { Availability, CommercialBooking } from '../../shared/commercial'
import { localAdmin } from '../support/demo'

const origin = 'http://127.0.0.1:43871'
const headers = { origin }
const shots = '.hallmark/shots/admin-mvp/'
test.skip(process.env.PSICO_ADMIN_E2E !== '1', 'Requiere Supabase Auth local y el panel habilitado')

test('administra el catálogo, la disponibilidad y las reservas sin acceder al ledger', async ({ page, browser }) => {
  const db = localAdmin()
  const authUrl = 'http://127.0.0.1:43927'
  const { jwtKey } = JSON.parse(await readFile('.psico-local/admin/private.json', 'utf8'))
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')
  const token = part({ alg: 'HS256', typ: 'JWT' }) + '.' + part({ role: 'service_role', exp: Math.floor(Date.now() / 1000) + 300 })
  const signed = token + '.' + createHmac('sha256', jwtKey).update(token).digest('base64url')
  const authHeaders = { authorization: 'Bearer ' + signed, 'content-type': 'application/json' }
  const fakeEmail = 'sin-acceso-' + randomBytes(5).toString('hex') + '@psicokass.example'
  const fakePassword = randomBytes(32).toString('hex')
  const serviceName = 'Sesión de prueba ' + randomBytes(3).toString('hex')
  const adminPassword = (await readFile('.psico-local/admin/login-password', 'utf8')).trim()
  const buyer = await browser.newContext({ baseURL: origin })
  let deniedUser: string | undefined
  let weekday: number | undefined
  let original: AdminAvailability['weekly'] = []
  let exception: string | undefined
  let draftId: string | undefined
  try {
    await mkdir(shots, { recursive: true })
    await page.setViewportSize({ width: 1440, height: 980 })
    expect((await page.request.get('/api/admin/services')).status()).toBe(401)
    await page.goto('/admin/citas')
    await expect(page).toHaveURL(/\/admin\/login$/)
    await page.screenshot({ path: shots + 'acceso.png', fullPage: true })

    const denied = await fetch(authUrl + '/admin/users', { method: 'POST', headers: authHeaders,
      body: JSON.stringify({ email: fakeEmail, password: fakePassword, email_confirm: true }) })
    expect(denied.ok).toBeTruthy()
    deniedUser = (await denied.json()).id
    expect((await page.request.post('/api/admin/login', { headers, data: { email: fakeEmail, password: fakePassword } })).status()).toBe(403)
    expect((await page.request.post('/api/admin/login', { headers, data: { email: fakeEmail, password: 'incorrecta' } })).status()).toBe(401)

    await page.getByLabel('Correo electrónico').fill('tester@psicokass.example')
    await page.getByLabel('Contraseña').fill(adminPassword)
    await page.getByRole('button', { name: 'Ingresar' }).click()
    await expect(page.getByRole('heading', { name: 'Hola, Kassandra' })).toBeVisible()
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Hola, Kassandra' })).toBeVisible()
    const cookie = (await page.context().cookies()).find(item => item.name === 'psico-admin-local')
    expect(cookie?.httpOnly).toBe(true)
    expect(cookie?.sameSite).toBe('Strict')
    expect(await page.evaluate(() => document.cookie)).not.toContain('psico-admin')
    await page.screenshot({ path: shots + 'inicio.png', fullPage: true })
    expect((await page.request.post('/api/admin/services', { headers: { origin: 'https://example.test' }, data: {} })).status()).toBe(403)

    const authOnly = await fetch(authUrl + '/token?grant_type=password', { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: fakeEmail, password: fakePassword }) })
    expect(authOnly.ok).toBeTruthy()
    const other = await browser.newContext({ baseURL: origin })
    try {
      const { access_token: accessToken } = await authOnly.json()
      await other.addCookies([{ name: 'psico-admin-local', value: accessToken, url: origin, httpOnly: true }])
      expect((await other.request.get('/api/admin/payments')).status()).toBe(403)
    } finally { await other.close() }

    await page.getByRole('link', { name: 'Servicios', exact: true }).click()
    await page.getByRole('button', { name: 'Nuevo servicio' }).click()
    await page.getByLabel('Nombre', { exact: true }).fill(serviceName)
    await page.getByLabel('Descripción breve').fill('Servicio sintético para validar el catálogo.')
    await page.getByLabel('Precio en soles').fill('75')
    await page.getByLabel('Duración (min)', { exact: true }).fill('50')
    await page.getByLabel('Pausa entre sesiones (min)', { exact: true }).fill('10')
    await page.getByRole('button', { name: 'Guardar servicio' }).click()
    const editService = page.getByRole('button', { name: 'Editar ' + serviceName })
    await expect(editService).toBeVisible()
    const service = (await page.request.get('/api/admin/services').then(r => r.json()) as AdminService[])
      .find(row => row.name === serviceName)
    expect(service).toMatchObject({ price_minor: 7500, active: false })
    draftId = service!.id
    await editService.click()
    await page.getByLabel('Activar en el calendario público').check()
    await page.getByRole('button', { name: 'Guardar servicio' }).click()
    await expect(page.getByRole('alert')).toContainText('precio debe coincidir con el vigente en el checkout')
    await page.getByLabel('Precio en soles').fill('60')
    await page.getByRole('button', { name: 'Guardar servicio' }).click()
    await expect(editService).toBeVisible()
    await page.screenshot({ path: shots + 'servicios.png', fullPage: true })

    const loopback = createHmac('sha256', process.env.KAFKA_DEMO_BRIDGE_KEY!).update('psico-public:127.0.0.1').digest('hex')
    await db`update psico_kass.public_booking_limits set expires_at=clock_timestamp()
      where fingerprint=${loopback} and lane in ('guest_ip','hold_ip')`
    expect((await buyer.request.post('/api/commercial/guest', { headers })).status()).toBe(200)
    const catalog = await buyer.request.get('/api/commercial/services').then(r => r.json())
    expect(catalog).toContainEqual(expect.objectContaining({ id: draftId, priceMinor: 6000 }))
    const primary = catalog.find((item: { id: string }) => item.id === 'individual-online')
    const availabilityUrl = '/api/commercial/availability?' + new URLSearchParams({
      serviceId: primary.id, professionalId: primary.professionalId,
    })
    const calendar = () => buyer.request.get(availabilityUrl).then(r => r.json()) as Promise<Availability>
    const terms = await calendar()
    const day = terms.slots.filter(slot => slot.status === 'available').at(-1)!.date
    weekday = new Date(day + 'T12:00:00Z').getUTCDay() || 7
    const scheduled = () => page.request.get('/api/admin/availability').then(r => r.json()) as Promise<AdminAvailability>
    original = (await scheduled()).weekly.filter(row => row.weekday === weekday)
    expect((await page.request.post('/api/admin/weekly', { headers, data: { weekday, intervals: [
      { opens: '08:00', closes: '10:00' }, { opens: '09:00', closes: '12:00' },
    ] } })).status()).toBe(409)
    expect((await scheduled()).weekly.filter(row => row.weekday === weekday)).toEqual(original)
    expect((await page.request.post('/api/admin/weekly', { headers, data: { weekday, intervals: [
      { opens: '08:00', closes: '12:00' }, { opens: '14:00', closes: '18:00' },
    ] } })).status()).toBe(200)
    expect((await calendar()).slots.filter(slot => slot.date === day).map(slot => slot.time))
      .toEqual(['08:00', '09:00', '10:00', '11:00', '14:00', '15:00', '16:00', '17:00'])
    await page.getByRole('link', { name: 'Disponibilidad', exact: true }).click()
    await page.getByRole('button', { name: 'Nuevo bloqueo' }).click()
    await page.getByLabel('Fecha del bloqueo').fill(day)
    await page.getByLabel('Motivo').fill('Bloqueo sintético')
    await page.getByRole('button', { name: 'Guardar bloqueo' }).click()
    await expect(page.getByText('Bloqueo sintético', { exact: true })).toBeVisible()
    exception = (await scheduled()).exceptions.find(row => row.reason === 'Bloqueo sintético')!.id
    expect((await calendar()).slots.filter(slot => slot.date === day).every(slot => slot.status === 'blocked')).toBeTruthy()
    await page.screenshot({ path: shots + 'disponibilidad.png', fullPage: true })
    expect((await page.request.delete('/api/admin/exceptions/' + exception, { headers })).status()).toBe(200)
    exception = undefined

    const hold = async (time: string) => {
      const response = await buyer.request.post('/api/commercial/bookings', {
        headers: { ...headers, 'idempotency-key': crypto.randomUUID() },
        data: { serviceId: primary.id, professionalId: primary.professionalId, date: day, time },
      })
      expect(response.status()).toBe(200)
      return response.json() as Promise<CommercialBooking>
    }
    const reservation = await hold('08:00')
    const modify = await page.request.post('/api/admin/services', { headers, data: {
      id: primary.id, name: primary.name, description: '', price_minor: 6000, duration_minutes: 45, buffer_minutes: 10, active: true,
    } })
    expect(modify.status()).toBe(409)
    expect((await modify.json()).error).toBe('service_in_use')
    const collisionBuyer = await browser.newContext({ baseURL: origin })
    try {
      expect((await collisionBuyer.request.post('/api/commercial/guest', { headers })).status()).toBe(200)
      const conflict = await collisionBuyer.request.post('/api/commercial/bookings', {
        headers: { ...headers, 'idempotency-key': crypto.randomUUID() },
        data: { serviceId: primary.id, professionalId: primary.professionalId, date: day, time: '08:00' },
      })
      expect(conflict.status()).toBe(409)
    } finally { await collisionBuyer.close() }

    await page.getByRole('link', { name: 'Citas', exact: true }).click()
    await page.getByLabel('Código de reserva').fill(reservation.reference)
    await page.getByRole('button', { name: 'Filtrar' }).click()
    await expect(page.getByText('No se encontraron citas.', { exact: true })).toBeVisible()
    const path = '/api/admin/bookings/' + reservation.id
    const move = await page.request.patch(path, { headers, data: { action: 'reschedule', day, time: '09:00' } })
    expect(move.status()).toBe(200)
    const moved = await buyer.request.get('/api/commercial/bookings/' + reservation.id).then(r => r.json())
    expect(moved).toMatchObject({ id: reservation.id, reference: reservation.reference, amountMinor: 6000, duration: 50, time: '09:00' })
    const cancelled = await page.request.patch(path, { headers, data: { action: 'cancel' } })
    expect(cancelled.status()).toBe(200)
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Citas' })).toBeVisible()
    expect((await page.request.get('/api/admin/bookings?search=' + reservation.reference).then(r => r.json()))).toEqual([])
    const cancelledBooking = await buyer.request.get('/api/commercial/bookings/' + reservation.id).then(r => r.json())
    expect(cancelledBooking.status).toBe('cancelled')
    await page.screenshot({ path: shots + 'citas.png', fullPage: true })
    expect((await calendar()).slots.find(slot => slot.date === day && slot.time === '09:00')?.status).toBe('available')

    await page.getByRole('link', { name: 'Pagos', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Pagos' })).toBeVisible()
    expect((await page.request.get('/api/admin/payments')).ok()).toBeTruthy()
    await page.screenshot({ path: shots + 'pagos.png' })
  } finally {
    if (exception) await page.request.delete('/api/admin/exceptions/' + exception, { headers })
    if (weekday) await page.request.post('/api/admin/weekly', { headers, data: { weekday, intervals: original } })
    if (draftId) await db`delete from psico_kass.services where id=${draftId}
      and not exists (select 1 from psico_kass.bookings where service_id=${draftId})`
    if (deniedUser) await fetch(authUrl + '/admin/users/' + deniedUser, { method: 'DELETE', headers: authHeaders })
    await buyer.close()
    await db.end()
  }
  await page.getByRole('button', { name: 'Cerrar sesión' }).click()
  await expect(page).toHaveURL(/\/admin\/login$/)
  expect((await page.request.get('/api/admin/session')).status()).toBe(401)
})
