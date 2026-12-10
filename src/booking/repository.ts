import type { DemoScenario, TherapyService } from '../config/booking'
import { generateSlots, todayInZone } from './availability'
import { minutes } from './availability'
import type { AppointmentSlot, Booking } from './types'

export interface PaymentProvider {
  pay(scenario: DemoScenario, signal: AbortSignal): Promise<'paid' | 'failed'>
}

export interface BookingRepository {
  list(day: string, service: TherapyService, now: Date): AppointmentSlot[]
  reserve(input: { day: string; time: string; service: TherapyService; method: string; scenario: DemoScenario }, signal: AbortSignal): Promise<
    { type: 'confirmed'; booking: Booking } | { type: 'failed' | 'unavailable' | 'cancelled' }
  >
}

export const mockPaymentProvider: PaymentProvider = {
  async pay(scenario, signal) {
    await new Promise<void>(resolve => {
      if (signal.aborted) { resolve(); return }
      function finish() {
        clearTimeout(timer)
        signal.removeEventListener('abort', finish)
        resolve()
      }
      const timer = setTimeout(finish, 700)
      signal.addEventListener('abort', finish, { once: true })
    })
    return scenario === 'decline' ? 'failed' : 'paid'
  },
}

export function createMockRepository(payment: PaymentProvider, clock = () => new Date()): BookingRepository {
  const sessionStart = todayInZone(clock())
  const occupied: AppointmentSlot[] = []
  let sequence = 0

  function list(day: string, service: TherapyService, now: Date) {
    return generateSlots({ day, service, now, sessionStart, occupied })
  }

  return {
    list,
    async reserve({ day, time, service, method, scenario }, signal) {
      const available = () => list(day, service, clock()).find(slot => slot.time === time && slot.status === 'available')
      if (signal.aborted) return { type: 'cancelled' }
      if (!available()) return { type: 'unavailable' }
      const result = await payment.pay(scenario, signal)
      if (signal.aborted) return { type: 'cancelled' }
      const slot = available()
      if (!slot) return { type: 'unavailable' }
      if (scenario === 'unavailable') {
        occupied.push(slot)
        return { type: 'unavailable' }
      }
      if (result === 'failed') return { type: 'failed' }

      const holdUntil = Math.min(minutes(slot.end) + service.buffer, 24 * 60)
      const end = `${String(Math.floor(holdUntil / 60)).padStart(2, '0')}:${String(holdUntil % 60).padStart(2, '0')}`
      occupied.push({ ...slot, end })
      sequence += 1
      return { type: 'confirmed', booking: {
        code: `DEMO-${String(sequence).padStart(4, '0')}`,
        slot, service, method, status: 'confirmed', paymentStatus: 'paid',
      } }
    },
  }
}

export const bookingRepository = createMockRepository(mockPaymentProvider)
