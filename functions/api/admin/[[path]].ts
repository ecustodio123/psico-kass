import { adminRest } from '../../../server/rest/admin.ts'
import type { RestEnv } from '../../../server/rest/supabase.ts'

export function onRequest({ request, env }: { request: Request; env: RestEnv }) {
  return adminRest(request, env)
}
