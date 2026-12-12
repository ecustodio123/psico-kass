import hashlib
import json
import os
import shutil
import sys
import tarfile
import tempfile
from pathlib import Path

os.umask(0o077)
source = Path(sys.argv[1])
target = Path('.psico-local/kafka')
expected = 'dbd9bbfdafbe72013082d8177ad7ac1ac1fc808db862a701b028622c6e02d796'
if hashlib.sha256(source.read_bytes()).hexdigest() != expected:
    sys.exit('SHA-256 exterior distinto')
with tempfile.TemporaryDirectory(prefix='psico-kafka-release-') as temporary:
    with tarfile.open(source) as archive:
        for member in archive.getmembers():
            path = Path(member.name)
            if path.is_absolute() or '..' in path.parts or not (member.isfile() or member.isdir()):
                sys.exit('Ruta o tipo de archivo no permitido en la distribución')
        archive.extractall(temporary)
    release = Path(temporary) / 'release'
    manifest = json.loads((release / 'manifest.json').read_bytes())
    if (manifest['version'], manifest['apiVersion'], len(manifest['checksums'])) != ('0.4.0', '1', 34):
        sys.exit('Manifiesto de la distribución incorrecto')
    for name, digest in manifest['checksums'].items():
        if hashlib.sha256((release / name).read_bytes()).hexdigest() != digest:
            sys.exit(f'Huella incorrecta: {name}')
    target.mkdir(parents=True, exist_ok=True)
    for file in ['merchant.eszip', 'recovery.eszip']:
        shutil.copyfile(release / 'hosted-demo' / file, target / file)
    shutil.copytree(release / 'hosted-demo/migrations', target / 'migrations', dirs_exist_ok=True)
    shutil.copyfile(release / 'manifest.json', target / 'manifest.json')
    packages = Path('vendor/kafka-pay')
    packages.mkdir(parents=True, exist_ok=True)
    for name in ('core', 'react'):
        tarball = f'kafka-pay-{name}-0.4.0.tgz'
        shutil.copyfile(release / 'packages' / tarball, packages / tarball)
print('Kafka Pay 0.4.0: 34 huellas verificadas')
