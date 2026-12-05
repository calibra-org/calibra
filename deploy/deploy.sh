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
# Log: every run is written to /var/log/raayti/deploy-<UTC>.log (+ deploy-latest.log), secrets masked;
# a failed run appends a diagnostics report (compose ps, failing services' logs, resources) to it.
# Migrations are forward-only: a rollback restarts the old images on the CURRENT schema, so every
# migration must stay backward compatible with the previous release (expand → migrate → contract).
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")"
[ -f .env ] || { echo "deploy: .env missing — copy .env.production.example and fill it (or run bootstrap.sh)" >&2; exit 1; }

# shellcheck source=lib/common.sh
. ./lib/common.sh
# shellcheck source=lib/probe.sh
. ./lib/probe.sh
# shellcheck source=lib/mail.sh
. ./lib/mail.sh
# shellcheck source=lib/diagnose.sh
. ./lib/diagnose.sh
ENV_FILE_FOR_REDACT="$PWD/.env"
log_open deploy tee

log() { printf '%s deploy: %s\n' "$(date -u +%FT%TZ)" "$*" | redact; }
die() {
    log "ERROR: $*"
    { printf '\n%s ==== diagnostics after failure ====\n' "$(ts)"; diag_report "$PWD"; } >>"$LOG_FILE" 2>&1 || true
    log "log with diagnostics: $LOG_FILE"
    log_seal
    exit 1
}
trap log_seal EXIT

# Keeps the file's owner and mode (the deploy user must still be able to read it).
set_tag() { env_set .env RAAYTI_TAG "$1"; }

# Liveness through the real edge (-k: this checks routing, not certificate trust — cert expiry is
# watched by Uptime Kuma) plus api readiness (DB + Redis) from inside the container, and the
# marketing landing on the apex.
health() {
    local domain port
    domain="$(env_get .env RAAYTI_DOMAIN)"
    port="$(env_get .env HTTPS_PORT)"
    port="${port:-443}"
    for _ in $(seq 1 30); do
        if docker compose exec -T api node -e "fetch('http://127.0.0.1:3333/health/ready').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" 2>/dev/null &&
            curl -kfsS --connect-timeout 5 --max-time 10 --resolve "api.$domain:$port:127.0.0.1" "https://api.$domain:$port/health/live" >/dev/null &&
            curl -kfsS --connect-timeout 5 --max-time 10 --resolve "console.$domain:$port:127.0.0.1" "https://console.$domain:$port/api/health" >/dev/null &&
            curl -kfsS --connect-timeout 5 --max-time 10 --resolve "$domain:$port:127.0.0.1" "https://$domain:$port/api/health" >/dev/null; then
            return 0
        fi
        sleep 5
    done
    return 1
}

# The send-only MTA (RUNBOOK.md §Email) is built here from ./mail (cached: seconds unless its
# Dockerfile changed) and started first, so its STARTTLS certificate exists before the api reads it.
# Mail is never fatal to a release: a failed build or start leaves a warning and the old container.
mail_up() {
    docker compose build --quiet mail || log "WARNING: building the mail image failed (MAIL_APK_MIRROR?) — keeping the existing one"
    docker compose up -d --wait --wait-timeout 90 mail || log "WARNING: the mail service is not healthy — docker compose logs mail"
}

up() {
    mail_up
    # Long-running services of the profiles switched on in .env (COMPOSE_PROFILES) come along.
    local extra
    extra="$(docker compose config --services 2>/dev/null | grep -xE 'minio|meilisearch' | tr '\n' ' ')" || true
    # shellcheck disable=SC2086 # one word per service
    docker compose up -d --remove-orphans --wait --wait-timeout 180 api worker recs-worker scheduler platform admin web marketing cache-redis caddy docker-socket-proxy $extra ||
        log "WARNING: compose reports a service not healthy yet — the health gate decides"
}

# The marketing image bakes its origin in at build time (apps/marketing/AGENTS.md "One image per
# origin"). A staging image on production would serve noindex, a disallow-all robots.txt and staging
# canonicals with every probe green, so production checks what the apex actually says. Staging
# (RAAYTI_ENV=staging) is noindex on purpose and is skipped.
marketing_origin() {
    local domain port body
    [ "$(env_get .env RAAYTI_ENV)" = staging ] && return 0
    domain="$(env_get .env RAAYTI_DOMAIN)"
    port="$(env_get .env HTTPS_PORT)"
    port="${port:-443}"
    body="$(curl -kfsS --connect-timeout 5 --max-time 10 --resolve "$domain:$port:127.0.0.1" "https://$domain:$port/robots.txt")" ||
        { log "marketing: /robots.txt did not answer"; return 1; }
    if grep -qx 'Disallow: /' <<<"${body//$'\r'/}"; then
        log "marketing: production /robots.txt disallows everything: the image was built for another origin (NEXT_PUBLIC_SITE_URL)"
        return 1
    fi
    body="$(curl -kfsS --connect-timeout 5 --max-time 10 --resolve "$domain:$port:127.0.0.1" "https://$domain:$port/")" ||
        { log "marketing: / did not answer"; return 1; }
    if ! grep -qE "<link rel=\"canonical\" href=\"https://$domain/?\"" <<<"$body"; then
        log "marketing: the home canonical is not https://$domain: the image was built for another origin (NEXT_PUBLIC_SITE_URL)"
        return 1
    fi
}

# Storefront page shells are keyed by the build, so a new web image starts with an empty page cache
# (the tag ledger and the api's own cache stay warm). Render every active shop's home and listing
# once from inside the web container, so the first shoppers get cached pages. Best effort: never
# fails the deploy.
warm() {
    local domain user db slugs
    domain="$(env_get .env RAAYTI_SHOP_DOMAIN)"
    domain="${domain:-$(env_get .env RAAYTI_DOMAIN)}"
    user="$(env_get .env POSTGRES_USER)"
    db="$(env_get .env POSTGRES_DB)"
    slugs="$(docker compose exec -T postgres psql -U "${user:-raayti}" -d "${db:-raayti}" -Atc "select slug from tenants where status = 'active'" 2>/dev/null || true)"
    [ -n "$slugs" ] || { log "warm-up skipped (no active shops listed)"; return 0; }
    # shellcheck disable=SC2086 # one argument per slug
    docker compose exec -T web node -e '
        const http = require("node:http");
        const [domain, ...slugs] = process.argv.slice(1);
        const get = (slug, path) => new Promise((done) => {
            const req = http.get({ host: "127.0.0.1", port: 3000, path, headers: { host: `${slug}.${domain}` }, timeout: 30000 }, (res) => { res.resume(); res.on("end", done); });
            req.on("timeout", () => req.destroy());
            req.on("error", done);
        });
        (async () => { for (const slug of slugs) for (const path of ["/", "/products", "/en"]) await get(slug, path); })();
    ' "$domain" $slugs >/dev/null 2>&1 || true
    log "warmed $(echo "$slugs" | wc -l) shop(s)"
}

current="$(cat .release 2>/dev/null || true)"

if [ "${1:-}" = "--rollback" ]; then
    previous="$(cat .release.previous 2>/dev/null || true)"
    [ -n "$previous" ] || die "no previous release recorded"
    log "rolling back $current → $previous"
    set_tag "$previous"
    docker compose pull --quiet api platform admin web marketing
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
docker compose pull --quiet api platform admin web marketing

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
if health && marketing_origin; then
    [ -n "$current" ] && [ "$current" != "$tag" ] && echo "$current" >.release.previous
    echo "$tag" >.release
    log "deployed $tag"
    warm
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
