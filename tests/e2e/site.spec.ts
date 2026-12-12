import AxeBuilder from '@axe-core/playwright'
import { mkdir } from 'node:fs/promises'
import { expect, test, type APIRequestContext, type Page } from '@playwright/test'
import { localAdmin, presenterCode } from '../support/demo'

const origin = 'http://127.0.0.1:43871'
const headers = { origin }
const admin = localAdmin()
const shots = '.hallmark/shots/psico-7'

test.describe.configure({ mode: 'default' })
test.beforeAll(async () => { await mkdir(shots, { recursive: true }) })
test.afterAll(() => admin.end())

async function presenter(request: APIRequestContext) {
  const result = await request.post('/api/commercial/redeem', { headers, data: { invite: await presenterCode(admin) } })
  expect(result.status()).toBe(200)
}

async function enter(page: Page) {
  if ((await page.request.get('/api/commercial/session')).ok()) return
  const operator = await page.context().browser()!.newContext({ baseURL: origin })
  try {
    await presenter(operator.request)
    const issued = await operator.request.post('/api/commercial/presenter/invites', { headers })
    expect(issued.status()).toBe(200)
    const { invite } = await issued.json()
    const result = await page.request.post('/api/commercial/redeem', { headers, data: { invite } })
    expect(result.status()).toBe(200)
  } finally { await operator.close() }
}

async function capture(page: Page, name: string) {
  await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true, animations: 'disabled' })
}


const fake = { name: 'María Ejemplo', email: 'maria@example.test', phone: '900000000' }

const professionalId = 'aaff4c17-7aa1-455e-81e5-cd4df1b016ac'
const availabilityPath = '/api/commercial/availability?serviceId=individual-online&professionalId=' + professionalId
const monthFormat = new Intl.DateTimeFormat('es-PE', { timeZone: 'UTC', month: 'long', year: 'numeric' })

function dayLabel(day: string) {
  return new Intl.DateTimeFormat('es-PE', { timeZone: 'UTC', dateStyle: 'full' }).format(new Date(day + 'T12:00:00Z'))
}

async function readAvailability(page: Page) {
  const response = await page.request.get(availabilityPath)
  expect(response.ok()).toBeTruthy()
  return response.json() as Promise<import('../../shared/commercial').Availability>
}

async function openBooking(page: Page, direct = false) {
  if (!direct) await enter(page)
  await page.goto('/reservar')
  await expect(page.getByRole('heading', { name: 'Agenda tu sesión' })).toBeVisible()
  await expect(page.getByRole('table', { name: /Calendario/ })).toBeVisible()
}

async function selectSlot(page: Page) {
  const calendar = await readAvailability(page)
  const slot = calendar.slots.find(item => item.date > calendar.today && item.status === 'available')
  if (!slot) throw new Error('Se requiere un horario libre en el entorno local')
  const month = monthFormat.format(new Date(slot.date + 'T12:00:00Z'))
  const heading = page.getByRole('heading', { name: month, exact: false })
  for (let step = 0; step < 2 && !await heading.isVisible(); step++) {
    await page.getByRole('button', { name: 'Mes siguiente' }).click()
  }
  await page.getByRole('button', { name: dayLabel(slot.date), exact: true }).click()
  await page.getByRole('button', { name: slot.time, exact: true }).click()
  await page.getByRole('button', { name: 'Continuar', exact: true }).click()
  return slot
}

async function cancelHold(page: Page) {
  await page.getByRole('button', { name: 'Cancelar reserva temporal' }).click()
  await page.getByRole('button', { name: 'Cancelar reserva', exact: true }).click()
  await expect(page.getByText('Reserva temporal cancelada.')).toBeVisible()
}

async function fillContact(page: Page) {
  await page.getByLabel('Nombre completo').fill(fake.name)
  await page.getByLabel('Correo electrónico').fill(fake.email)
  await page.getByLabel('Número de contacto').fill(fake.phone)
  await page.getByLabel(/Soy padre, madre o tutor/).check()
  await page.getByRole('checkbox', { name: /^Acepto/ }).check()
  await page.getByRole('button', { name: 'Revisar y continuar' }).click()
}

