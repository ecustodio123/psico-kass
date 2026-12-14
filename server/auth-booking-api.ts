import type { Sql } from 'postgres'
import { commercialHandler, json } from './commercial.ts'
import { culqiDevs, type DevsConfig } from './culqi-devs.ts'
import { FinanceError, financeStore } from './finance-store.ts'
import { commercialRepository } from './repository.ts'
import type { supabaseBuyer } from './supabase-buyer.ts'

export function authBookingApi(agendaSql: Sql, financeSql: Sql, holdMinutes: number,
  auth: ReturnType<typeof supabaseBuyer>, devs: DevsConfig) {
  const finance = culqiDevs(financeStore(financeSql, devs.scope), devs)
  const sessions = new WeakMap<Request, ReturnType<typeof auth.session>>()
  const agenda = commercialHandler(commercialRepository(agendaSql, holdMinutes), {
    async subject(request) {
      const actor = await sessions.get(request)
      return actor?.role === 'buyer' ? actor.subject : null
    },
    publicBuyer: () => true,
  })
  return async (request: Request) => {
    const path = new URL(request.url).pathname
    try {
      if (path === '/api/commercial/auth/password' && request.method === 'POST') return await auth.login(request)
      if (path === '/api/commercial/logout' && request.method === 'POST') return auth.logout()
      if (path === '/api/commercial/guest') return json({ error: 'authentication_required' }, 401)
      const session = auth.session(request)
      sessions.set(request, session)
      const actor = await session
      if (!actor) return json({ error: 'authentication_required' }, 401)
      if (path === '/api/commercial/session' && request.method === 'GET') return json({ active: true, role: actor.role })
      if (path.startsWith('/api/kafka-pay/')) return await finance(request, actor)
      return await agenda(request)
    } catch (error) {
      if (error instanceof FinanceError) return json({ error: error.code }, error.status,
        error.retryAfter ? { 'Retry-After': error.retryAfter } : {})
      return json({ error: 'unavailable' }, 503)
    }
  }
}
