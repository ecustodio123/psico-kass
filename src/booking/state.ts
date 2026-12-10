import { services } from '../config/booking'
import type { BookingDraft, Contact } from './types'

export const activeServices = services.filter(service => service.active)
export const emptyContact: Contact = { name: '', email: '', phone: '', audience: '', accepted: false }

export function createDraft(): BookingDraft {
  return {
    serviceId: activeServices.length === 1 ? activeServices[0].id : '',
    day: '', time: '', contact: { ...emptyContact }, status: 'draft', paymentStatus: 'pending',
  }
}

export function validateContact(contact: Contact) {
  const errors: Partial<Record<keyof Contact, string>> = {}
  if (contact.name.trim().split(/\s+/).filter(Boolean).length < 2) errors.name = 'Escribe un nombre y un apellido de prueba.'
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact.email.trim())) errors.email = 'Escribe un correo ficticio con un formato válido.'
  const phone = contact.phone.trim()
  if (!/^\+?[\d\s()-]+$/.test(phone) || !/^\d{7,15}$/.test(phone.replace(/\D/g, ''))) errors.phone = 'Escribe un número de prueba de 7 a 15 dígitos.'
  if (!contact.audience) errors.audience = 'Selecciona para quién realizas la reserva.'
  if (!contact.accepted) errors.accepted = 'Acepta el uso de datos ficticios para continuar.'
  return errors
}

type Action =
  | { type: 'select'; values: Partial<Pick<BookingDraft, 'serviceId' | 'day' | 'time'>> }
  | { type: 'contact'; contact: Contact }
  | { type: 'review' | 'edit' | 'process' | 'fail' | 'expire' | 'cancel' | 'complete' | 'reset' }

export function bookingReducer(draft: BookingDraft, action: Action): BookingDraft {
  switch (action.type) {
    case 'select': return { ...draft, ...action.values, status: 'draft', paymentStatus: 'pending' }
    case 'contact': return { ...draft, contact: action.contact }
    case 'review':
      if (!draft.day || !draft.time || !activeServices.some(service => service.id === draft.serviceId) || Object.keys(validateContact(draft.contact)).length) return draft
      return { ...draft, status: 'pending_payment', paymentStatus: 'pending' }
    case 'edit': return { ...draft, status: 'draft', paymentStatus: 'pending' }
    case 'process':
      return draft.status === 'pending_payment' && draft.paymentStatus !== 'processing' ? { ...draft, paymentStatus: 'processing' } : draft
    case 'fail': return draft.paymentStatus === 'processing' ? { ...draft, paymentStatus: 'failed' } : draft
    case 'expire': return { ...draft, time: '', status: 'expired', paymentStatus: 'pending' }
    case 'cancel': return { ...createDraft(), status: 'cancelled' }
    case 'complete':
    case 'reset': return createDraft()
  }
}