for (const width of [360, 375, 390, 430, 768, 1024, 1440]) {
  test(`portada y reserva sin desbordamiento a ${width} px`, async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/')
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Un espacio para comprenderte y crecer.')
    await expect(page.locator('.hero-image img')).toBeVisible()
    await expect.poll(() => page.locator('.hero-image img').evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    if (width !== 390 && width !== 1440) await enter(page)
    await page.locator('.hero').getByRole('link', { name: 'Agenda tu sesión' }).click()
    await expect(page.getByRole('table', { name: /Calendario/ })).toBeVisible()
    await expect(page.locator('main')).not.toContainText(/invitación|inicia sesión/i)
    if (width === 390 || width === 1440) await capture(page, `00-agenda-${width}`)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    expect(errors.filter(message => !message.includes('401'))).toEqual([])
  })
}

test('menú móvil, modelo ABC con teclado, preguntas y privacidad', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await page.getByRole('button', { name: 'Abrir menú' }).click()
  await page.getByRole('dialog').getByRole('link', { name: 'Enfoque TREC' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page).toHaveURL(/#enfoque/)
  const tabs = page.getByRole('tablist')
  await tabs.getByRole('tab', { name: /Acontecimiento/ }).focus()
  await page.keyboard.press('ArrowRight')
  await expect(tabs.getByRole('tab', { name: /Creencias/ })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('tabpanel')).toContainText('cometer errores')
  await page.getByText('¿Cuánto dura una sesión?', { exact: true }).click()
  await expect(page.getByText(/duración referencial de la sesión/)).toBeVisible()
  await page.getByRole('link', { name: 'Privacidad' }).click()
  await expect(page.getByRole('heading', { name: 'Privacidad en la demostración' })).toBeVisible()
})

test('las invitaciones y controles de presentación quedan en el acceso del equipo', async ({ page }) => {
  await page.goto('/reservar/equipo')
  await expect(page.getByRole('heading', { name: 'Acceso del equipo' })).toBeVisible()
  await page.getByLabel('Invitación de demostración').fill(await presenterCode(admin))
  await page.getByRole('button', { name: 'Entrar' }).click()
  await expect(page.getByRole('region', { name: 'Herramientas de presentación' })).toBeVisible()
  await page.goto('/reservar')
  await expect(page.getByRole('button', { name: 'Abrir la agenda pública' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Herramientas de presentación' })).toHaveCount(0)
  await expect(page.getByLabel('Invitación de demostración')).toHaveCount(0)
  await page.goto('/reservar/equipo')
  await page.getByRole('button', { name: 'Cerrar sesión' }).click()
  await expect(page.getByRole('heading', { name: 'Ingresa con una invitación' })).toBeVisible()
})

test('calendario, validación y retorno desde el checkout con datos conservados', async ({ page }) => {
  await openBooking(page)
  const calendar = await readAvailability(page)
  const today = page.locator('[aria-current="date"]')
  await expect(today).toHaveAttribute('aria-label', new RegExp(dayLabel(calendar.today)))
  await today.focus()
  await page.keyboard.press('ArrowRight')
  await expect(page.locator('.calendar-day:focus')).toHaveCount(1)
  const nextMonth = page.getByRole('button', { name: 'Mes siguiente' })
  for (let step = 0; step < 3 && await nextMonth.isEnabled(); step++) await nextMonth.click()
  await expect(nextMonth).toBeDisabled()
  const previousMonth = page.getByRole('button', { name: 'Mes anterior' })
  for (let step = 0; step < 3 && await previousMonth.isEnabled(); step++) await previousMonth.click()
  await expect(previousMonth).toBeDisabled()

  const slot = await selectSlot(page)
  await page.getByRole('button', { name: 'Revisar y continuar' }).click()
  await expect(page.getByLabel('Nombre completo')).toBeFocused()
  await fillContact(page)
  await page.getByRole('button', { name: 'Volver', exact: true }).click()
  await expect(page.getByLabel('Nombre completo')).toHaveValue(fake.name)
  await page.getByRole('button', { name: 'Revisar y continuar' }).click()
  await expect(page.getByRole('radio', { name: /Tarjeta/ })).toBeChecked()
  await page.getByRole('radio', { name: /Tarjeta/ }).focus()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('radio', { name: /Yape/ })).toBeChecked()
  await expect(page.getByText('Plin')).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'Pago de la cita' })).toContainText(/60[.,]00/)
  await expect(page.getByRole('complementary', { name: 'Resumen de la cita' })).toContainText(slot.time)
  await expect(page.locator('main')).not.toContainText(fake.name)
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0])
  await cancelHold(page)
})

