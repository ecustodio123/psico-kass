import type { Sql } from 'postgres'
import { commercialHandler, json } from './commercial.ts'
import { financeStore, type Scope } from './finance-store.ts'
import { culqiDevs, type DevsConfig } from './culqi-devs.ts'
import { hostedDemo } from './hosted-demo.ts'
import { commercialRepository } from './repository.ts'

export function bookingApi(agendaSql: Sql, financeSql: Sql, configuration: {
  scope: Scope
  holdMinutes: number
  origin: string
  edge: string
  bridge: string
  bearer: string
  devs?: DevsConfig
}) {
  if (configuration.devs && Object.entries(configuration.devs.scope).some(([key, id]) => id === configuration.scope[key as keyof Scope])) {
    throw new Error('Los perfiles financieros requieren alcances independientes')
  }
  const demo = hostedDemo(financeStore(financeSql, configuration.scope), configuration)
  const devs = configuration.devs && culqiDevs(financeStore(financeSql, configuration.devs.scope), configuration.devs)
  const agenda = commercialHandler(commercialRepository(agendaSql, configuration.holdMinutes), {
    async subject(request) {
      const current = await demo.identity(request)
      return current?.actor.role === 'buyer' ? current.actor.subject : null
    },
    async publicBuyer(request) {
      return (await demo.identity(request))?.publicBuyer ?? false
    },
  })
  return (request: Request, address?: string) => demo.handle(request, async input => {
    if (!new URL(input.url).pathname.startsWith('/api/kafka-pay/')) return agenda(input)
    if (!devs) return json({ error: 'not_found' }, 404)
    const current = await demo.identity(input)
    return current ? devs(input, current.actor) : json({ error: 'authentication_required' }, 401)
  }, address)
}
