import { describe, expect, it } from 'vitest'
import { services } from '../../src/config/booking'
import { generateSlots, horizonEnd, todayInZone } from '../../src/booking/availability'
import { createMockRepository } from '../../src/booking/repository'
import { bookingReducer, createDraft, validateContact } from '../../src/booking/state'
import type { Contact } from '../../src/booking/types'

const service = services[0]
const now = new Date('2026-12-14T14:15:00Z')
const sessionStart = todayInZone(now)
const list = (day: string, at = now) => generateSlots({ day, service, now: at, sessionStart, occupied: [] })
const contact: Contact = { name: 'Paciente Prueba', email: 'cita@example.test', phone: '900 000 000', audience: 'guardian', accepted: true }

describe('Disponibilidad', () => {
  it('usa la fecha de Lima incluso cerca de medianoche UTC', () => {
    expect(todayInZone(new Date('2026-12-14T02:00:00Z'))).toBe('2026-12-13')
  })

  it('excluye fechas pasadas, domingos, fechas bloqueadas y días fuera del horizonte', () => {
    for (const day of ['2026-12-13', '2026-12-17', '2026-12-20', '2027-02-12']) expect(list(day)).toEqual([])
    expect(list(horizonEnd(sessionStart)).length).toBeGreaterThan(0)
  })

  it('respeta la anticipación mínima, las reservas ficticias y el cierre', () => {
    const slots = list('2026-12-14')
    expect(slots.map(slot => slot.time)).toEqual(['09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00', '17:00'])
    expect(slots.slice(0, 3).map(slot => slot.status)).toEqual(['elapsed', 'elapsed', 'elapsed'])
    expect(slots.find(slot => slot.time === '15:00')?.status).toBe('occupied')
    expect(slots.at(-1)?.end).toBe('17:50')
    expect(list('2026-12-14', new Date('2026-12-14T15:00:00Z')).find(slot => slot.time === '12:00')?.status).toBe('available')
  })

  it('aplica bloqueos por hora y cambios de jornada deterministas', () => {
    const saturday = list('2026-12-19')
    expect(saturday.map(slot => [slot.time, slot.status])).toEqual([['09:00', 'available'], ['10:00', 'available'], ['11:00', 'available'], ['12:00', 'blocked']])
    expect(list('2026-12-21').map(slot => slot.time)).toEqual(['10:00', '11:00', '12:00', '13:00', '14:00', '15:00'])
    expect(list('2026-12-19')).toEqual(saturday)
  })
})

describe('Estados de la reserva', () => {
  it('valida el formulario y borra el contacto al terminar o cancelar', () => {
    const blank = createDraft()
    expect(Object.keys(validateContact(blank.contact))).toHaveLength(5)
    expect(bookingReducer(blank, { type: 'review' }).status).toBe('draft')
    const selected = bookingReducer(blank, { type: 'select', values: { day: '2026-12-15', time: '09:00' } })
    const populated = bookingReducer(selected, { type: 'contact', contact })
    const review = bookingReducer(populated, { type: 'review' })
    expect(review.status).toBe('pending_payment')
    const processing = bookingReducer(review, { type: 'process' })
    expect(processing.paymentStatus).toBe('processing')
    const failed = bookingReducer(processing, { type: 'fail' })
    expect(failed.paymentStatus).toBe('failed')
    expect(bookingReducer(failed, { type: 'process' }).paymentStatus).toBe('processing')
    expect(bookingReducer(processing, { type: 'complete' }).contact).toEqual(blank.contact)
    expect(bookingReducer(processing, { type: 'cancel' }).contact).toEqual(blank.contact)
    expect(bookingReducer(processing, { type: 'expire' })).toMatchObject({ time: '', status: 'expired', contact })
  })

  it('maneja pagos fallidos, carreras concurrentes y la cancelación', async () => {
    const repository = createMockRepository({ pay: async scenario => scenario === 'decline' ? 'failed' : 'paid' }, () => now)
    const signal = new AbortController().signal
    const input = { day: '2026-12-15', time: '09:00', service, method: 'yape', scenario: 'success' as const }
    await expect(repository.reserve({ ...input, scenario: 'decline' }, signal)).resolves.toEqual({ type: 'failed' })
    const results = await Promise.all([repository.reserve(input, signal), repository.reserve(input, signal)])
    expect(results.map(result => result.type).sort()).toEqual(['confirmed', 'unavailable'])
    expect(repository.list(input.day, service, now)[0].status).toBe('occupied')

    const controller = new AbortController()
    const attempt = repository.reserve({ ...input, time: '10:00' }, controller.signal)
    controller.abort()
    await expect(attempt).resolves.toEqual({ type: 'cancelled' })
    expect(repository.list(input.day, service, now)[1].status).toBe('available')

    await expect(repository.reserve({ ...input, time: '10:00', scenario: 'unavailable' }, signal)).resolves.toEqual({ type: 'unavailable' })
    expect(repository.list(input.day, service, now)[1].status).toBe('occupied')
  })
})
