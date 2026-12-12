#!/bin/sh
set -eu
cd "$(dirname "$0")/.."

if [ "${1:-}" = start ] && [ ! -f .env.psico.local ]; then
  umask 077
  admin=$(openssl rand -hex 32)
  runtime=$(openssl rand -hex 32)
  session=$(openssl rand -hex 32)
  (
    set -C
    cat > .env.psico.local <<ENV
PSICO_DB_ADMIN_PASSWORD=$admin
PSICO_DB_RUNTIME_PASSWORD=$runtime
PSICO_DB_PORT=55493
PSICO_SESSION_KEY=$session
PSICO_ENABLE_LOCAL_DEMO=1
PSICO_HOLD_MINUTES=10
ENV
  )
fi

compose() {
  docker compose --env-file .env.psico.local -f compose.psico.yaml -p psico-kass-commercial "$@"
}

case "${1:-}" in
  start) compose up -d --wait db ;;
  stop) compose stop db ;;
  status) compose ps ;;
  *) echo 'Uso: scripts/commercial-db.sh start|stop|status' >&2; exit 2 ;;
esac
