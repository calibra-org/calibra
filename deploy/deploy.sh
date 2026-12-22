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

# The landing (raayti.com) has its own tag, RAAYTI_MARKETING_TAG (compose: empty = RAAYTI_TAG), so
# it can stay on or go back to an image of its own: tags from before the marketing service have no
# raayti-marketing image, and a broken landing must not take the commerce release down with it.
# Every run leaves the variable pinned to the landing image it means.
set_marketing_tag() { env_set .env RAAYTI_MARKETING_TAG "$1"; }
marketing_tag() {
    local t
    t="$(env_get .env RAAYTI_MARKETING_TAG)"
    printf '%s\n' "${t:-$(env_get .env RAAYTI_TAG)}"
}
marketing_image() { printf '%s/raayti-marketing:%s\n' "$(env_get .env RAAYTI_REGISTRY)" "$1"; }
# marketing_present [tag]: whether the landing image for <tag> (default: the current one) is on the box.
marketing_present() { docker image inspect "$(marketing_image "${1:-$(marketing_tag)}")" >/dev/null 2>&1; }

# pull_marketing <tag> <keep>: points the landing at <tag> when its image pulls. A missing image (a
# tag from before the marketing service) leaves it on <keep>, the landing from before this run (read
# before RAAYTI_TAG moved: an unpinned landing follows RAAYTI_TAG), and returns 1. It never aborts
# the run, so api, panels and shops still roll.
pull_marketing() {
    local want="$1" keep="$2"
    set_marketing_tag "$want"
    docker compose pull --quiet marketing && return 0
    set_marketing_tag "$keep"
    log "WARNING: no $(marketing_image "$want") in the registry: the apex stays on raayti-marketing:$keep"
    return 1
}

# restore_marketing <tag>: back to the landing that ran before this run, when its image is on the
# box. Without one (the first release with a landing) the landing keeps the image it has now.
restore_marketing() {
    if [ -n "$1" ] && marketing_present "$1"; then
        set_marketing_tag "$1"
    else
        log "no earlier landing image on the box: the apex keeps raayti-marketing:$(marketing_tag)"
    fi
}

# The MCP server (apps/mcp) follows RAAYTI_TAG, but a tag from before it has no raayti-mcp image.
# Its pull never aborts a run, and `up` starts it only with its image on the box; without one its
# container is removed (an old MCP server must not keep calling an api it was not built for), so
# mcp.<d> answers 502 until a release that has one.
mcp_image() { printf '%s/raayti-mcp:%s\n' "$(env_get .env RAAYTI_REGISTRY)" "$(env_get .env RAAYTI_TAG)"; }
mcp_present() { docker image inspect "$(mcp_image)" >/dev/null 2>&1; }
pull_mcp() {
    docker compose pull --quiet mcp && return 0
    log "WARNING: no $(mcp_image) in the registry: the MCP server is not started for this release"
    return 1
}

# The MCP server's own check, after the commerce release is recorded and never fatal: its protected
# resource metadata through the edge (apps/mcp answers it, so a storefront soft 404 cannot pass).
mcp_check() {
    local domain port
    mcp_present || return 0
    domain="$(env_get .env RAAYTI_DOMAIN)"
    port="$(env_get .env HTTPS_PORT)"
    port="${port:-443}"
    for _ in $(seq 1 12); do
        curl -kfsS --connect-timeout 5 --max-time 10 --resolve "mcp.$domain:$port:127.0.0.1" \
            "https://mcp.$domain:$port/.well-known/oauth-protected-resource/mcp" >/dev/null && return 0
        sleep 5
    done
    log "WARNING: https://mcp.$domain/.well-known/oauth-protected-resource/mcp did not answer — docker compose logs mcp"
}

