"""Prepare the separate administrative Edge Function without credentials or network access."""
import shutil
import sys
from pathlib import Path

root = Path(__file__).resolve().parents[1]
target = Path(sys.argv[1]).resolve()
if target.is_relative_to(root):
    sys.exit('Usa un directorio nuevo fuera del checkout')
supabase = target / 'supabase'
function = supabase / 'functions/psico-admin'
function.mkdir(parents=True, exist_ok=False)
server = function / 'app/server'
shutil.copytree(root / 'server/admin', server / 'admin')
for name in ('commercial.ts', 'repository.ts'):
    shutil.copyfile(root / 'server' / name, server / name)
shared = function / 'app/shared'
shared.mkdir()
shutil.copytree(root / 'shared/admin', shared / 'admin')
shutil.copyfile(root / 'shared/commercial.ts', shared / 'commercial.ts')
source = root / 'supabase/functions/psico-admin/index.ts'
(function / 'index.ts').write_text(source.read_text().replace('../../../server/', './app/server/'))
(function / 'deno.json').write_text('{"imports":{"postgres":"npm:postgres@3.4.8"}}\n')
(supabase / 'config.toml').write_text('project_id = "psico-kass-admin"\n[functions.psico-admin]\nverify_jwt = false\n')
