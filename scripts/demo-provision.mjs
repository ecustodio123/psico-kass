import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { appendFile, writeFile } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import postgres from 'postgres'

const env = process.env
const sql = postgres({
  host: '127.0.0.1', port: Number(env.PSICO_DB_PORT ?? 55493), database: 'postgres',
  username: 'supabase_admin', password: env.PSICO_DB_ADMIN_PASSWORD, max: 1, prepare: false,
})
const hash = value => createHash('sha256').update(value).digest('hex')
const settings = '.psico-local/financial.env'
try {
  if (process.argv[2] === 'ready') {
    const base = 'http://127.0.0.1:43921/functions/v1'
    const version = { 'x-kafka-pay-version': '1' }
    let healthy = false
    for (let attempt = 0; attempt < 15 && !healthy; attempt++) {
      try {
        const checkout = await fetch(base + '/merchant-hosted-demo/readiness', {
          headers: { ...version, authorization: 'Bearer ' + env.KAFKA_DEMO_BRIDGE_KEY, 'x-demo-origin': 'http://127.0.0.1:43871' },
          signal: AbortSignal.timeout(1500),
        })
        if (checkout.ok) {
          const reader = await fetch(base + `/merchant-recovery/v1/obligations/${randomUUID()}/confirmation`, {
            headers: { ...version, authorization: 'Bearer ' + env.PSICO_KAFKA_RECOVERY_ID + '.' + env.PSICO_KAFKA_RECOVERY_SECRET },
            signal: AbortSignal.timeout(1500),
          })
          healthy = reader.status === 404 && (await reader.json()).error === 'obligation_not_found'
        }
      } catch {
        // The two Edge Runtime processes may still be starting.
      }
      if (!healthy) await delay(1000)
    }
    if (!healthy) throw new Error('Hosted Demo no está disponible')
    console.log('Checkout y recuperación de Hosted Demo disponibles')
  } else if (process.argv[2] === 'invite') {
    const code = randomBytes(32).toString('hex')
    await sql.begin(async tx => {
      await tx`insert into kafka_pay_demo.invites(digest,role,cohort) values
        (${hash(code)},'presenter',${env.PSICO_KAFKA_GROUP}::uuid)`
      await tx`insert into psico_kass.demo_access(digest,role) values (${hash(code)},'presenter')`
    })
    await writeFile('.psico-local/presenter-invite.txt', code + '\n', { mode: 0o600 })
    console.log('Invitación de presentador guardada en .psico-local/presenter-invite.txt')
  } else {
    for (const [role, value] of [
      ['psico_kass_runtime', env.PSICO_DB_RUNTIME_PASSWORD], ['psico_kass_finance', env.PSICO_FINANCE_PASSWORD],
      ['kafka_pay_demo_runtime', env.PSICO_KAFKA_CHECKOUT_PASSWORD], ['kafka_pay_recovery_runtime', env.PSICO_KAFKA_RECOVERY_PASSWORD],
    ]) {
      if (!/^[a-f0-9]{64}$/.test(value ?? '')) throw new Error('Credencial generada inválida')
      await sql.unsafe(`alter role ${role} login password '${value}'`)
    }
    await sql`insert into kafka_pay_demo.installation(project_ref) values ('local-hosted-demo') on conflict do nothing`
    const [{ id: installation }] = await sql`select id from kafka_pay_recovery.installation where singleton`
    await sql`insert into kafka_pay_recovery.merchant default values on conflict do nothing`
    const [{ id: merchant }] = await sql`select id from kafka_pay_recovery.merchant`
    if ((env.PSICO_KAFKA_INSTALLATION && env.PSICO_KAFKA_INSTALLATION !== installation)
      || (env.PSICO_KAFKA_MERCHANT && env.PSICO_KAFKA_MERCHANT !== merchant)) throw new Error('Instalación local distinta')
    await sql`insert into kafka_pay_recovery.scopes(group_id,merchant_id,installation_id) values
      (${env.PSICO_KAFKA_GROUP}::uuid,${merchant}::uuid,${installation}::uuid) on conflict do nothing`
    const [credential] = await sql`select id from kafka_pay_recovery.credentials where id=${env.PSICO_KAFKA_RECOVERY_ID}::uuid`
    if (!credential) await sql`select kafka_pay_recovery.issue_credential(
      ${env.PSICO_KAFKA_GROUP}::uuid,${env.PSICO_KAFKA_RECOVERY_ID}::uuid,
      decode(${hash(env.PSICO_KAFKA_RECOVERY_SECRET)},'hex'),now()+interval '30 days')`
    if (!env.PSICO_KAFKA_INSTALLATION) await appendFile(settings, `PSICO_KAFKA_INSTALLATION=${installation}\nPSICO_KAFKA_MERCHANT=${merchant}\n`, { mode: 0o600 })
  }
} catch {
  console.error('No se pudo provisionar el entorno local. Revisa el destino y el estado de las migraciones.')
  process.exitCode = 1
} finally {
  await sql.end()
}