# Liveness through the real edge (-k: this checks routing, not certificate trust — cert expiry is
# watched by Uptime Kuma) plus api readiness (DB + Redis) from inside the container. The commerce
# release only: the landing is gated on its own (marketing_check).
health() {
    local domain port
    domain="$(env_get .env RAAYTI_DOMAIN)"
    port="$(env_get .env HTTPS_PORT)"
    port="${port:-443}"
    for _ in $(seq 1 30); do
        if docker compose exec -T api node -e "fetch('http://127.0.0.1:3333/health/ready').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" 2>/dev/null &&
            curl -kfsS --connect-timeout 5 --max-time 10 --resolve "api.$domain:$port:127.0.0.1" "https://api.$domain:$port/health/live" >/dev/null &&
            curl -kfsS --connect-timeout 5 --max-time 10 --resolve "console.$domain:$port:127.0.0.1" "https://console.$domain:$port/api/health" >/dev/null; then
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

# The PDF service (RUNBOOK.md §PDF service) prints invoices and nothing else, and its image is large, so
# it starts once the release is live and recorded: a slow or failed pull only leaves a warning. Skipped
# when .env points GOTENBERG_URL elsewhere (or sets it empty: PDFs off).
pdf_up() {
    grep -q '^GOTENBERG_URL=' .env && return 0
    timeout "${PDF_PULL_TIMEOUT:-600}" docker compose up -d --no-deps --wait --wait-timeout 60 gotenberg ||
        log "WARNING: the PDF service is not running: invoices answer without a PDF (RUNBOOK.md §PDF service)"
}

# The web-facing services, in rolling order: api first (the others call it), then the panels and
# shops. Each is stateless behind Caddy's `app-upstream` (dynamic per-container DNS + retries).
ROLLING_SERVICES="api mcp admin platform web marketing"
# Set by `up` when a new replica never became healthy: the old one kept serving, so the health gate
# would pass on old code. The main flow treats it as a failed release and rolls back.
ROLL_FAILED=0

compose_hash() { docker compose config --hash "$1" 2>/dev/null | awk '{print $2}'; }
container_hash() { docker inspect -f '{{index .Config.Labels "com.docker.compose.config-hash"}}' "$1" 2>/dev/null; }

# wait_healthy <seconds> <container…>: 0 once every container reports healthy (or running, for an
# image without a health check); 1 on unhealthy, exited or timeout.
wait_healthy() {
    local deadline=$((SECONDS + $1)) id st ready
    shift
    while :; do
        ready=1
        for id in "$@"; do
            st="$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$id" 2>/dev/null || echo gone)"
            case "$st" in
                healthy | running) ;;
                unhealthy | exited | dead | gone) return 1 ;;
                *) ready=0 ;;
            esac
        done
        [ "$ready" = 1 ] && return 0
        [ "$SECONDS" -ge "$deadline" ] && return 1
        sleep 2
    done
}

# rolling_replace <service>: swap a stateless service's containers for the current config without a
# gap. Starts one new replica per stale one beside them (compose --scale + --no-recreate), waits for
# their health checks, lets Caddy's 1s DNS refresh take them into the pool, then stops the stale ones
# gracefully (SIGTERM, 30s). A replica that never gets healthy is removed and the old ones keep
# serving; the run then counts as failed (ROLL_FAILED). A service with no container yet just starts.
rolling_replace() {
    local svc="$1" want old stale="" id n new
    want="$(compose_hash "$svc")"
    old="$(docker compose ps -q "$svc" 2>/dev/null | sort)"
    if [ -z "$old" ]; then
        log "$svc: starting"
        docker compose up -d --wait --wait-timeout 180 "$svc" || log "WARNING: $svc is not healthy yet — the health gate decides"
        return 0
    fi
    for id in $old; do
        [ "$(container_hash "$id")" = "$want" ] || stale="$stale $id"
    done
    if [ -z "$stale" ]; then
        log "$svc: already current"
        return 0
    fi
    n="$(wc -l <<<"$old")"
    log "$svc: rolling $(wc -w <<<"$stale") container(s)"
    # shellcheck disable=SC2086 # one word per container id
    docker compose up -d --no-deps --no-recreate --scale "$svc=$((n + $(wc -w <<<"$stale")))" "$svc" >/dev/null ||
        { log "WARNING: could not start a new $svc beside the old one"; ROLL_FAILED=1; return 1; }
    new="$(comm -13 <(printf '%s\n' $old) <(docker compose ps -q "$svc" | sort))"
    # shellcheck disable=SC2086 # one word per container id
    if [ -z "$new" ] || ! wait_healthy 240 $new; then
        log "WARNING: the new $svc never became healthy — removed it; the old container keeps serving"
        # shellcheck disable=SC2086
        [ -n "$new" ] && { docker logs --tail 40 $new 2>&1 | redact | sed 's/^/    /' || true; docker rm -f $new >/dev/null 2>&1 || true; }
        ROLL_FAILED=1
        return 1
    fi
    sleep 3
    # shellcheck disable=SC2086 # one word per container id
    docker stop -t 30 $stale >/dev/null && docker rm $stale >/dev/null
    docker compose up -d --no-deps --no-recreate --scale "$svc=$n" "$svc" >/dev/null 2>&1 || true
    log "$svc: rolled"
}