test('pago en curso, respuesta del navegador perdida y confirmación tras recargar', async ({ page }) => {
  const externalCalls: string[] = []
  page.on('request', request => {
    if (['fetch','xhr'].includes(request.resourceType()) && !request.url().startsWith(origin + '/api/commercial/')) {
      externalCalls.push(new URL(request.url()).origin)
    }
  })
  await page.setViewportSize({ width: 1440, height: 900 })
  await openBooking(page, true)
  await selectSlot(page)
  await fillContact(page)
  const checkout = page.getByRole('region', { name: 'Pago de la cita' })
  await expect(checkout).toBeVisible()
  const { id } = await page.request.get('/api/commercial/bookings').then(result => result.json())
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  let requestFinished!: () => void
  const committed = new Promise<void>(resolve => { requestFinished = resolve })
  await page.route('**/api/commercial/bookings/*/pay', async route => {
    const result = await route.fetch()
    expect(result.status()).toBe(200)
    requestFinished()
    await gate
    await route.abort().catch(() => {})
  })
  await checkout.getByRole('button', { name: 'Confirmar pago' }).click()
  try {
    await expect(page.getByText('Procesando el pago…', { exact: true }).first()).toBeVisible()
    await capture(page, '04-procesando-1440')
    await committed
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Tu cita está confirmada' })).toBeVisible()
    const code = await page.locator('.confirmation-reference strong').innerText()
    const persisted = await page.request.get(`/api/commercial/bookings/${id}`).then(result => result.json())
    expect(persisted.confirmationReference.slice(0, 8).toUpperCase()).toBe(code)
    const confirmationUrl = page.url()
    await page.reload()
    await expect(page.locator('.confirmation-reference strong')).toHaveText(code)
    await capture(page, '06-confirmacion-persistente-1440')
    expect(externalCalls).toEqual([])
    expect(await page.evaluate(() => document.cookie)).not.toContain('kp-demo-local')
    const calendar = await readAvailability(page)
    const slot = calendar.slots.find(item => item.status === 'available')!
    const extra = await page.request.post('/api/commercial/bookings', {
      headers: { ...headers, 'idempotency-key': crypto.randomUUID() },
      data: { serviceId: 'individual-online', professionalId, date: slot.date, time: slot.time },
    })
    expect(extra.status()).toBe(200)
    const next = await extra.json()
    try {
      await page.goto(confirmationUrl)
      await expect(page.locator('.confirmation-reference strong')).toHaveText(code)
    } finally {
      await page.request.post(`/api/commercial/bookings/${next.id}/cancel`, { headers })
    }
  } finally { release() }
})

