#!/usr/bin/env bash
# Restore a Raayti backup produced by backup.sh.
#
#   deploy/backup/restore.sh --from /var/backups/raayti/daily/<stamp> --db raayti_restore
#   deploy/backup/restore.sh --from <dir> --db raayti_restore --verify-against raayti
#   deploy/backup/restore.sh --from <dir> --db raayti --replace --storage    # real disaster recovery
#
#   --from DIR             backup directory (holds db.dump[.age|.gpg], storage.tar.gz[...], SHA256SUMS)
#   --db NAME              target database. Must NOT exist unless --replace is given.
#   --replace              drop and recreate the target (stop api/worker/scheduler first!)
#   --storage              also restore storage.tar.gz into STORAGE_PATH (replaces its contents)
#   --verify-against NAME  after restoring, compare exact row counts of every public table with NAME
#
# The roles referenced by the dump (raayti_app, raayti_admin) must already exist on the target
# cluster — on a fresh server run `docker compose run --rm ops node ace db:bootstrap-roles` first.
# Decryption: age uses BACKUP_AGE_IDENTITY (path to the private key file); gpg uses its keyring.
#
# Same PG_EXEC / STORAGE_EXEC / STORAGE_PATH overrides as backup.sh.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEPLOY_DIR="$(dirname "$SCRIPT_DIR")"
ENV_FILE="${ENV_FILE:-$DEPLOY_DIR/.env}"
# The env file is compose's KEY=value format, read as data: never sourced, so a value with spaces,
# `$` or backticks stays literal (compose's surrounding quotes are stripped, as compose does).
load_env_file() {
    local line key value
    while IFS= read -r line || [ -n "$line" ]; do
        [[ "$line" =~ ^[A-Za-z_][A-Za-z0-9_]*= ]] || continue
        key="${line%%=*}"
        value="${line#*=}"
        if [ "${#value}" -ge 2 ]; then
            case "$value" in
                \"*\" | \'*\') value="${value:1:${#value}-2}" ;;
            esac
        fi
        export "$key=$value"
    done <"$1"
}

if [ -f "$ENV_FILE" ]; then
    load_env_file "$ENV_FILE"
fi

COMPOSE="docker compose --project-directory $DEPLOY_DIR -f $DEPLOY_DIR/compose.yaml"
PG_EXEC="${PG_EXEC:-$COMPOSE exec -T postgres}"
STORAGE_EXEC="${STORAGE_EXEC:-$COMPOSE exec -T api}"
STORAGE_PATH="${STORAGE_PATH:-/app/storage}"
POSTGRES_USER="${POSTGRES_USER:-raayti}"

log() { printf '%s restore: %s\n' "$(date -u +%FT%TZ)" "$*" >&2; }
die() { log "ERROR: $*"; exit 1; }

FROM="" DB="" REPLACE=0 STORAGE=0 VERIFY=""
while [ $# -gt 0 ]; do
    case "$1" in
        --from) FROM="$2"; shift 2 ;;
        --db) DB="$2"; shift 2 ;;
        --replace) REPLACE=1; shift ;;
        --storage) STORAGE=1; shift ;;
        --verify-against) VERIFY="$2"; shift 2 ;;
        -h | --help) sed -n '2,22p' "$0"; exit 0 ;;
        *) die "unknown argument: $1" ;;
    esac
done
[ -n "$FROM" ] && [ -d "$FROM" ] || die "--from must be a backup directory"
[ -n "$DB" ] || die "--db is required"
[[ "$DB" =~ ^[a-z_][a-z0-9_]*$ ]] || die "--db must be a plain lowercase identifier"

psql_admin() { $PG_EXEC psql -U "$POSTGRES_USER" -d postgres -v ON_ERROR_STOP=1 -Atq "$@"; }

log "verifying checksums"
(cd "$FROM" && sha256sum --check --quiet SHA256SUMS) || die "checksum mismatch in $FROM"

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

# Echo the path of a plaintext copy of <base> from the backup dir (decrypting if needed).
plain() {
    local base="$1"
    if [ -f "$FROM/$base" ]; then
        echo "$FROM/$base"
    elif [ -f "$FROM/$base.age" ]; then
        [ -n "${BACKUP_AGE_IDENTITY:-}" ] || die "$base is age-encrypted; set BACKUP_AGE_IDENTITY"
        age -d -i "$BACKUP_AGE_IDENTITY" -o "$WORK/$base" "$FROM/$base.age"
        echo "$WORK/$base"
    elif [ -f "$FROM/$base.gpg" ]; then
        gpg --batch --yes -o "$WORK/$base" -d "$FROM/$base.gpg"
        echo "$WORK/$base"
    else
        echo ""
    fi
}

DUMP="$(plain db.dump)"
[ -n "$DUMP" ] || die "no db.dump in $FROM"

exists="$(psql_admin -c "SELECT 1 FROM pg_database WHERE datname = '$DB'")"
if [ "$exists" = "1" ]; then
    [ "$REPLACE" = "1" ] || die "database $DB exists — pass --replace to drop it (stop the apps first)"
    log "dropping $DB"
    psql_admin -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '$DB' AND pid <> pg_backend_pid()" >/dev/null
    psql_admin -c "DROP DATABASE \"$DB\""
fi
log "creating $DB"
psql_admin -c "CREATE DATABASE \"$DB\" OWNER \"$POSTGRES_USER\""

log "restoring $DUMP → $DB"
$PG_EXEC pg_restore -U "$POSTGRES_USER" -d "$DB" --exit-on-error --no-password <"$DUMP"

if [ "$STORAGE" = "1" ]; then
    ARCHIVE="$(plain storage.tar.gz)"
    [ -n "$ARCHIVE" ] || die "--storage given but no storage.tar.gz in $FROM"
    log "restoring storage into $STORAGE_PATH"
    $STORAGE_EXEC sh -c "find '$STORAGE_PATH' -mindepth 1 -delete && tar -C '$STORAGE_PATH' -xzf -" <"$ARCHIVE"
fi

if [ -n "$VERIFY" ]; then
    log "comparing row counts: $VERIFY vs $DB"
    # shellcheck source=derived_tables.sh
    . "$SCRIPT_DIR/derived_tables.sh"
    SKIP="'$(echo "$DERIVED_TABLES" | sed "s/ /','/g")'"
    count_all() {
        local db="$1"
        $PG_EXEC psql -U "$POSTGRES_USER" -d "$db" -v ON_ERROR_STOP=1 -Atq -c "
            SELECT string_agg(format('SELECT %L AS t, count(*) AS n FROM public.%I', tablename, tablename), ' UNION ALL ' ORDER BY tablename)
            FROM pg_tables WHERE schemaname = 'public' AND tablename NOT IN ($SKIP)" |
            $PG_EXEC psql -U "$POSTGRES_USER" -d "$db" -v ON_ERROR_STOP=1 -AtqF ' '
    }
    count_all "$VERIFY" | sort >"$WORK/source.counts"
    count_all "$DB" | sort >"$WORK/restored.counts"
    tables="$(wc -l <"$WORK/source.counts")"
    rows="$(awk '{s += $2} END {print s + 0}' "$WORK/source.counts")"
    if diff -u "$WORK/source.counts" "$WORK/restored.counts" >&2; then
        log "row-count parity OK: $tables tables, $rows rows"
    else
        die "row counts differ (see diff above)"
    fi
fi

log "done — point DB_DATABASE at $DB (or it already is) and start the apps"
