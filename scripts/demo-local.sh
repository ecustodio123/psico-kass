#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
umask 077
secrets=.psico-local/financial.env
if [ "${1:-}" = start ]; then
  if [ ! -f .env.psico.local ]; then
    mkdir -p .psico-local
    (
      set -C
      cat > .env.psico.local <<ENV
PSICO_DB_ADMIN_PASSWORD=$(openssl rand -hex 32)
PSICO_DB_RUNTIME_PASSWORD=$(openssl rand -hex 32)
PSICO_DB_PORT=55493
PSICO_ENABLE_LOCAL_DEMO=1
PSICO_HOLD_MINUTES=10
ENV
    )
  fi
  if [ -n "${2:-}" ]; then python3 scripts/verify-kafka-release.py "$2"; fi
  test -f .psico-local/kafka/manifest.json
  if [ ! -f "$secrets" ]; then
    (
      set -C
      cat > "$secrets" <<ENV
PSICO_FINANCE_PASSWORD=$(openssl rand -hex 32)
PSICO_KAFKA_CHECKOUT_PASSWORD=$(openssl rand -hex 32)
PSICO_KAFKA_RECOVERY_PASSWORD=$(openssl rand -hex 32)
KAFKA_DEMO_BRIDGE_KEY=$(openssl rand -hex 32)
PSICO_KAFKA_GROUP=$(uuidgen | tr '[:upper:]' '[:lower:]')
PSICO_KAFKA_RECOVERY_ID=$(uuidgen | tr '[:upper:]' '[:lower:]')
PSICO_KAFKA_RECOVERY_SECRET=$(openssl rand -hex 32)
ENV
    )
  fi
fi

compose() {
  docker compose --env-file .env.psico.local --env-file "$secrets" -f compose.financial.yaml -p psico-kass-integrated "$@"
}
sql() {
  compose exec -T db psql -XAtq -U "${1:-postgres}" -d postgres -v ON_ERROR_STOP=1
}

case "${1:-}" in
  start)
    compose up -d --wait db
    if [ "$(printf '%s\n' "select to_regclass('psico_kass.bookings') is not null;" | sql)" = f ]; then
      if [ -f .psico-local/backup/psico-3.dump ]; then
        shasum -a 256 -c .psico-local/backup/SHA256
        cat <<'SQL' | sql supabase_admin
do $$ begin
  if not exists (select 1 from pg_roles where rolname='psico_kass_engine') then
    create role psico_kass_engine nologin noinherit nobypassrls;
  end if;
  if not exists (select 1 from pg_roles where rolname='psico_kass_runtime') then
    create role psico_kass_runtime nologin noinherit nobypassrls;
  end if;
end $$;
create extension if not exists btree_gist with schema extensions;
SQL
        compose exec -T db pg_restore -U supabase_admin -d postgres --single-transaction --exit-on-error < .psico-local/backup/psico-3.dump
        sql < .psico-local/backup/fingerprint.sql > .psico-local/backup/restored.json
        cmp .psico-local/backup/fingerprint.json .psico-local/backup/restored.json
        echo 'Respaldo comercial restaurado y comprobado'
      else
        sql supabase_admin < supabase/migrations/20261212033019_psico_kass_commercial.sql
      fi
    fi
    if [ "$(printf '%s\n' "select to_regnamespace('kafka_pay_recovery') is not null;" | sql)" = f ]; then
      printf '%s\n' 'grant usage on schema realtime to postgres; grant execute on all functions in schema realtime to postgres;' | sql supabase_admin
      (
        printf '%s\n' 'begin;'
        for migration in .psico-local/kafka/migrations/*.sql; do cat "$migration"; printf '\n'; done
        printf '%s\n' 'commit;'
      ) | sql
      echo 'Migraciones oficiales de Hosted Demo aplicadas'
    fi
    if [ "$(printf '%s\n' "select to_regclass('psico_kass.payment_intents') is not null;" | sql)" = f ]; then
      sql supabase_admin < supabase/migrations/20261212042234_psico_kass_financial_integration.sql
    fi
    if [ "$(printf '%s\n' "select to_regclass('psico_kass.demo_access') is not null;" | sql)" = f ]; then
      sql supabase_admin < supabase/migrations/20261212042747_psico_kass_demo_access.sql
    fi
    if [ "$(printf '%s\n' "select to_regclass('psico_kass.public_booking_limits') is not null;" | sql)" = f ]; then
      sql supabase_admin < supabase/migrations/20261212203223_psico_kass_public_booking.sql
    fi
    node --env-file=.env.psico.local --env-file="$secrets" scripts/demo-provision.mjs
    compose up -d checkout recovery edge-proxy
    node --env-file=.env.psico.local --env-file="$secrets" scripts/demo-provision.mjs ready
    ;;
  invite) node --env-file=.env.psico.local --env-file="$secrets" scripts/demo-provision.mjs invite ;;
  stop) compose stop ;;
  status) compose ps ;;
  *) echo 'Uso: scripts/demo-local.sh start [archivo 0.4.0]|invite|stop|status' >&2; exit 2 ;;
esac
