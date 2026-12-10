import type { TherapyService } from '../config/booking'

export type BookingStatus = 'draft' | 'pending_payment' | 'confirmed' | 'cancelled' | 'expired'
export type PaymentStatus = 'pending' | 'processing' | 'paid' | 'failed'
export type SlotStatus = 'available' | 'occupied' | 'blocked' | 'elapsed'

export interface AppointmentSlot {
  date: string
  time: string
  end: string
  status: SlotStatus
}

export interface Contact {
  name: string
  email: string
  phone: string
  audience: '' | 'adult' | 'guardian'
  accepted: boolean
}

export interface BookingDraft {
  serviceId: string
  day: string
  time: string
  contact: Contact
  status: Exclude<BookingStatus, 'confirmed'>
  paymentStatus: Exclude<PaymentStatus, 'paid'>
}

export interface Booking {
  code: string
  slot: AppointmentSlot
  service: TherapyService
  method: string
  status: 'confirmed'
  paymentStatus: 'paid'
}
