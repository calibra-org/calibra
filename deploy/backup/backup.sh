#!/usr/bin/env bash
# Nightly Raayti backup: Postgres (pg_dump custom format, compressed) + the api storage volume
# (uploads, import/export files), optional encryption, local retention, optional off-box copy.
#
#   deploy/backup/backup.sh                  # reads deploy/.env
#   ENV_FILE=/srv/raayti/deploy/.env deploy/backup/backup.sh
#
# Host crontab (root), 02:15 Asia/Tehran = 22:45 UTC:
#   45 22 * * *  /srv/raayti/deploy/backup/backup.sh >>/var/log/raayti-backup.log 2>&1
#
# Layout:  $BACKUP_DIR/daily/<UTC stamp>/{db.dump,storage.tar.gz}[.age|.gpg] + SHA256SUMS
#          Sundays are also kept under weekly/, the 1st of the month under monthly/ (hard links).
#          status/last-success.json is rewritten after every successful run (console → Backups).
#
# Overridable for tests / non-compose hosts:
#   PG_EXEC       command prefix that runs pg_dump inside the db host   (default: compose exec postgres)
#   STORAGE_EXEC  command prefix that runs tar where storage lives      (default: compose exec api)
#   STORAGE_PATH  storage root inside that environment                  (default: /app/storage)
#   SKIP_STORAGE=1 / SKIP_OFFBOX=1 to skip those steps.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEPLOY_DIR="$(dirname "$SCRIPT_DIR")"
ENV_FILE="${ENV_FILE:-$DEPLOY_DIR/.env}"

if [ -f "$ENV_FILE" ]; then
    set -a
    # shellcheck disable=SC1090
    . "$ENV_FILE"
    set +a
fi

COMPOSE="docker compose --project-directory $DEPLOY_DIR -f $DEPLOY_DIR/compose.yaml"
PG_EXEC="${PG_EXEC:-$COMPOSE exec -T postgres}"
STORAGE_EXEC="${STORAGE_EXEC:-$COMPOSE exec -T api}"
STORAGE_PATH="${STORAGE_PATH:-/app/storage}"
POSTGRES_USER="${POSTGRES_USER:-raayti}"
POSTGRES_DB="${POSTGRES_DB:-raayti}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/raayti}"
KEEP_DAILY="${BACKUP_KEEP_DAILY:-7}"
KEEP_WEEKLY="${BACKUP_KEEP_WEEKLY:-4}"
KEEP_MONTHLY="${BACKUP_KEEP_MONTHLY:-6}"

log() { printf '%s backup: %s\n' "$(date -u +%FT%TZ)" "$*"; }
die() { log "ERROR: $*"; exit 1; }

encrypt() {
    local file="$1"
    if [ -n "${BACKUP_AGE_RECIPIENT:-}" ]; then
        command -v age >/dev/null || die "BACKUP_AGE_RECIPIENT set but 'age' is not installed"
        age -r "$BACKUP_AGE_RECIPIENT" -o "$file.age" "$file" && rm -f "$file"
        echo "$file.age"
    elif [ -n "${BACKUP_GPG_RECIPIENT:-}" ]; then
        command -v gpg >/dev/null || die "BACKUP_GPG_RECIPIENT set but 'gpg' is not installed"
        gpg --batch --yes --trust-model always -r "$BACKUP_GPG_RECIPIENT" -o "$file.gpg" -e "$file" && rm -f "$file"
        echo "$file.gpg"
    else
        echo "$file"
    fi
}

# Keep the newest N entries of a tier directory.
prune() {
    local dir="$1" keep="$2"
    [ -d "$dir" ] || return 0
    find "$dir" -mindepth 1 -maxdepth 1 -type d | sort -r | tail -n +"$((keep + 1))" | while read -r old; do
        log "pruning $old"
        rm -rf "$old"
    done
}

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
DEST="$BACKUP_DIR/daily/$STAMP"
umask 077
mkdir -p "$DEST"
trap 'log "failed — removing partial $DEST"; rm -rf "$DEST"' ERR

