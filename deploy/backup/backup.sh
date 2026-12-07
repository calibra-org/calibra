#!/usr/bin/env bash
# Nightly Raayti backup: Postgres (pg_dump custom format, compressed) + the api storage volume
# (uploads, import/export files), encryption, local retention, an off-box copy, and a mirror of the
# media bucket (product images) with deleted/overwritten objects kept for BACKUP_MEDIA_TRASH_DAYS.
#
# Safety gate: the run refuses to start without encryption (BACKUP_AGE_RECIPIENT or
# BACKUP_GPG_RECIPIENT) and an off-box target (BACKUP_RCLONE_REMOTE or BACKUP_RSYNC_TARGET): a
# plaintext backup that only lives on the VPS is not a backup. BACKUP_ALLOW_UNSAFE=1 overrides it
# (local rehearsals only).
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
#   SKIP_STORAGE=1 / SKIP_OFFBOX=1 / SKIP_MEDIA=1 to skip those steps (SKIP_OFFBOX also lifts the
#   off-box half of the safety gate, for tests).
#
# Media mirror (needs rclone): BACKUP_MEDIA_REMOTE, an rclone remote:bucket/path, e.g.
# arvan:raayti-backups/media. The source is the app's own MEDIA_S3_* settings; an endpoint on a compose
# service name (the on-box MinIO, http://minio:9000) is reached through that container's address.
# Objects the sync would delete or overwrite move to <remote:bucket>/media-trash/<stamp>/ and are
# pruned after BACKUP_MEDIA_TRASH_DAYS (default 30).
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
POSTGRES_DB="${POSTGRES_DB:-raayti}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/raayti}"
KEEP_DAILY="${BACKUP_KEEP_DAILY:-7}"
KEEP_WEEKLY="${BACKUP_KEEP_WEEKLY:-4}"
KEEP_MONTHLY="${BACKUP_KEEP_MONTHLY:-6}"
MEDIA_TRASH_DAYS="${BACKUP_MEDIA_TRASH_DAYS:-30}"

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

if [ "${BACKUP_ALLOW_UNSAFE:-0}" != "1" ]; then
    if [ -z "${BACKUP_AGE_RECIPIENT:-}" ] && [ -z "${BACKUP_GPG_RECIPIENT:-}" ]; then
        die "no encryption configured: set BACKUP_AGE_RECIPIENT (an age1… public key; the private key stays off this server) or BACKUP_GPG_RECIPIENT. BACKUP_ALLOW_UNSAFE=1 overrides (rehearsals only)"
    fi
    if [ "${SKIP_OFFBOX:-0}" != "1" ] && [ -z "${BACKUP_RCLONE_REMOTE:-}" ] && [ -z "${BACKUP_RSYNC_TARGET:-}" ]; then
        die "no off-box target configured: set BACKUP_RCLONE_REMOTE (e.g. arvan:raayti-backups/snapshots) or BACKUP_RSYNC_TARGET. BACKUP_ALLOW_UNSAFE=1 overrides (rehearsals only)"
    fi
fi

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
fi

# Media mirror: product images live in object storage, not in the dump or the storage volume.
media=false
if [ "${SKIP_MEDIA:-0}" != "1" ] && [ -n "${BACKUP_MEDIA_REMOTE:-}" ]; then
    command -v rclone >/dev/null || die "BACKUP_MEDIA_REMOTE set but 'rclone' is not installed"
    [ -n "${MEDIA_S3_BUCKET:-}" ] || die "BACKUP_MEDIA_REMOTE set but MEDIA_S3_BUCKET is empty"
    case "$BACKUP_MEDIA_REMOTE" in
        *:*/*) ;;
        *) die "BACKUP_MEDIA_REMOTE must be remote:bucket/path (e.g. arvan:raayti-backups/media)" ;;
    esac
    endpoint="${MEDIA_S3_ENDPOINT:-}"
    host="$(printf '%s' "$endpoint" | sed -E 's#^[a-z]+://##; s#[:/].*$##')"
    if [ -n "$host" ] && ! getent hosts "$host" >/dev/null 2>&1; then
        cid="$($COMPOSE ps -q "$host" 2>/dev/null | head -n1)"
        [ -n "$cid" ] || die "media endpoint host '$host' does not resolve and is not a running compose service"
        ip="$(docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}' "$cid" | awk '{print $1}')"
        [ -n "$ip" ] || die "could not find the address of the '$host' container"
        endpoint="$(printf '%s' "$endpoint" | sed -E "s#^([a-z]+://)$host#\1$ip#")"
    fi
    trash_root="${BACKUP_MEDIA_REMOTE%%/*}/media-trash"
    log "mirroring media bucket $MEDIA_S3_BUCKET to $BACKUP_MEDIA_REMOTE"
    RCLONE_CONFIG_RAAYTIMEDIA_TYPE=s3 \
        RCLONE_CONFIG_RAAYTIMEDIA_PROVIDER=Other \
        RCLONE_CONFIG_RAAYTIMEDIA_ENDPOINT="$endpoint" \
        RCLONE_CONFIG_RAAYTIMEDIA_REGION="${MEDIA_S3_REGION:-us-east-1}" \
        RCLONE_CONFIG_RAAYTIMEDIA_ACCESS_KEY_ID="${MEDIA_S3_ACCESS_KEY_ID:-}" \
        RCLONE_CONFIG_RAAYTIMEDIA_SECRET_ACCESS_KEY="${MEDIA_S3_SECRET_ACCESS_KEY:-}" \
        RCLONE_CONFIG_RAAYTIMEDIA_FORCE_PATH_STYLE="${MEDIA_S3_FORCE_PATH_STYLE:-true}" \
        rclone sync "raaytimedia:$MEDIA_S3_BUCKET" "$BACKUP_MEDIA_REMOTE" \
        --backup-dir "$trash_root/$STAMP" --fast-list --transfers 4 --checkers 8
    rclone delete "$trash_root" --min-age "${MEDIA_TRASH_DAYS}d" --rmdirs 2>/dev/null || true
    media=true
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
printf '{"finished_at":"%s","stamp":"%s","size_bytes":%s,"files":[%s],"encrypted":%s,"offbox":%s,"media":%s}\n' \
    "$(date -u +%FT%TZ)" "$STAMP" "$(du -sb "$DEST" | cut -f1)" "${files_json%,}" "$encrypted" "$offbox" "$media" \
    >"$STATUS_DIR/.last-success.json.tmp"
chmod 644 "$STATUS_DIR/.last-success.json.tmp"
mv -f "$STATUS_DIR/.last-success.json.tmp" "$STATUS_DIR/last-success.json"

log "done"