test('cancelación, limpieza del borrador y protección de acceso directo', async ({ page }) => {
  await openBooking(page)
  await selectSlot(page)
  await fillContact(page)
  await page.getByRole('button', { name: 'Cancelar reserva temporal' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.getByRole('button', { name: 'Seguir reservando' }).click()
  await expect(page.getByRole('button', { name: 'Cancelar reserva temporal' })).toBeFocused()
  await cancelHold(page)
  await expect(page).toHaveURL(/\/reservar$/)
  await openBooking(page)
  await selectSlot(page)
  await expect(page.getByLabel('Nombre completo')).toBeEmpty()
  for (const route of ['/reservar/pago', '/reservar/pago?vista=paid', '/reservar/confirmacion', '/reservar?paso=datos']) {
    await page.goto(route)
    await expect(page).toHaveURL(/\/reservar$/)
    await expect(page.getByRole('heading', { name: 'Agenda tu sesión' })).toBeVisible()
  }
})

test('accesibilidad automatizada de portada y calendario', async ({ page }) => {
  await enter(page)
  for (const route of ['/', '/reservar']) {
    await page.goto(route)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    const report = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()
    expect(report.violations).toEqual([])
  }
})

for (const [width, height] of [[390, 844], [768, 1024], [1440, 900]]) {
  test(`checkout adaptable y estados bloqueados a ${width} × ${height}`, async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
    await page.setViewportSize({ width, height })
    await openBooking(page, width === 390 || width === 768)
    await selectSlot(page)
    if (width === 390) await capture(page, '01-datos-390')
    await fillContact(page)
    const checkout = page.getByRole('region', { name: 'Pago de la cita' })
    await expect(checkout).toBeVisible()
    await expect(page.getByText('Demostración. Usa datos ficticios. No se realizarán cobros.')).toBeVisible()
    await expect(page.getByRole('complementary', { name: 'Resumen de la cita' })).toContainText('50 minutos')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    const wcag = ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']
    if (width === 390) expect((await new AxeBuilder({ page }).withTags(wcag).analyze()).violations).toEqual([])
    await capture(page, `02-tarjeta-${width}`)
    await checkout.getByRole('radio', { name: /Yape/ }).check()
    await capture(page, `03-yape-${width}`)
    if (width === 768) {
      await checkout.getByRole('button', { name: 'Confirmar pago' }).click()
      await expect(page.getByRole('heading', { name: 'Tu cita está confirmada' })).toBeVisible()
      expect(errors).toEqual([])
      return
    }
    if (width !== 390) {
      expect(errors).toEqual([])
      await cancelHold(page)
      return
    }

    const browser = page.context().browser()!
    const operator = await browser.newContext({ baseURL: origin })
    try {
      await presenter(operator.request)
      const { id } = await page.request.get('/api/commercial/bookings').then(result => result.json())
      const prepare = await operator.request.post(`/api/commercial/presenter/bookings/${id}/scenario`, { headers, data: { scenario: 'lost' } })
      expect(prepare.status()).toBe(200)
      await capture(page, '01-reserva-activa-movil-390')
      await checkout.getByRole('button', { name: 'Confirmar pago' }).click()
      await expect(checkout.getByRole('status')).toContainText('Estamos verificando el pago')
      await expect(checkout.getByRole('radio', { name: /Tarjeta/ })).toBeDisabled()
      await expect(checkout.getByRole('radio', { name: /Yape/ })).toBeDisabled()
      await expect(checkout.getByRole('button', { name: 'Confirmar pago' })).toBeDisabled()
      expect((await new AxeBuilder({ page }).withTags(wcag).analyze()).violations).toEqual([])
      await capture(page, '05-pago-incierto-movil-390')
      await admin`update psico_kass.allocations set expires_at=clock_timestamp()-interval '1 sec' where booking_id=${id}::uuid`
      const result = await operator.request.post(`/api/commercial/presenter/bookings/${id}/reconcile`, { headers })
      expect(result.status()).toBe(200)
      await expect(page.getByText('El pago se confirmó después del vencimiento.', { exact: false })).toBeVisible()
      await capture(page, '07-pago-tardio-movil-390')
      const refund = await operator.request.post(`/api/commercial/presenter/bookings/${id}/refund`, { headers })
      expect(refund.status()).toBe(200)
      await expect(page.getByText('Devolución simulada completada.')).toBeVisible()
      await capture(page, '08-devolucion-movil-390')
    } finally { await operator.close() }
    expect(errors).toEqual([])

  })
}

test('recarga recupera la reserva y conserva el vencimiento', async ({ page }) => {
  await openBooking(page)
  await selectSlot(page)
  await fillContact(page)
  await expect(page.getByText('Tu horario está reservado.')).toBeVisible()
  const previous = await page.request.get('/api/commercial/bookings').then(result => result.json())
  await page.reload()
  await expect(page.getByText('Recuperamos tu reserva temporal.')).toBeVisible()
  await expect(page.getByRole('complementary', { name: 'Resumen de la cita' })).toContainText(previous.time)
  const current = await page.request.get('/api/commercial/bookings').then(result => result.json())
  expect([current.id, current.reference, current.expiresAt]).toEqual([previous.id, previous.reference, previous.expiresAt])
  await cancelHold(page)
})

test('reintento tras perder la respuesta usa la misma clave y recupera la reserva', async ({ page }) => {
  await openBooking(page)
  await selectSlot(page)
  const keys: string[] = []
  await page.route('**/api/commercial/bookings', async route => {
    if (route.request().method() !== 'POST') return route.continue()
    keys.push(route.request().headers()['idempotency-key'])
    if (keys.length === 1) {
      const committed = await route.fetch({ headers: { ...route.request().headers(), origin: 'http://127.0.0.1:43871' } })
      expect(committed.ok()).toBeTruthy()
      await route.abort()
    } else await route.continue()
  })
  await fillContact(page)
  await expect(page.getByRole('alert')).toContainText('No pudimos conectar')
  const committed = await page.request.get('/api/commercial/bookings').then(result => result.json())
  await page.getByRole('button', { name: 'Revisar y continuar' }).click()
  await expect(page.getByText('Tu horario está reservado.')).toBeVisible()
  expect(keys).toHaveLength(2)
  expect(keys[1]).toBe(keys[0])
  const recovered = await page.request.get('/api/commercial/bookings').then(result => result.json())
  expect(recovered.id).toBe(committed.id)
  await cancelHold(page)
})

test('producción no arranca autenticación sintética ni muestra fixtures de pago', async ({ page }) => {
  const origin = 'http://127.0.0.1:42875'
  await page.goto(origin + '/reservar/pago?vista=paid')
  await expect(page.getByText('No pudimos conectar con la agenda. Intenta de nuevo.')).toBeVisible()
  await expect(page.getByRole('radio', { name: /MOCK/ })).toHaveCount(0)
  await expect(page.getByText('Muestras visuales locales')).toHaveCount(0)
  const session = await page.request.get(origin + '/api/commercial/session')
  expect(session.headers()['set-cookie']).toBeUndefined()
  expect(session.headers()['content-type']).not.toContain('application/json')
})

test('si otro comprador toma la franja, la agenda vuelve a mostrarla ocupada', async ({ page, browser }) => {
  await openBooking(page)
  const selected = await selectSlot(page)
  const other = await browser.newContext({ baseURL: 'http://127.0.0.1:43871' })
  try {
    await enter(await other.newPage())
    const headers = { origin: 'http://127.0.0.1:43871' }
    const response = await other.request.post('/api/commercial/bookings', {
      headers: { ...headers, 'idempotency-key': crypto.randomUUID() },
      data: { serviceId: 'individual-online', professionalId, date: selected.date, time: selected.time },
    })
    expect(response.ok()).toBeTruthy()
    const booking = await response.json()
    try {
      await fillContact(page)
      await expect(page.getByRole('alert')).toContainText('Ese horario dejó de estar disponible')
      await expect(page).toHaveURL(/\/reservar$/)
      await expect(page.getByRole('button', { name: `${selected.time} Ocupado` })).toBeDisabled()
    } finally {
      await other.request.post(`/api/commercial/bookings/${booking.id}/cancel`, { headers })
    }
  } finally {
    await other.close()
  }
})
