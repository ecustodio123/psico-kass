import { spawnSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { lstatSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import postgres from 'postgres'

const ref = 'gazyuzfdmzckxpatuxcq'
const host = 'aws-1-sa-east-1.pooler.supabase.com'
const directory = join(homedir(), '.config/psico-kass/supabase-5b')
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

function read(name, privateFile = true) {
  const path = join(directory, name)
  const info = lstatSync(path)
  const untrustedPermissions = privateFile ? 0o077 : 0o022
  if (!info.isFile() || info.uid !== process.getuid() || (info.mode & untrustedPermissions)) {
    throw new Error('Archivo de configuración inseguro')
  }
  return readFileSync(path, 'utf8')
}

let sql
try {
  const configuration = JSON.parse(read('runtime-private.json'))
  const group = configuration.PSICO_KAFKA_GROUP
  if (configuration.KAFKA_DEMO_PROJECT_REF !== ref || !uuid.test(group)) {
    throw new Error('Identidad de instalación inválida')
  }

  sql = postgres({
    host, port: 5432, database: 'postgres', username: 'postgres.' + ref,
    password: read('db-password').replace(/[\r\n]+$/, ''),
    ssl: { ca: read('pooler-ca.crt', false), servername: host, rejectUnauthorized: true },
    max: 1, prepare: false, connect_timeout: 8, onnotice: () => {},
  })
  const code = randomBytes(32).toString('hex')
  const digest = createHash('sha256').update(code).digest('hex')

  await sql.begin(async tx => {
    const [scope] = await tx`select
      (select ssl from pg_stat_ssl where pid=pg_backend_pid()) as tls,
      (select project_ref from kafka_pay_demo.installation) as project,
      exists(select 1 from kafka_pay_recovery.scopes where group_id=${group}::uuid and revoked_at is null) as active`
    if (!scope.tls || scope.project !== ref || !scope.active) throw new Error('Destino o grupo inválido')

    await tx`insert into kafka_pay_demo.invites(digest,role,cohort) values (${digest},'presenter',${group}::uuid)`
    await tx`insert into psico_kass.demo_access(digest,role) values (${digest},'presenter')`
    const clipboard = spawnSync('/usr/bin/pbcopy', { input: code, encoding: 'utf8', stdio: ['pipe', 'ignore', 'ignore'] })
    if (clipboard.status !== 0) throw new Error('Portapapeles inaccesible')
  })

  console.log('Invitación de presentador copiada al portapapeles. Un uso, 15 minutos.')
} catch {
  console.error('No se pudo emitir la invitación. Revisa los archivos privados, la conexión TLS y el acceso al portapapeles.')
  process.exitCode = 1
} finally {
  await sql?.end()
}
