import { randomBytes } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'

const dir = '.psico-local/admin'
const container = 'psico-kass-integrated-admin-auth'
const db = 'psico-kass-integrated-db-1'
const url = 'http://127.0.0.1:43927'
const docker = (args, input) => execFileSync('docker', args, { input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim()
const sql = input => docker(['exec', '-i', db, 'psql', '-XAtq', '-v', 'ON_ERROR_STOP=1', '-U', 'supabase_admin', '-d', 'postgres'], input)
const random = () => randomBytes(32).toString('hex')
const active = name => docker(['ps', '--filter', 'name=^/' + name + '$', '--format', '{{.Names}}']) === name

async function start() {
  if (!active(db) || docker(['inspect', '--format', '{{index .Config.Labels "com.docker.compose.project"}}', db]) !== 'psico-kass-integrated') {
    throw new Error('Inicia primero la base local de Psico Kass')
  }
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  chmodSync(dir, 0o700)
  const privateFile = dir + '/private.json'
  const existing = existsSync(privateFile)
  if (!existing) writeFileSync(privateFile, JSON.stringify({
    apiPassword: random(), authPassword: random(), jwtKey: random(),
  }), { flag: 'wx', mode: 0o600 })
  chmodSync(privateFile, 0o600)
  let config
  try {
    config = JSON.parse(readFileSync(privateFile, 'utf8'))
  } catch {
    throw new Error('Configuración privada local inválida')
  }
  if (!Object.values(config).every(v => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v))) {
    throw new Error('Configuración privada local inválida')
  }
  if (sql("select to_regclass('psico_kass.admin_users') is not null;") === 'f') {
    sql(readFileSync('supabase/admin-migrations/20261214165553_psico_kass_admin.sql', 'utf8'))
  }
  sql(`alter role psico_kass_admin_runtime login password '${config.apiPassword}';\n`)
  if (!active(container)) {
    sql(`alter role supabase_auth_admin password '${config.authPassword}';\n`)
    const env = {
      API_EXTERNAL_URL: url, GOTRUE_API_HOST: '0.0.0.0', GOTRUE_API_PORT: '9999',
      GOTRUE_DB_DRIVER: 'postgres', GOTRUE_DB_NAMESPACE: 'auth',
      GOTRUE_DB_DATABASE_URL: `postgresql://supabase_auth_admin:${config.authPassword}@db:5432/postgres?search_path=auth`,
      GOTRUE_SITE_URL: 'http://127.0.0.1:43871', GOTRUE_JWT_SECRET: config.jwtKey, GOTRUE_JWT_EXP: '3600',
      GOTRUE_JWT_AUD: 'authenticated', GOTRUE_JWT_ADMIN_ROLES: 'service_role',
      GOTRUE_DISABLE_SIGNUP: 'true', GOTRUE_EXTERNAL_EMAIL_ENABLED: 'true',
    }
    const authEnv = dir + '/auth.env'
    writeFileSync(authEnv, Object.entries(env).map(([k, v]) => k + '=' + v).join('\n') + '\n', { mode: 0o600 })
    chmodSync(authEnv, 0o600)
    docker(['run', '-d', '--rm', '--name', container, '--network', 'psico-kass-integrated_ingress',
      '-p', '127.0.0.1:43927:9999', '--env-file', authEnv, 'public.ecr.aws/supabase/gotrue:v2.199.0'])
  }
  for (let attempt = 0; attempt < 25; attempt++) {
    if (await fetch(url + '/health').then(r => r.ok).catch(() => false)) break
    if (attempt === 24) throw new Error('Supabase Auth local no inició')
    await new Promise(resolve => setTimeout(resolve, 300))
  }
  writeFileSync(dir + '/api.env', `PSICO_ADMIN_DB_PASSWORD=${config.apiPassword}\nPSICO_ADMIN_AUTH_URL=${url}\n`, { mode: 0o600 })
  chmodSync(dir + '/api.env', 0o600)
  console.log('Auth local preparado. Vincula un usuario confirmado existente con el comando link.')
}

try {
  if (process.argv[2] === 'stop') {
    if (active(container)) docker(['stop', container])
  } else if (process.argv[2] === 'start') await start()
  else if (process.argv[2] === 'link') {
    const id = process.argv[3]
    if (!id || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)) {
      throw new Error('Indica el UUID de un usuario confirmado existente')
    }
    const linked = sql(`insert into psico_kass.admin_users(user_id,display_name)
      select id,'Administración' from auth.users where id='${id}' and email_confirmed_at is not null and is_anonymous is false
      on conflict (user_id) do update set is_active=true returning true;`)
    if (linked !== 't') throw new Error('El UUID no corresponde a un usuario local confirmado')
    console.log('Usuario local vinculado')
  } else throw new Error('Uso: node scripts/admin-local.mjs start|stop|link <UUID>')
} catch (error) {
  console.error(error.status !== undefined ? 'Falló una operación del contenedor local de Psico Kass' : error.message)
  process.exitCode = 1
}
