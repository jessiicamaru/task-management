#!/bin/sh
# Container entrypoint for the API (#40): wait for PostgreSQL, apply migrations, then exec the
# server. Runs on every Render deploy, against the production database.
#
# Must stay LF-only and executable (.gitattributes forces LF; the mode bit is committed with
# `git update-index --chmod=+x`). A CRLF shebang fails with `exec format error`.
set -eu

log() {
  printf '{"level":"%s","time":%s,"service":"task-management","component":"entrypoint","msg":"%s"}\n' \
    "$1" "$(date +%s)000" "$2"
}

# Render's managed PostgreSQL needs TLS with a certificate the container cannot verify; the app
# uses rejectUnauthorized: false for the same reason (src/db/pool.ts). node-postgres reads PGSSLMODE.
if [ "${DATABASE_SSL:-false}" = "true" ] || [ "${DATABASE_SSL:-false}" = "1" ]; then
  export PGSSLMODE=no-verify
fi

# 1. Wait for the database — on Render it may still be waking. Bounded: ~30 attempts, backoff
#    capped at 5 s, so a database that never comes up fails the deploy instead of hanging it.
wait_for_database() {
  attempt=1
  max_attempts="${DB_WAIT_ATTEMPTS:-30}"
  while :; do
    if node -e '
      const { Client } = require("pg");
      const client = new Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 3000 });
      client.connect().then(() => client.end()).then(() => process.exit(0), () => process.exit(1));
    ' 2>/dev/null; then
      log info "database is reachable (attempt ${attempt})"
      return 0
    fi
    if [ "$attempt" -ge "$max_attempts" ]; then
      log error "database unreachable after ${max_attempts} attempts; giving up"
      return 1
    fi
    delay=$((attempt < 5 ? attempt : 5))
    log warn "database not reachable yet (attempt ${attempt}/${max_attempts}); retrying in ${delay}s"
    sleep "$delay"
    attempt=$((attempt + 1))
  done
}

if [ "${RUN_MIGRATIONS:-true}" = "false" ]; then
  log info "RUN_MIGRATIONS=false: skipping the database wait and migrations"
else
  wait_for_database

  # 2. Apply migrations. --advisory-lock-mode wait: when two instances start together, the second
  #    blocks on the lock and then finds nothing to apply. The default ("fail") would make the
  #    second instance exit, and the deploy with it.
  log info "applying migrations"
  if ! node node_modules/node-pg-migrate/bin/node-pg-migrate.js up \
    --migrations-dir migrations --advisory-lock-mode wait; then
    # Starting against a half-migrated schema would serve errors to users. Exiting non-zero makes
    # Render mark the deploy failed and keep the previous instance serving.
    log error "migrations failed; not starting the server"
    exit 1
  fi
  log info "migrations are up to date"
fi

# 3. exec, so the server replaces this shell and receives SIGTERM directly (#9). Without exec the
#    signal would stop at the shell and the graceful drain would never run.
log info "starting: $*"
exec "$@"
