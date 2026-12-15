import { commercialRest } from '../../../server/rest/agenda.ts'
import type { RestEnv } from '../../../server/rest/supabase.ts'

export function onRequest({ request, env }: { request: Request; env: RestEnv }) {
  return commercialRest(request, env)
}
