export interface AdminService {
  id: string
  name: string
  description: string
  price_minor: number
  duration_minutes: number
  buffer_minutes: number
  active: boolean
}

export interface AdminBooking {
  id: string
  reference: string
  code: string
  service_name: string
  amount_minor: number
  duration_minutes: number
  buffer_minutes: number
  starts_at: string
  ends_at: string
  method: string | null
  environment: 'MOCK' | 'DEVS' | 'LIVE' | null
  payment_at: string | null
}

export interface WeeklyInterval {
  id: string
  service_id?: string | null
  weekday: number
  opens: string
  closes: string
}

export interface AvailabilityException {
  id: string
  service_id?: string | null
  day: string
  opens: string
  closes: string
  reason: string
  affected: number
}

export interface AdminAvailability {
  serviceAvailability?: boolean
  services?: Pick<AdminService, 'id' | 'name'>[]
  weekly: WeeklyInterval[]
  exceptions: AvailabilityException[]
}
