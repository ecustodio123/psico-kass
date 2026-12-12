import { createHash, randomBytes } from 'node:crypto'
import postgres, { type Sql } from 'postgres'

const env = process.env
export function localAdmin() {
  return postgres({
    host: '127.0.0.1', port: Number(env.PSICO_DB_PORT ?? 55493), database: 'postgres',
    username: 'supabase_admin', password: env.PSICO_DB_ADMIN_PASSWORD, max: 2, prepare: false,
  })
}

export async function presenterCode(admin: Sql) {
  const group = env.PSICO_KAFKA_GROUP
  if (!group) throw new Error('Falta el grupo de Hosted Demo local')
  const code = randomBytes(32).toString('hex')
  const digest = createHash('sha256').update(code).digest('hex')
  await admin.begin(async transaction => {
    const tx = transaction as typeof transaction & Sql
    await tx`insert into kafka_pay_demo.invites(digest,role,cohort) values
      (${digest},'presenter',${group}::uuid)`
    await tx`insert into psico_kass.demo_access(digest,role) values (${digest},'presenter')`
  })
  return code
}
