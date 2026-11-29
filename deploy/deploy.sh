#!/usr/bin/env bash
# Roll a release onto the VPS: pull images for a tag, migrate, restart, health-check, and roll back
# to the previous tag automatically when the health check fails.
#
# Run ON the VPS from the deploy/ directory (or over ssh, see RUNBOOK.md §Routine deploy):
#
#   ./deploy.sh <tag>            # e.g. the git sha CI pushed (preferred) or `main`
#   ./deploy.sh --rollback       # back to the tag recorded before the last deploy
#
# State: .release (current tag) and .release.previous (the one before) next to compose.yaml.
# Migrations are forward-only: a rollback restarts the old images on the CURRENT schema, so every
# migration must stay backward compatible with the previous release (expand → migrate → contract).
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")"
[ -f .env ] || { echo "deploy: .env missing — copy .env.production.example and fill it" >&2; exit 1; }

log() { printf '%s deploy: %s\n' "$(date -u +%FT%TZ)" "$*"; }
die() { log "ERROR: $*"; exit 1; }

set_tag() {
    if grep -q '^CALIBRA_TAG=' .env; then
        sed -i "s|^CALIBRA_TAG=.*|CALIBRA_TAG=$1|" .env
    else
        echo "CALIBRA_TAG=$1" >>.env
    fi
}

# Liveness through the real edge (-k: this checks routing, not certificate trust — cert expiry is
# watched by Uptime Kuma) plus api readiness (DB + Redis) from inside the container.
health() {
    local domain
    domain="$(grep '^CALIBRA_DOMAIN=' .env | cut -d= -f2-)"
    for _ in $(seq 1 30); do
        if docker compose exec -T api node -e "fetch('http://127.0.0.1:3333/health/ready').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" 2>/dev/null &&
            curl -kfsS --max-time 5 --resolve "api.$domain:443:127.0.0.1" "https://api.$domain/health/live" >/dev/null &&
            curl -kfsS --max-time 5 --resolve "console.$domain:443:127.0.0.1" "https://console.$domain/api/health" >/dev/null; then
            return 0
        fi
        sleep 5
    done
    return 1
}

up() {
    docker compose up -d --remove-orphans --wait --wait-timeout 180 api worker scheduler platform admin web caddy docker-socket-proxy ||
        log "WARNING: compose reports a service not healthy yet — the health gate decides"
}

current="$(cat .release 2>/dev/null || true)"

if [ "${1:-}" = "--rollback" ]; then
    previous="$(cat .release.previous 2>/dev/null || true)"
    [ -n "$previous" ] || die "no previous release recorded"
    log "rolling back $current → $previous"
    set_tag "$previous"
    docker compose pull --quiet api platform admin web
    up
    health || die "rollback is unhealthy too — investigate (docker compose logs api)"
    echo "$previous" >.release
    echo "$current" >.release.previous
    log "rolled back to $previous"
    exit 0
fi

tag="${1:?usage: ./deploy.sh <tag> | --rollback}"
log "deploying $tag (current: ${current:-none})"
set_tag "$tag"
docker compose pull --quiet api platform admin web

# Database first, on the BYPASSRLS admin connection. The worker keeps running old code meanwhile —
# fine as long as migrations are additive.
log "running migrations"
if ! docker compose run --rm --no-deps -T api node ace migration:run --connection=postgres_admin --force; then
    [ -n "$current" ] && set_tag "$current"
    die "migrations failed — images not switched (still on ${current:-none})"
fi
log "seeding system reference data (idempotent)"
docker compose run --rm --no-deps -T api node ace db:seed:system || log "WARNING: db:seed:system failed or is unavailable in this release"

log "starting $tag"
up
if health; then
    [ -n "$current" ] && [ "$current" != "$tag" ] && echo "$current" >.release.previous
    echo "$tag" >.release
    log "deployed $tag"
    docker image prune -f >/dev/null
else
    log "health check failed for $tag"
    if [ -n "$current" ]; then
        log "rolling back to $current"
        set_tag "$current"
        up
        health && die "rolled back to $current — $tag is broken (docker compose logs api)"
    fi
    die "unhealthy and no healthy release to fall back to"
fi
