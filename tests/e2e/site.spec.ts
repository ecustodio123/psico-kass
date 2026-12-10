import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

const fake = { name: 'María Ejemplo', email: 'maria@example.test', phone: '900000000' }

function calendarDay(page: Page, day: string) {
  return page.getByRole('button', { name: new RegExp(day) })
}

async function openBooking(page: Page) {
  await page.clock.setFixedTime(new Date('2026-12-14T14:15:00Z'))
  await page.goto('/reservar')
  await expect(page.getByRole('heading', { name: 'Agenda tu sesión' })).toBeVisible()
}

async function selectSlot(page: Page) {
  await calendarDay(page, 'martes,? 15 de diciembre').click()
  await page.getByRole('button', { name: '09:00', exact: true }).click()
  await page.getByRole('button', { name: 'Continuar', exact: true }).click()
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
    await page.locator('.hero').getByRole('link', { name: 'Agenda tu sesión' }).click()
    await expect(page.getByRole('table', { name: /Calendario/ })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    expect(errors).toEqual([])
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

test('calendario, validación, datos conservados, pago fallido y reintento con limpieza', async ({ page }) => {
  await openBooking(page)
  await expect(calendarDay(page, 'domingo,? 20 de diciembre')).toHaveAttribute('aria-disabled', 'true')
  await expect(calendarDay(page, 'domingo,? 13 de diciembre')).toHaveAttribute('aria-disabled', 'true')
  await calendarDay(page, 'lunes,? 14 de diciembre').focus()
  await page.keyboard.press('ArrowRight')
  await expect(calendarDay(page, 'martes,? 15 de diciembre')).toBeFocused()
  await page.getByRole('button', { name: 'Mes siguiente' }).click()
  await expect(page.getByRole('heading', { name: 'Enero de 2027' })).toBeVisible()
  await page.getByRole('button', { name: 'Mes siguiente' }).click()
  await expect(page.getByRole('heading', { name: 'Febrero de 2027' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Mes siguiente' })).toBeDisabled()
  await expect(calendarDay(page, 'viernes,? 12 de febrero')).toHaveAttribute('aria-disabled', 'true')
  await page.getByRole('button', { name: 'Mes anterior' }).click()
  await page.getByRole('button', { name: 'Mes anterior' }).click()

  await selectSlot(page)
  await page.getByRole('button', { name: 'Revisar y continuar' }).click()
  await expect(page.getByLabel('Nombre completo')).toBeFocused()
  await fillContact(page)
  await page.getByRole('button', { name: 'Volver', exact: true }).click()
  await expect(page.getByLabel('Nombre completo')).toHaveValue(fake.name)
  await page.getByRole('button', { name: 'Revisar y continuar' }).click()
  await page.getByLabel('Plin').check()
  await page.getByText('Opciones de la simulación').click()
  await page.getByLabel('Resultado de prueba').selectOption('decline')
  await page.getByRole('button', { name: 'Simular pago y confirmar reserva' }).click()
  await expect(page.getByRole('status')).toContainText('Procesando')
  await expect(page.getByRole('button', { name: 'Simular pago y confirmar reserva' })).toBeDisabled()
  await expect(page.getByRole('alert').filter({ hasText: 'El pago simulado falló' })).toBeVisible()
  await page.getByRole('button', { name: 'Reintentar pago simulado' }).click()
  await expect(page.getByRole('heading', { name: '¡Tu reserva de demostración está confirmada!' })).toBeVisible()
  await expect(page.getByText('DEMO-0001')).toBeVisible()
  await expect(page.locator('main')).not.toContainText(fake.name)
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0])
  await page.getByRole('button', { name: 'Realizar otra reserva de prueba' }).click()
  await calendarDay(page, 'martes,? 15 de diciembre').click()
  await expect(page.getByRole('button', { name: '09:00 Ocupado' })).toBeDisabled()
  await page.getByRole('button', { name: '10:00', exact: true }).click()
  await page.getByRole('button', { name: 'Continuar', exact: true }).click()
  await expect(page.getByLabel('Nombre completo')).toBeEmpty()
})

test('horario que se ocupa, cancelación y protección de acceso directo', async ({ page }) => {
  await openBooking(page)
  await selectSlot(page)
  await fillContact(page)
  await page.getByText('Opciones de la simulación').click()
  await page.getByLabel('Resultado de prueba').selectOption('unavailable')
  await page.getByRole('button', { name: 'Simular pago y confirmar reserva' }).click()
  await expect(page.getByRole('alert').filter({ hasText: 'dejó de estar disponible' })).toBeVisible()
  await expect(page.getByRole('button', { name: '09:00 Ocupado' })).toBeDisabled()

  await page.getByRole('button', { name: 'Cancelar demostración' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.getByRole('button', { name: 'Seguir reservando' }).click()
  await expect(page.getByRole('button', { name: 'Cancelar demostración' })).toBeFocused()
  await page.getByRole('button', { name: 'Cancelar demostración' }).click()
  await page.getByRole('button', { name: 'Cancelar reserva' }).click()
  await expect(page).toHaveURL(/\/$/)
  for (const route of ['/reservar/pago', '/reservar/confirmacion', '/reservar?paso=datos']) {
    await page.goto(route)
    await expect(page).toHaveURL(/\/reservar$/)
    await expect(page.getByRole('heading', { name: 'Agenda tu sesión' })).toBeVisible()
  }
})

test('accesibilidad automatizada de portada y calendario', async ({ page }) => {
  for (const route of ['/', '/reservar']) {
    await page.goto(route)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    const report = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()
    expect(report.violations).toEqual([])
  }
})
