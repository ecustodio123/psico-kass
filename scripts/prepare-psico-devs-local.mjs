import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

process.umask(0o077)
const base = resolve(process.argv[2] ?? join(homedir(), '.config/psico-kass/psico-8-local'))
const release = join(base, 'delivery/release')
const receipt = JSON.parse(readFileSync(join(base, 'state/receipt.json')))
const settings = JSON.parse(readFileSync(join(base, 'state/settings.json')))
const manifest = JSON.parse(readFileSync(join(release, 'manifest.json')))
assert.equal(receipt.project, 'local-culqi-devs')
assert.equal(receipt.checks.charges, 'disabled')
assert.equal(receipt.version, '0.5.0')
assert.equal(settings.installation, receipt.installationId)
const output = (command, args, env = process.env) => execFileSync(command, args, {
  encoding: 'utf8', env, stdio: ['ignore', 'pipe', 'pipe'],
}).trim()
const [merchant, recovery] = receipt.edges.map(value => {
  const url = new URL(value)
  assert(url.protocol === 'http:' && url.hostname === '127.0.0.1' && url.port && url.pathname === '/')
  return Number(url.port)
})
const devices = output('docker', ['ps', '--filter', 'label=com.kafkapay.installer', '--format', '{{.Names}}']).split('\n')
const service = devices.find(name => /^kafka-pay-[a-f0-9]+-0$/.test(name)
  && output('docker', ['port', name, '9000/tcp']) === '127.0.0.1:' + merchant)
assert(service)
const network = service.slice(0, -2)
assert.equal(output('docker', ['inspect', '--format', '{{ index .Config.Labels "com.kafkapay.installer" }}', service]),
  network.slice('kafka-pay-'.length))
const source = join(base, 'fixture-source')
mkdirSync(source, { recursive: true })
output('tar', ['-xzf', join(release, 'culqi-devs/deploy-source.tgz'), '-C', source])
mkdirSync(join(source, 'supabase/tests'), { recursive: true })
cpSync('scripts/culqi-devs-fixture.ts', join(source, 'supabase/tests/psico-fixture.ts'))
output('docker', ['run', '--rm', '--mount', `type=bind,source=${source},target=/repo,readonly`,
  '--mount', `type=bind,source=${base},target=/out`, manifest.edgeImage, 'bundle', '--entrypoint',
  '/repo/supabase/tests/psico-fixture.ts', '--output', '/out/psico-fixture.eszip', '--timeout', '45'])
const env = { KAFKA_CULQI_PROJECT_REF: 'local-culqi-devs', KAFKA_CULQI_INSTALLATION_ID: settings.installation,
  KAFKA_CULQI_MERCHANT_ID: settings.merchant, KAFKA_CULQI_POOLER_HOST: 'db',
  KAFKA_CULQI_DATABASE_URL: `postgresql://kafka_pay_culqi_runtime:${settings.runtime}@db:5432/postgres`,
  KAFKA_CULQI_BRIDGE_KEY: settings.bridge, KAFKA_CULQI_OPERATOR_KEY: settings.operator, KAFKA_CULQI_CARD_CHARGES: 'enabled',
  CULQI_PUBLIC_KEY: 'pk_test_' + '0'.repeat(16), CULQI_SECRET_KEY: 'sk_test_' + '0'.repeat(16) }
const fixture = network + '-psico-fixture'
const existing = output('docker', ['ps', '-a', '--filter', `name=^${fixture}$`, '--format', '{{.Names}}'])
if (existing === fixture) {
  assert.equal(output('docker', ['inspect', '--format', '{{ index .Config.Labels "com.psicokass.fixture" }}', fixture]), network)
  output('docker', ['rm', '-f', fixture])
}
output('docker', ['run', '--rm', '-d', '--name', fixture, '--network', network, '-p', '127.0.0.1::9000',
  '--label', `com.psicokass.fixture=${network}`,
  ...Object.keys(env).flatMap(key => ['-e', key]), '--mount',
  `type=bind,source=${join(base, 'psico-fixture.eszip')},target=/fixture.eszip,readonly`,
  manifest.edgeImage, 'start', '--main-service', '/fixture.eszip'], { ...process.env, ...env })
const address = output('docker', ['port', fixture, '9000/tcp'])
assert.match(address, /^127\.0\.0\.1:\d+$/)
writeFileSync(join(base, 'psico-api.env'), [
  `PSICO_DEVS_CHECKOUT_ENDPOINT=http://${address}`,
  `PSICO_DEVS_RECOVERY_ENDPOINT=http://127.0.0.1:${recovery}`,
  `PSICO_DEVS_BRIDGE_KEY=${settings.bridge}`, `PSICO_DEVS_GROUP_ID=${settings.group}`,
  `PSICO_DEVS_INSTALLATION_ID=${settings.installation}`, `PSICO_DEVS_MERCHANT_ID=${settings.merchant}`,
  `PSICO_DEVS_RECOVERY_BEARER=${settings.credential}.${settings.recovery}`, `PSICO_DEVS_FIXTURE_OPERATOR=${settings.operator}`,
].join('\n') + '\n', { mode: 0o600 })
console.log('Fixture Edge solo loopback lista. El checkout oficial del Installer conserva el despacho deshabilitado.')