# The edge holds the ports, so recreating it is a real (if short) outage. Its Caddyfile is
# bind-mounted, so a config change only needs a graceful `caddy reload`. A new tag usually carries
# the very same binary (xcaddy builds the same module set), so it is recreated only when the binary
# or the rest of its compose config actually changed.
caddy_up() {
    local id ref same_cfg
    id="$(docker compose ps -q caddy 2>/dev/null)"
    if [ -z "$id" ]; then
        docker compose up -d --no-deps --wait --wait-timeout 120 caddy || log "WARNING: caddy is not healthy yet — the health gate decides"
        return 0
    fi
    if [ "$(container_hash "$id")" != "$(compose_hash caddy)" ]; then
        ref="$(docker inspect -f '{{.Config.Image}}' "$id")"
        same_cfg="$(CADDY_IMAGE="$ref" docker compose config --hash caddy 2>/dev/null | awk '{print $2}')"
        if [ "$same_cfg" != "$(container_hash "$id")" ] || [ "$(caddy_binary_sum "$id")" != "$(caddy_binary_sum)" ]; then
            log "caddy: binary or config changed — recreating the edge (a few seconds without it)"
            docker compose up -d --no-deps --wait --wait-timeout 120 caddy || log "WARNING: caddy is not healthy yet — the health gate decides"
            return 0
        fi
        log "caddy: same binary under the new tag — keeping the running edge"
    fi
    # A single-file bind mount pins the inode it was started with, and a sync that replaces the file
    # (remote.sh, an editor's rename) leaves the container reading the old one, so `caddy reload`
    # would silently reload the old config. Recreate when the edge sees a different Caddyfile.
    if [ "$(docker exec "$id" sha256sum /etc/caddy/Caddyfile 2>/dev/null | awk '{print $1}')" != "$(sha256sum caddy/Caddyfile | awk '{print $1}')" ]; then
        log "caddy: the edge holds a stale Caddyfile — recreating it (a few seconds without it)"
        docker compose up -d --no-deps --force-recreate --wait --wait-timeout 120 caddy || log "WARNING: caddy is not healthy yet — the health gate decides"
        return 0
    fi
    docker compose exec -T caddy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1 &&
        log "caddy: config reloaded" || log "WARNING: caddy reload failed — the edge keeps its previous config (docker compose logs caddy)"
}

# caddy_binary_sum [container]: sha256 of /usr/bin/caddy in the running edge, or in the image the
# compose file now names.
caddy_binary_sum() {
    if [ -n "${1:-}" ]; then
        docker exec "$1" sha256sum /usr/bin/caddy 2>/dev/null | awk '{print $1}'
    else
        docker run --rm --entrypoint sha256sum "$(env_get .env CADDY_IMAGE || true)" /usr/bin/caddy 2>/dev/null | awk '{print $1}'
    fi
}

