"""Bundle Psico Kass's façade with Core from the Installer's verified release."""
import hashlib
import json
import os
import shutil
import sys
import tarfile
from pathlib import Path

root = Path(__file__).resolve().parents[1]
release = Path(sys.argv[1]).resolve()
target = Path(sys.argv[2]).resolve()
if target.is_relative_to(root):
    sys.exit('Usa un destino privado fuera del checkout')
os.umask(0o077)
manifest = json.loads((release / 'manifest.json').read_text())
version = manifest['version']
package = f'packages/kafka-pay-core-{version}.tgz'
if manifest['apiVersion'] != '1' or {'0.5.0': 50, '0.5.1': 55}.get(version) != len(manifest['checksums']):
    sys.exit('Manifiesto DEVS inesperado')
if hashlib.sha256((release / package).read_bytes()).hexdigest() != manifest['checksums'][package]:
    sys.exit('Core no coincide con el manifiesto DEVS')
function = target / 'supabase/functions/psico-commercial'
function.mkdir(parents=True)
for folder in ('server', 'shared'):
    destination = function / 'app' / folder
    destination.mkdir(parents=True)
    for source in (root / folder).glob('*.ts'):
        if source.name != 'local.ts':
            shutil.copyfile(source, destination / source.name)

entry = (root / 'supabase/functions/psico-commercial/index.ts').read_text()
(function / 'index.ts').write_text(entry.replace('../../../server/', './app/server/'))
with tarfile.open(release / package) as archive:
    archive.extractall(function / 'vendor', filter='data')
emitted = function / 'vendor/package/dist'
types = function / 'core-types'
types.mkdir()
for declaration in emitted.glob('*.d.ts'):
    (types / declaration.name).write_text(declaration.read_text().replace(".js'", ".d.ts'"))
(function / 'kafka-core.ts').write_text(
    'export { merchantApiVersion, isHostedDemoConfirmation, isCulqiDevsConfirmation } from "./vendor/package/dist/index.js"\n'
    'export type { CheckoutMethod, HostedDemoConfirmation, CulqiDevsConfirmation, MerchantCheckout,'
    ' MerchantOrderAuthorization } from "./core-types/index.d.ts"\n'
)
(function / 'deno.json').write_text(json.dumps({'imports': {
    'postgres': 'npm:postgres@3.4.8',
    '@kafka-pay/core': './kafka-core.ts',
}}, indent=2) + '\n')
(target / 'supabase/config.toml').write_text('project_id = "psico-kass"\n[functions.psico-commercial]\nverify_jwt = false\n')
print('Fachada local preparada; no se contactó Supabase.')
