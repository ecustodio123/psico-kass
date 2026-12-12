import type { Availability, CommercialBooking, CommercialService, HoldRequest, Professional } from '../../shared/commercial'

export class CommercialError extends Error {
  constructor(readonly code: string) { super(code) }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  try {
    const response = await fetch(`/api/commercial${path}`, { ...init, cache: 'no-store', credentials: 'same-origin' })
    if (!response.headers.get('content-type')?.includes('application/json')) throw new CommercialError('unavailable')
    const data = await response.json()
    if (!response.ok) throw new CommercialError(typeof data?.error === 'string' ? data.error : 'unavailable')
    return data as T
  } catch (error) {
    if (error instanceof CommercialError) throw error
    throw new CommercialError('unavailable')
  }
}

export const commercial = {
  session: () => request<{ active: boolean }>('/session'),
  services: () => request<CommercialService[]>('/services'),
  professionals: () => request<Professional[]>('/professionals'),
  availability: (service: CommercialService) => request<Availability>(
    '/availability?' + new URLSearchParams({ serviceId: service.id, professionalId: service.professionalId }),
  ),
  latest: () => request<CommercialBooking | null>('/bookings'),
  booking: (id: string) => request<CommercialBooking>(`/bookings/${id}`),
  hold: (input: HoldRequest, key: string) => request<CommercialBooking>('/bookings', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
    body: JSON.stringify(input),
  }),
  cancel: (id: string) => request<CommercialBooking>(`/bookings/${id}/cancel`, { method: 'POST' }),
}
