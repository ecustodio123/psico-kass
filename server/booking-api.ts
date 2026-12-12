import type { Sql } from 'postgres'
import { commercialHandler } from './commercial.ts'
import { financeStore, type Scope } from './finance-store.ts'
import { hostedDemo } from './hosted-demo.ts'
import { commercialRepository } from './repository.ts'

export function bookingApi(agendaSql: Sql, financeSql: Sql, configuration: {
  scope: Scope
  holdMinutes: number
  origin: string
  edge: string
  bridge: string
  bearer: string
}) {
  const demo = hostedDemo(financeStore(financeSql, configuration.scope), configuration)
  const agenda = commercialHandler(commercialRepository(agendaSql, configuration.holdMinutes), {
    async subject(request) {
      const current = await demo.identity(request)
      return current?.actor.role === 'buyer' ? current.actor.subject : null
    },
    async publicBuyer(request) {
      return (await demo.identity(request))?.publicBuyer ?? false
    },
  })
  return (request: Request, address?: string) => demo.handle(request, agenda, address)
}