up() {
    local svc infra
    ROLL_FAILED=0
    mail_up
    # Datastores and helpers: recreated only when their config changed, as before.
    infra="$(docker compose config --services 2>/dev/null | grep -xE 'minio|meilisearch' | tr '\n' ' ')" || true
    # shellcheck disable=SC2086 # one word per service
    docker compose up -d --no-deps --wait --wait-timeout 120 cache-redis docker-socket-proxy $infra ||
        log "WARNING: a datastore helper is not healthy yet — the health gate decides"
    for svc in $ROLLING_SERVICES; do
        case "$svc" in
            marketing)
                # The landing only with its image on the box: compose would otherwise try to pull a
                # missing one.
                marketing_present || { log "WARNING: no $(marketing_image "$(marketing_tag)") on the box: the landing is left as it is (the apex answers 502 without a container)"; continue; } ;;
            mcp)
                mcp_present || { docker compose rm -sf mcp >/dev/null 2>&1 || true; log "WARNING: no $(mcp_image) on the box: the MCP server is not running (mcp.<domain> answers 502)"; continue; } ;;
        esac
        rolling_replace "$svc" || true
        # api is what everything else calls: a failed api roll stops here, so nothing new talks to old.
        [ "$svc" = api ] && [ "$ROLL_FAILED" = 1 ] && return 0
    done
    # Background services carry no user traffic: recreate them (the workers drain their jobs on SIGTERM).
    docker compose up -d --no-deps --wait --wait-timeout 180 worker recs-worker scheduler ||
        log "WARNING: a background service is not healthy yet — the health gate decides"
    caddy_up
    # Leftovers from services removed from compose.yaml.
    docker compose up -d --no-recreate --remove-orphans --no-deps cache-redis >/dev/null 2>&1 || true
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

# The landing's own gate: the apex health route through the edge, then (production) its origin.
# 0 healthy, 1 broken, 2 no landing image on the box (nothing to check: the apex is down).
marketing_check() {
    local domain port ok=1
    marketing_present || { log "marketing: no landing image on the box: the apex is not served"; return 2; }
    domain="$(env_get .env RAAYTI_DOMAIN)"
    port="$(env_get .env HTTPS_PORT)"
    port="${port:-443}"
    for _ in $(seq 1 18); do
        if curl -kfsS --connect-timeout 5 --max-time 10 --resolve "$domain:$port:127.0.0.1" "https://$domain:$port/api/health" >/dev/null; then
            ok=0
            break
        fi
        sleep 5
    done
    [ "$ok" = 0 ] || { log "marketing: the apex /api/health did not answer"; return 1; }
    marketing_origin
}

# landing_gate <landing before this run> <what api, panels and shops now run>: the commerce release
# is already recorded. A healthy landing returns; a broken one goes back to the earlier landing on
# its own and the run fails loudly, with api, panels and shops left where they are.
landing_gate() {
    local before="$1" release="$2" now rc=0
    marketing_check || rc=$?
    [ "$rc" = 0 ] && return 0
    now="$(marketing_tag)"
    [ "$rc" = 2 ] && die "the apex has no landing image (raayti-marketing:$now) — api, panels and shops run $release; deploy a tag with a marketing image"
    if [ -z "$before" ] || [ "$before" = "$now" ] || ! marketing_present "$before"; then
        die "the landing raayti-marketing:$now is unhealthy and there is no earlier landing to go back to — api, panels and shops run $release (docker compose logs marketing)"
    fi
    log "rolling the landing back: raayti-marketing:$now → raayti-marketing:$before (api, panels and shops stay on $release)"
    set_marketing_tag "$before"
    rolling_replace marketing || true
    rc=0
    marketing_check || rc=$?
    [ "$rc" = 0 ] && die "the landing raayti-marketing:$now is broken; the apex is back on raayti-marketing:$before — api, panels and shops run $release (docker compose logs marketing)"
    die "the landing is unhealthy on raayti-marketing:$now and on raayti-marketing:$before too — api, panels and shops run $release (docker compose logs marketing)"
}

