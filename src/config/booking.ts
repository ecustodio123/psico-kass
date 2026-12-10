export interface TherapyService {
  id: string
  name: string
  duration: number
  buffer: number
  price: number
  modality: string
  active: boolean
}

export interface TimeRange { start: string; end: string }
export type WeeklyAvailability = Partial<Record<number, TimeRange[]>>
export interface AvailabilityException {
  date: string
  closed?: boolean
  hours?: TimeRange[]
  blocked?: TimeRange[]
  occupied?: TimeRange[]
}

export interface PaymentMethod { id: string; name: string; mark: string }
export type DemoScenario = 'success' | 'decline' | 'unavailable'

export const services: TherapyService[] = [
  { id: 'individual-online', name: 'Sesión psicológica individual online', duration: 50, buffer: 10, price: 60, modality: 'Online', active: true },
]

export const businessHours: WeeklyAvailability = {
  1: [{ start: '09:00', end: '18:00' }],
  2: [{ start: '09:00', end: '18:00' }],
  3: [{ start: '09:00', end: '18:00' }],
  4: [{ start: '09:00', end: '18:00' }],
  5: [{ start: '09:00', end: '18:00' }],
  6: [{ start: '09:00', end: '13:00' }],
}

export const availability = {
  horizon: 60,
  minimumNoticeMinutes: 120,
  weekly: businessHours,
  // Offsets from the first local day of the browsing session.
  demoExceptions: [
    { offset: 3, closed: true },
    { offset: 5, blocked: [{ start: '12:00', end: '14:00' }] },
    { offset: 7, hours: [{ start: '10:00', end: '16:00' }] },
  ],
  // Representative existing bookings on each weekday.
  demoOccupied: [{ start: '11:00', end: '11:50' }, { start: '15:00', end: '15:50' }],
  exceptions: [] as AvailabilityException[],
}

export const paymentMethods: PaymentMethod[] = [
  { id: 'yape', name: 'Yape', mark: 'Y' },
  { id: 'plin', name: 'Plin', mark: 'P' },
  { id: 'card', name: 'Tarjeta de crédito o débito', mark: '' },
]
