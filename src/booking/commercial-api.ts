import type { CheckoutMethod, MerchantCheckout } from '@kafka-pay/core'
import type { Contact } from './types'
import type { Availability, CommercialBooking, CommercialService, HoldRequest, Professional } from '../../shared/commercial'

export class CommercialError extends Error {
  constructor(readonly code: string, readonly status = 503) { super(code) }
}

async function request<T>(path: string, init?: RequestInit, prefix = '/api/commercial'): Promise<T> {
  try {
    const response = await fetch(prefix + path, { ...init, cache: 'no-store', credentials: 'same-origin' })
    if (!response.headers.get('content-type')?.includes('application/json')) throw new CommercialError('unavailable')
    const data = await response.json()
    if (!response.ok) throw new CommercialError(typeof data?.error === 'string' ? data.error : 'unavailable', response.status)
    return data as T
  } catch (error) {
    if (error instanceof CommercialError) throw error
    throw new CommercialError('unavailable')
  }
}

export interface PresenterBooking {
  id: string; reference: string; status: string; scenario: string; slot: string; financialBlocked: boolean
  refundStatus: string | null; confirmationReference: string | null
}
export interface FinancialCheckout {
  checkout: MerchantCheckout | null; blocked: boolean; status: string
}
const post = (data: object): RequestInit => ({
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
})

export const commercial = {
  login: (email: string, password: string) => request<{ role: 'buyer' | 'presenter' }>('/auth/password', post({ email, password })),
  session: () => request<{ active: boolean; role: 'buyer' | 'presenter' }>('/session'),
  guest: () => request<{ role: 'buyer' | 'presenter'; checkoutEnvironment?: 'test' | 'live' }>('/guest', { method: 'POST' }),
  redeem: (invite: string) => request<{ role: 'buyer' | 'presenter' }>('/redeem', post({ invite })),
  logout: () => request('/logout', { method: 'POST' }),
  checkout: (id: string) => request<FinancialCheckout>(`/bookings/${id}/checkout`),
  pay: (id: string, method: CheckoutMethod, key: string) => request<{ accepted: boolean }>(`/bookings/${id}/pay`, {
    ...post({ method }), headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
  }),
  invite: () => request<{ invite: string }>('/presenter/invites', { method: 'POST' }),
  presenterBookings: (devs = false) => request<PresenterBooking[]>('/presenter/bookings', undefined, devs ? '/api/kafka-pay' : undefined),
  presenterAction: (id: string, action: string, input?: object, devs = false) => request<{
    status?: string; observation?: { state: string; eligible: boolean; refunds: string } | null
  }>(`/presenter/bookings/${id}/${action}`, input ? post(input) : { method: 'POST' }, devs ? '/api/kafka-pay' : undefined),
  services: () => request<CommercialService[]>('/services'),
  professionals: () => request<Professional[]>('/professionals'),
  availability: (service: CommercialService) => request<Availability>(
    '/availability?' + new URLSearchParams({ serviceId: service.id, professionalId: service.professionalId }),
  ),
  latest: () => request<CommercialBooking | null>('/bookings'),
  booking: (id: string) => request<CommercialBooking>(`/bookings/${id}`),
  hold: (input: HoldRequest & { contact: Contact }, key: string) => request<CommercialBooking>('/bookings', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
    body: JSON.stringify(input),
  }),
  cancel: (id: string) => request<CommercialBooking>(`/bookings/${id}/cancel`, { method: 'POST' }),
}