# Every release leaves about 2.5 GB of images behind, and /health/ready fails on a disk over 80% full,
# so a forgotten pile of them blocks the next release. drop_old_images removes the release images no
# release can need: it keeps the running release, the one --rollback returns to, the landing's own tag
# and the tag being deployed. Only the six images a release is made of are ever looked at (never
# caddy, postgres, volumes or data), docker itself refuses to remove one a container still uses
# (no -f), and every removed image can be pulled from the registry again. Never fatal.
RELEASE_IMAGES="api platform admin web marketing mcp"
drop_old_images() {
    local registry keep name tag removed=0
    registry="$(env_get .env RAAYTI_REGISTRY)"
    # Without a recorded release there is no telling what is in use: leave everything.
    [ -n "$registry" ] && [ -s .release ] || return 0
    keep="$(printf '%s\n' "$(cat .release)" "$(cat .release.previous 2>/dev/null || true)" \
        "$(env_get .env RAAYTI_TAG)" "$@")"
    for name in $RELEASE_IMAGES; do
        while IFS= read -r tag; do
            [ -n "$tag" ] && [ "$tag" != "<none>" ] || continue
            grep -qxF -- "$tag" <<<"$keep" && continue
            [ "$name" = marketing ] && [ "$tag" = "$(marketing_tag)" ] && continue
            if docker image rm "$registry/raayti-$name:$tag" >/dev/null 2>&1; then removed=$((removed + 1)); fi
        done < <(docker image ls --format '{{.Tag}}' "$registry/raayti-$name" 2>/dev/null || true)
    done
    [ "$removed" = 0 ] || log "removed $removed old release image(s)"
    docker image prune -f >/dev/null 2>&1 || true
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
        (async () => { for (const slug of slugs) for (const path of ["/", "/products"]) await get(slug, path); })();
    ' "$domain" $slugs >/dev/null 2>&1 || true
    log "warmed $(echo "$slugs" | wc -l) shop(s)"
}

current="$(cat .release 2>/dev/null || true)"
landing_before="$(marketing_tag)"

if [ "${1:-}" = "--rollback" ]; then
    previous="$(cat .release.previous 2>/dev/null || true)"
    [ -n "$previous" ] || die "no previous release recorded"
    log "rolling back $current → $previous"
    set_tag "$previous"
    docker compose pull --quiet api platform admin web
    pull_marketing "$previous" "$landing_before" || true
    pull_mcp || true
    up
    health || die "rollback is unhealthy too — investigate (docker compose logs api)"
    echo "$previous" >.release
    echo "$current" >.release.previous
    log "rolled back to $previous (landing: raayti-marketing:$(marketing_tag))"
    mcp_check
    pdf_up
    landing_gate "$landing_before" "$previous"
    exit 0
fi

tag="${1:?usage: ./deploy.sh <tag> | --rollback}"
log "deploying $tag (current: ${current:-none})"
# Before the pull, so what earlier or failed releases left behind cannot fill the disk under this one.
drop_old_images "$tag"
set_tag "$tag"
docker compose pull --quiet api platform admin web
landing_missing=0
pull_marketing "$tag" "$landing_before" || landing_missing=1
pull_mcp || true

# Database first, on the BYPASSRLS admin connection. The worker keeps running old code meanwhile —
# fine as long as migrations are additive.
log "running migrations"
if ! docker compose run --rm --no-deps -T api node ace migration:run --connection=postgres_admin --force; then
    [ -n "$current" ] && set_tag "$current"
    set_marketing_tag "$landing_before"
    die "migrations failed — images not switched (still on ${current:-none})"
fi
log "seeding system reference data (idempotent)"
docker compose run --rm --no-deps -T api node ace db:seed:system || log "WARNING: db:seed:system failed or is unavailable in this release"

log "starting $tag"
up
if [ "$ROLL_FAILED" = 0 ] && health; then
    [ -n "$current" ] && [ "$current" != "$tag" ] && echo "$current" >.release.previous
    echo "$tag" >.release
    log "deployed $tag"
    warm
    mcp_check
    pdf_up
    landing_gate "$landing_before" "$tag"
    [ "$landing_missing" = 0 ] || die "deployed $tag without its landing: the registry has no $(marketing_image "$tag"), so the apex stays on raayti-marketing:$(marketing_tag)"
    drop_old_images
else
    [ "$ROLL_FAILED" = 1 ] && log "a new container of $tag never became healthy" || log "health check failed for $tag"
    if [ -n "$current" ]; then
        log "rolling back to $current"
        set_tag "$current"
        restore_marketing "$landing_before"
        up
        if [ "$ROLL_FAILED" = 0 ] && health; then
            marketing_check || log "WARNING: the landing (raayti-marketing:$(marketing_tag)) is not healthy either — docker compose logs marketing"
            die "rolled back to $current — $tag is broken (docker compose logs api)"
        fi
    fi
    die "unhealthy and no healthy release to fall back to"
fi