log "dumping database $POSTGRES_DB"
# shellcheck source=derived_tables.sh
. "$SCRIPT_DIR/derived_tables.sh"
EXCLUDE_DATA=()
for table in $DERIVED_TABLES; do EXCLUDE_DATA+=("--exclude-table-data=public.$table"); done
$PG_EXEC pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom --compress=6 "${EXCLUDE_DATA[@]}" >"$DEST/db.dump"
[ -s "$DEST/db.dump" ] || die "empty database dump"
# Sanity: the archive must list its table of contents.
$PG_EXEC pg_restore --list <"$DEST/db.dump" >/dev/null || die "dump is not a readable custom-format archive"

if [ "${SKIP_STORAGE:-0}" != "1" ]; then
    log "archiving storage ($STORAGE_PATH)"
    $STORAGE_EXEC tar -C "$STORAGE_PATH" -czf - . >"$DEST/storage.tar.gz"
    tar -tzf "$DEST/storage.tar.gz" >/dev/null || die "storage archive is corrupt"
fi

files=()
for f in "$DEST"/db.dump "$DEST"/storage.tar.gz; do
    [ -f "$f" ] || continue
    files+=("$(basename "$(encrypt "$f")")")
done
(cd "$DEST" && sha256sum "${files[@]}" >SHA256SUMS)
trap - ERR
log "wrote $DEST ($(du -sh "$DEST" | cut -f1))"

if [ "$(date -u +%u)" = "7" ]; then
    mkdir -p "$BACKUP_DIR/weekly" && cp -al "$DEST" "$BACKUP_DIR/weekly/$STAMP"
fi
if [ "$(date -u +%d)" = "01" ]; then
    mkdir -p "$BACKUP_DIR/monthly" && cp -al "$DEST" "$BACKUP_DIR/monthly/$STAMP"
fi
prune "$BACKUP_DIR/daily" "$KEEP_DAILY"
prune "$BACKUP_DIR/weekly" "$KEEP_WEEKLY"
prune "$BACKUP_DIR/monthly" "$KEEP_MONTHLY"

if [ "${SKIP_OFFBOX:-0}" != "1" ]; then
    if [ -n "${BACKUP_RCLONE_REMOTE:-}" ]; then
        command -v rclone >/dev/null || die "BACKUP_RCLONE_REMOTE set but 'rclone' is not installed"
        log "copying to $BACKUP_RCLONE_REMOTE"
        rclone sync "$BACKUP_DIR" "$BACKUP_RCLONE_REMOTE" --fast-list --transfers 2
    fi
    if [ -n "${BACKUP_RSYNC_TARGET:-}" ]; then
        log "rsyncing to $BACKUP_RSYNC_TARGET"
        rsync -a --delete -H "$BACKUP_DIR/" "$BACKUP_RSYNC_TARGET/"
    fi
    if [ -z "${BACKUP_RCLONE_REMOTE:-}" ] && [ -z "${BACKUP_RSYNC_TARGET:-}" ]; then
        log "WARNING: no off-box target configured — backups exist only on this VPS"
    fi
fi

# Success marker for the console's Infrastructure → Backups panel. The api mounts ONLY this status
# directory (read-only, compose.yaml), never the dumps. World-readable on purpose: the api runs as an
# unprivileged user and the marker holds no secrets (time, size, file names, flags). Written via a
# temp file + rename so a reader never sees half a JSON document.
STATUS_DIR="$BACKUP_DIR/status"
mkdir -p "$STATUS_DIR"
chmod 755 "$STATUS_DIR"
offbox=false
if [ "${SKIP_OFFBOX:-0}" != "1" ] && { [ -n "${BACKUP_RCLONE_REMOTE:-}" ] || [ -n "${BACKUP_RSYNC_TARGET:-}" ]; }; then
    offbox=true
fi
encrypted=false
if [ -n "${BACKUP_AGE_RECIPIENT:-}" ] || [ -n "${BACKUP_GPG_RECIPIENT:-}" ]; then
    encrypted=true
fi
files_json="$(printf '"%s",' "${files[@]}")"
printf '{"finished_at":"%s","stamp":"%s","size_bytes":%s,"files":[%s],"encrypted":%s,"offbox":%s}\n' \
    "$(date -u +%FT%TZ)" "$STAMP" "$(du -sb "$DEST" | cut -f1)" "${files_json%,}" "$encrypted" "$offbox" \
    >"$STATUS_DIR/.last-success.json.tmp"
chmod 644 "$STATUS_DIR/.last-success.json.tmp"
mv -f "$STATUS_DIR/.last-success.json.tmp" "$STATUS_DIR/last-success.json"

log "done"
