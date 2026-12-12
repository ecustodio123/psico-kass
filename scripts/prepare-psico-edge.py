"""Create a private deployment workdir from the verified release and this checkout."""
import hashlib
import io
import json
import os
import shutil
import sys
import tarfile
import tempfile
from pathlib import Path

RELEASE_SHA256 = 'dbd9bbfdafbe72013082d8177ad7ac1ac1fc808db862a701b028622c6e02d796'
root = Path(__file__).resolve().parents[1]
os.umask(0o077)
release = Path(sys.argv[1]).read_bytes()
if hashlib.sha256(release).hexdigest() != RELEASE_SHA256:
    sys.exit('La distribución no coincide con el SHA-256 autorizado')

with tarfile.open(fileobj=io.BytesIO(release)) as outer:
    manifest = json.load(outer.extractfile('release/manifest.json'))
    checksums = manifest['checksums']
    if (manifest['version'], manifest['apiVersion'], len(checksums)) != ('0.4.0', '1', 34):
        sys.exit('Manifiesto de Kafka Pay inesperado')
    for path, digest in checksums.items():
        if hashlib.sha256(outer.extractfile('release/' + path).read()).hexdigest() != digest:
            sys.exit(f'Huella inválida en {path}')

    staging = root / '.psico-local'
    staging.mkdir(exist_ok=True)
    workdir = Path(tempfile.mkdtemp(prefix='psico-edge-', dir=staging))
    deploy = outer.extractfile('release/hosted-demo/deploy-source.tgz').read()
    with tarfile.open(fileobj=io.BytesIO(deploy)) as bundle:
        bundle.extractall(workdir, filter='data')

    supabase = workdir / 'supabase'
    migrations = supabase / 'migrations'
    official = sorted(Path(path).name for path in checksums if path.startswith('hosted-demo/migrations/') and path.endswith('.sql'))
    if sorted(path.name for path in migrations.glob('*.sql')) != official or len(official) != 11:
        sys.exit('La cadena de migraciones empaquetada no coincide')
    for name in official:
        path = 'hosted-demo/migrations/' + name
        if hashlib.sha256((migrations / name).read_bytes()).hexdigest() != checksums[path]:
            sys.exit(f'Migración empaquetada distinta: {name}')

    commercial = sorted((root / 'supabase/migrations').glob('*.sql'))
    if len(commercial) != 4 or official[-1] >= commercial[0].name or commercial[-1].name != '20261212203223_psico_kass_public_booking.sql':
        sys.exit('La cadena comercial no coincide con el orden aprobado')
    for migration in commercial:
        shutil.copyfile(migration, migrations / migration.name)

    function = supabase / 'functions/psico-commercial'
    function.mkdir()
    app = function / 'app'
    for folder in ('server', 'shared'):
        (app / folder).mkdir(parents=True)
        for source in (root / folder).glob('*.ts'):
            if source.name != 'local.ts':
                shutil.copyfile(source, app / folder / source.name)

    entrypoint = (root / 'supabase/functions/psico-commercial/index.ts').read_text()
    (function / 'index.ts').write_text(entrypoint.replace('../../../server/', './app/server/'))
    core = outer.extractfile('release/packages/kafka-pay-core-0.4.0.tgz').read()
    with tarfile.open(fileobj=io.BytesIO(core)) as package:
        package.extractall(function / 'vendor', filter='data')
    if not (function / 'vendor/package/dist/index.js').is_file():
        sys.exit('No se encontró el punto de entrada oficial de Kafka Pay Core')
    # Deno resolves the emitted .js specifiers literally. Keep the verified package
    # unchanged and adapt only the separate type declarations used by the wrapper.
    types = function / 'core-types'
    types.mkdir()
    for declaration in (function / 'vendor/package/dist').glob('*.d.ts'):
        (types / declaration.name).write_text(declaration.read_text().replace(".js'", ".d.ts'"))
    (function / 'kafka-core.ts').write_text(
        'import { isHostedDemoConfirmation as matches } from "./vendor/package/dist/index.js"\n'
        'import type { HostedDemoConfirmation } from "./core-types/index.d.ts"\n'
        'export { merchantApiVersion } from "./vendor/package/dist/index.js"\n'
        'export type { CheckoutMethod, HostedDemoConfirmation, MerchantCheckout, MerchantOrderAuthorization }'
        ' from "./core-types/index.d.ts"\n'
        'export function isHostedDemoConfirmation(value: unknown): value is HostedDemoConfirmation {\n'
        '  return matches(value)\n'
        '}\n'
    )
    (function / 'deno.json').write_text(json.dumps({'imports': {
        'postgres': 'npm:postgres@3.4.8',
        '@kafka-pay/core': './kafka-core.ts',
    }}, indent=2) + '\n')
    with (supabase / 'config.toml').open('a') as config:
        config.write('\n[functions.psico-commercial]\nverify_jwt = false\n')
    print(workdir)
