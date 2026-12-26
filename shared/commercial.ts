export interface CommercialService {
  id: string
  professionalId: string
  name: string
  priceMinor: number
  currency: 'PEN'
  duration: number
  buffer: number
  modality: string
}

export interface Professional {
  id: string
  name: string
  timezone: string
}

export interface Catalog {
  services: CommercialService[]
  professionals: Professional[]
  checkoutEnvironment?: 'test' | 'live'
}

export interface Availability {
  today: string
  end: string
  timezone: string
  slots: {
    date: string
    time: string
    end: string
    status: 'available' | 'occupied' | 'blocked' | 'elapsed'
  }[]
}

export interface HoldRequest {
  serviceId: string
  professionalId: string
  date: string
  time: string
}

export interface CommercialBooking {
  id: string
  reference: string
  version: number
  status: 'held' | 'expired' | 'cancelled' | 'confirmed' | 'paid_pending_resolution' | 'refunded'
  financialBlocked: boolean
  checkoutEnvironment?: 'test' | 'live'
  confirmationReference: string | null
  refundStatus: string | null
  serverNow: string
  expiresAt: string
  startsAt: string
  endsAt: string
  date: string
  time: string
  timezone: string
  serviceId: string
  serviceName: string
  professionalId: string
  professionalName: string
  amountMinor: number
  currency: 'PEN'
  duration: number
  buffer: number
  modality: string
}
