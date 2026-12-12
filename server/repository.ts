import type { Sql } from 'postgres'
import type { Availability, Catalog, CommercialBooking, HoldRequest } from '../shared/commercial.ts'

export interface CommercialRepository {
  catalog(): Promise<Catalog>
  availability(serviceId: string, professionalId: string): Promise<Availability | null>
  booking(subject: string, id?: string): Promise<CommercialBooking | null>
  create(subject: string, key: string, request: HoldRequest, publicBuyer?: boolean): Promise<CommercialBooking>
  cancel(subject: string, id: string): Promise<CommercialBooking | null>
}

export function commercialRepository(sql: Sql, holdMinutes: number): CommercialRepository {
  async function booking(subject: string, id?: string) {
    const [row] = await sql<{ value: CommercialBooking | null }[]>`
      select psico_kass.booking_view(${subject}::uuid, ${id ?? null}::uuid) as value
    `
    return row.value
  }

  return {
    async catalog() {
      const [row] = await sql<{ value: Catalog }[]>`select psico_kass.catalog() as value`
      return row.value
    },
    async availability(serviceId, professionalId) {
      const [row] = await sql<{ value: Availability | null }[]>`
        select psico_kass.availability(${serviceId}, ${professionalId}::uuid) as value
      `
      return row.value
    },
    booking,
    async create(subject, key, request, publicBuyer) {
      const { serviceId, professionalId, date, time } = request
      const create = publicBuyer ? sql`psico_kass.create_public_hold` : sql`psico_kass.create_hold`
      const [row] = await sql<{ id: string }[]>`
        select ${create}(${subject}::uuid, ${key}::uuid, ${serviceId},
          ${professionalId}::uuid, ${date}::date, ${time}::time, ${holdMinutes}) as id
      `
      const record = await booking(subject, row.id)
      if (!record) throw new Error('missing_booking_after_write')
      return record
    },
    async cancel(subject, id) {
      const [row] = await sql<{ id: string | null }[]>`
        select psico_kass.cancel_hold(${subject}::uuid, ${id}::uuid) as id
      `
      return row.id ? booking(subject, row.id) : null
    },
  }
}
