import { publicComplaints } from '../../server/rest/complaints.ts'
import type { RestEnv } from '../../server/rest/supabase.ts'

export function onRequest({ request, env }: { request: Request; env: RestEnv }) {
  return publicComplaints(request, env)
}
