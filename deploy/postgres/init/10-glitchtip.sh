#!/bin/sh
# Runs once, on the FIRST initialisation of the postgres_data volume (docker-entrypoint-initdb.d).
# Creates the role + database GlitchTip uses when the `observability` profile is enabled. Skipped
# when GLITCHTIP_DB_PASSWORD is empty. On an already-initialised volume, run the same two
# statements by hand (RUNBOOK.md §Observability).
set -eu

if [ -z "${GLITCHTIP_DB_PASSWORD:-}" ]; then
    echo "10-glitchtip: GLITCHTIP_DB_PASSWORD unset — skipping the glitchtip database"
    exit 0
fi

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" \
    -v pw="$GLITCHTIP_DB_PASSWORD" <<'SQL'
CREATE ROLE glitchtip LOGIN PASSWORD :'pw';
CREATE DATABASE glitchtip OWNER glitchtip;
SQL
