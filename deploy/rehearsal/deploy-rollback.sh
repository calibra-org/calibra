#!/usr/bin/env bash
# deploy.sh's release and rollback logic, in seconds and without docker: the real deploy.sh, lib/ and
# compose.yaml run in a throwaway copy with stub `docker`, `curl` and `sleep` on PATH. The stubs keep
# a fake registry, the images on the box, what each service runs, and which images are broken.
#
#   deploy-rollback.sh          every scenario below; exits non-zero when one fails
#
# Above all it pins the landing's independence: a rollback to a tag from before the marketing service
# (no raayti-marketing:<tag>) must bring api, console and shops back while the apex keeps its landing,
# and a broken landing must never veto or revert the commerce release. The MCP server rides on
# RAAYTI_TAG the same way: a tag without a raayti-mcp image releases without it (its container is
# removed), and a broken MCP server only warns.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEPLOY="$(dirname "$HERE")"
WORK="$(mktemp -d "${TMPDIR:-/tmp}/raayti-deploy-rollback.XXXXXX")"
trap 'rm -rf "$WORK"' EXIT
pass=0 fail=0

# ------------------------------------------------------------------------------ stubs

mkdir -p "$WORK/bin"
cat >"$WORK/bin/docker" <<'STUB'
#!/usr/bin/env bash
# State in $FAKE: registry (images that can be pulled), local (images on the box), running
# (service=image), broken (images that answer unhealthy); a fail-migration file fails `compose run`.
# Images are "<repo>:<tag>".
set -u
F="$FAKE"
touch "$F/registry" "$F/local" "$F/running" "$F/broken"
has() { grep -qxF "$2" "$F/$1"; }
add() { has "$1" "$2" || echo "$2" >>"$F/$1"; }
envv() {
    awk -F= -v k="$1" '$1 == k { v = substr($0, length($1) + 2) } END { gsub(/^["'"'"']|["'"'"']$/, "", v); print v }' .env
}
image_of() {
    local reg tag
    reg="$(envv RAAYTI_REGISTRY)"
    tag="$(envv RAAYTI_TAG)"
    case "$1" in
        api | worker | recs-worker | scheduler) echo "$reg/raayti-api:$tag" ;;
        platform | admin | web) echo "$reg/raayti-$1:$tag" ;;
        marketing) t="$(envv RAAYTI_MARKETING_TAG)"; echo "$reg/raayti-marketing:${t:-$tag}" ;;
        mcp) echo "$reg/raayti-mcp:$tag" ;;
        gotenberg) echo "gotenberg:pinned" ;;
        *) echo "" ;;
    esac
}
run_svc() {
    local tmp
    tmp="$(mktemp)"
    grep -v "^$1=" "$F/running" >"$tmp" || true
    echo "$1=$2" >>"$tmp"
    mv "$tmp" "$F/running"
}
running_image() { awk -F= -v s="$1" '$1 == s { print $2 }' "$F/running"; }

if [ "${1:-}" = image ]; then
    case "${2:-}" in
        inspect) has local "$3" && exit 0; exit 1 ;;
        ls)
            for a in "$@"; do repo="$a"; done
            awk -v r="$repo:" 'index($0, r) == 1 { print substr($0, length(r) + 1) }' "$F/local"
            exit 0 ;;
        rm)
            # Like docker without -f: an image a container uses stays.
            grep -qF "=$3" <(sed 's/$/|/' "$F/running" | grep -F "=$3|") && exit 1
            tmp="$(mktemp)"
            grep -vxF "$3" "$F/local" >"$tmp" || true
            mv "$tmp" "$F/local"
            exit 0 ;;
        *) exit 0 ;;
    esac
fi
[ "${1:-}" = compose ] || exit 0
shift
cmd="${1:-}"
shift || true
args=()
for a in "$@"; do case "$a" in -*) ;; [0-9]*) ;; *) args+=("$a") ;; esac; done
case "$cmd" in
    pull)
        for s in "${args[@]}"; do
            img="$(image_of "$s")"
            [ -n "$img" ] || continue
            has registry "$img" || { echo "Error response from daemon: manifest unknown: $img" >&2; exit 1; }
        done
        for s in "${args[@]}"; do img="$(image_of "$s")"; [ -n "$img" ] && add local "$img"; done
        exit 0 ;;
    up)
        # Like compose: a missing image is pulled first, and a failed pull stops before anything
        # is recreated.
        for s in "${args[@]}"; do
            img="$(image_of "$s")"
            [ -n "$img" ] || continue
            has local "$img" && continue
            has registry "$img" || { echo "Error response from daemon: manifest unknown: $img" >&2; exit 1; }
            add local "$img"
        done
        for s in "${args[@]}"; do img="$(image_of "$s")"; [ -n "$img" ] && run_svc "$s" "$img"; done
        exit 0 ;;
    run) [ -f "$F/fail-migration" ] && exit 1; exit 0 ;;
    rm)
        for s in "${args[@]}"; do
            tmp="$(mktemp)"
            grep -v "^$s=" "$F/running" >"$tmp" || true
            mv "$tmp" "$F/running"
        done
        exit 0 ;;
    exec)
        case "${args[0]:-}" in
            api) img="$(running_image api)"; [ -n "$img" ] && ! has broken "$img" && exit 0; exit 1 ;;
            *) exit 0 ;;
        esac ;;
    config) printf '%s\n' api worker recs-worker scheduler platform admin web marketing mcp cache-redis caddy mail ;;
    *) exit 0 ;;
esac
STUB

cat >"$WORK/bin/curl" <<'STUB'
#!/usr/bin/env bash
# Answers for the host in --resolve from what the docker stub says that service runs.
set -u
F="$FAKE"
host="" url=""
while [ $# -gt 0 ]; do
    case "$1" in
        --resolve) host="${2%%:*}"; shift ;;
        --connect-timeout | --max-time) shift ;;
        -*) ;;
        *) url="$1" ;;
    esac
    shift
done
svc_image() { awk -F= -v s="$1" '$1 == s { print $2 }' "$F/running"; }
healthy() { local img; img="$(svc_image "$1")"; [ -n "$img" ] && ! grep -qxF "$img" "$F/broken"; }
case "$host" in
    api.* | console.*) healthy api || exit 22 ;;
    mcp.*) healthy mcp || exit 22; echo '{"resource":"https://mcp.raayti.test/mcp"}' ;;
    *)
        healthy marketing || exit 22
        case "$url" in
            */robots.txt) printf 'User-agent: *\nAllow: /\n' ;;
            */api/health) echo ok ;;
            *) printf '<link rel="canonical" href="https://%s/"/>' "$host" ;;
        esac ;;
esac
STUB
printf '#!/bin/sh\nexit 0\n' >"$WORK/bin/sleep"
printf '#!/bin/sh\nexit 0\n' >"$WORK/bin/systemctl"
chmod +x "$WORK/bin/"*

# ------------------------------------------------------------------------------ harness

REG=reg.test/raayti

# box <scenario>: a fresh copy of deploy/ with an empty fake state.
box() {
    BOX="$WORK/$1"
    mkdir -p "$BOX/deploy" "$BOX/state" "$BOX/logs"
    cp "$DEPLOY/deploy.sh" "$DEPLOY/compose.yaml" "$BOX/deploy/"
    cp -r "$DEPLOY/lib" "$BOX/deploy/"
    printf 'RAAYTI_ENV=production\nRAAYTI_DOMAIN=raayti.test\nRAAYTI_REGISTRY=%s\nRAAYTI_TAG=\n' "$REG" >"$BOX/deploy/.env"
}
# publish <tag> [--no-marketing] [--no-mcp]: CI pushed <tag>'s images.
publish() {
    local tag="$1" name
    shift
    for name in api platform admin web; do echo "$REG/raayti-$name:$tag" >>"$BOX/state/registry"; done
    [[ " $* " == *" --no-marketing "* ]] || echo "$REG/raayti-marketing:$tag" >>"$BOX/state/registry"
    [[ " $* " == *" --no-mcp "* ]] || echo "$REG/raayti-mcp:$tag" >>"$BOX/state/registry"
}
break_image() { echo "$REG/raayti-$1:$2" >>"$BOX/state/broken"; }
# deploy [args…]: runs deploy.sh; its exit code lands in $RC, its output in $OUT.
deploy() {
    RC=0
    OUT="$(cd "$BOX/deploy" && PATH="$WORK/bin:$PATH" FAKE="$BOX/state" RAAYTI_LOG_DIR="$BOX/logs" \
        RAAYTI_STATE_DIR="$BOX/state" ./deploy.sh "$@" 2>&1)" || RC=$?
}
runs() { awk -F= -v s="$1" '$1 == s { print $2 }' "$BOX/state/running"; }
envv() { awk -F= -v k="$1" '$1 == k { v = substr($0, length($1) + 2) } END { print v }' "$BOX/deploy/.env"; }

check() {
    local label="$1" cond="$2"
    if eval "$cond"; then
        pass=$((pass + 1))
        printf '  \033[32m✓\033[0m %s\n' "$label"
    else
        fail=$((fail + 1))
        printf '  \033[31m✗\033[0m %s\n    (%s)\n' "$label" "$cond"
        printf '%s\n' "$OUT" | tail -n 8 | sed 's/^/    | /'
    fi
}
say() { printf '\n\033[1;34m== %s\033[0m\n' "$*"; }

# ------------------------------------------------------------------------------ scenarios

say "a pre-landing release, then the first release with a landing"
box first
publish old --no-marketing
deploy old
check "a release without a marketing image still deploys api, panels and shops" '[ "$(runs api)" = "$REG/raayti-api:old" ] && [ "$(runs web)" = "$REG/raayti-web:old" ]'
check "…but fails loudly, the apex having no landing" '[ "$RC" != 0 ] && grep -q "no landing image" <<<"$OUT"'
publish new
deploy new
check "the first landing release succeeds" '[ "$RC" = 0 ]'
check "everything runs the new tag" '[ "$(runs api)" = "$REG/raayti-api:new" ] && [ "$(runs marketing)" = "$REG/raayti-marketing:new" ]'
check ".release records it, .release.previous the old one" '[ "$(cat "$BOX/deploy/.release")" = new ] && [ "$(cat "$BOX/deploy/.release.previous")" = old ]'

say "--rollback to a tag without a marketing image"
deploy --rollback
check "the rollback exits 0" '[ "$RC" = 0 ]'
check "api, panels and shops are back on the old tag" '[ "$(runs api)" = "$REG/raayti-api:old" ] && [ "$(runs admin)" = "$REG/raayti-admin:old" ] && [ "$(runs web)" = "$REG/raayti-web:old" ]'
check "the apex keeps the new landing" '[ "$(runs marketing)" = "$REG/raayti-marketing:new" ]'
check ".env names what actually runs" '[ "$(envv RAAYTI_TAG)" = old ] && [ "$(envv RAAYTI_MARKETING_TAG)" = new ]'
check "the release files swap" '[ "$(cat "$BOX/deploy/.release")" = old ] && [ "$(cat "$BOX/deploy/.release.previous")" = new ]'

say "the first landing release is broken in the api: the automatic rollback"
box autoroll
publish old --no-marketing
deploy old
publish new
break_image api new
deploy new
check "the deploy fails" '[ "$RC" != 0 ] && grep -q "rolled back to old" <<<"$OUT"'
check "api, panels and shops are back on the old tag" '[ "$(runs api)" = "$REG/raayti-api:old" ] && [ "$(runs platform)" = "$REG/raayti-platform:old" ]'
check "the landing keeps the only image it has" '[ "$(runs marketing)" = "$REG/raayti-marketing:new" ] && [ "$(envv RAAYTI_MARKETING_TAG)" = new ]'
check ".release still names the old tag" '[ "$(cat "$BOX/deploy/.release")" = old ]'

say "a broken landing does not take the commerce release down"
box landing
publish v1
deploy v1
publish v2
break_image marketing v2
deploy v2
check "the deploy fails loudly" '[ "$RC" != 0 ] && grep -q "the apex is back on raayti-marketing:v1" <<<"$OUT"'
check "api, panels and shops stay on the new tag" '[ "$(runs api)" = "$REG/raayti-api:v2" ] && [ "$(runs web)" = "$REG/raayti-web:v2" ] && [ "$(cat "$BOX/deploy/.release")" = v2 ]'
check "the landing alone goes back" '[ "$(runs marketing)" = "$REG/raayti-marketing:v1" ] && [ "$(envv RAAYTI_MARKETING_TAG)" = v1 ]'

say "a release whose marketing image is missing from the registry"
box missing
publish v1
deploy v1
publish v2 --no-marketing
deploy v2
check "api, panels and shops roll to the new tag" '[ "$(runs api)" = "$REG/raayti-api:v2" ] && [ "$(cat "$BOX/deploy/.release")" = v2 ]'
check "the apex keeps its landing" '[ "$(runs marketing)" = "$REG/raayti-marketing:v1" ] && [ "$(envv RAAYTI_MARKETING_TAG)" = v1 ]'
check "the run fails, naming the missing image" '[ "$RC" != 0 ] && grep -q "without its landing" <<<"$OUT"'

say "the MCP server follows the release, and a tag without it releases without it"
box mcp
publish v1
deploy v1
check "the MCP server runs the release's tag" '[ "$RC" = 0 ] && [ "$(runs mcp)" = "$REG/raayti-mcp:v1" ]'
publish v2 --no-mcp
deploy v2
check "a release without a raayti-mcp image still succeeds" '[ "$RC" = 0 ] && [ "$(runs api)" = "$REG/raayti-api:v2" ] && [ "$(cat "$BOX/deploy/.release")" = v2 ]'
check "…and removes the old MCP server instead of keeping it" '[ -z "$(runs mcp)" ] && grep -q "the MCP server is not running" <<<"$OUT"'
deploy --rollback
check "a rollback to a tag with the image brings the MCP server back" '[ "$RC" = 0 ] && [ "$(runs mcp)" = "$REG/raayti-mcp:v1" ]'
publish v3
break_image mcp v3
deploy v3
check "a broken MCP server only warns: the release stands" '[ "$RC" = 0 ] && [ "$(runs api)" = "$REG/raayti-api:v3" ] && grep -q "oauth-protected-resource/mcp did not answer" <<<"$OUT"'

say "the PDF service starts after the release and never decides it"
box pdf
publish v1
deploy v1
check "an image that cannot be pulled only warns: the release stands" '[ "$RC" = 0 ] && [ "$(cat "$BOX/deploy/.release")" = v1 ] && grep -q "the PDF service is not running" <<<"$OUT"'
echo "gotenberg:pinned" >>"$BOX/state/registry"
publish v2
deploy v2
check "the next release starts it" '[ "$RC" = 0 ] && [ "$(runs gotenberg)" = "gotenberg:pinned" ] && ! grep -q "the PDF service is not running" <<<"$OUT"'
box pdf-off
publish v1
echo "GOTENBERG_URL=" >>"$BOX/deploy/.env"
deploy v1
check "GOTENBERG_URL= in .env leaves it out" '[ "$RC" = 0 ] && [ -z "$(runs gotenberg)" ] && ! grep -q "the PDF service is not running" <<<"$OUT"'

say "old release images leave the disk, and nothing a release can need does"
box images
on_box() { grep -qxF "$REG/raayti-$1:$2" "$BOX/state/local"; }
for t in v1 v2 v3; do publish "$t"; done
deploy v1
echo "$REG/raayti-caddy:v0" >>"$BOX/state/local"
echo "postgres:17-alpine" >>"$BOX/state/local"
deploy v2
check "the second release keeps the first for a rollback" 'on_box api v1 && on_box web v1 && on_box api v2'
deploy v3
check "the third drops the first's six images" '[ "$RC" = 0 ] && ! grep -qE "raayti-(api|platform|admin|web|marketing|mcp):v1$" "$BOX/state/local" && grep -q "removed 6 old release image" <<<"$OUT"'
check "…and keeps the running and the previous release" 'on_box api v2 && on_box mcp v2 && on_box marketing v2 && on_box api v3 && on_box marketing v3'
check "…and never touches another image" 'on_box caddy v0 && grep -qx "postgres:17-alpine" "$BOX/state/local"'
deploy --rollback
check "the rollback still works" '[ "$RC" = 0 ] && [ "$(runs api)" = "$REG/raayti-api:v2" ]'
publish bad
break_image api bad
deploy bad
publish v4
deploy v4
check "a failed release's images go with the next deploy" '[ "$RC" = 0 ] && ! on_box api bad && on_box api v2 && on_box api v4'
for t in v5 v6 v7; do
    publish "$t"
    break_image marketing "$t"
    deploy "$t"
done
check "a landing left on an older tag keeps its image" '[ "$(runs marketing)" = "$REG/raayti-marketing:v4" ] && on_box marketing v4 && ! on_box api v4'

say "a failed migration switches nothing"
box migrate
publish v1
deploy v1
publish v2
touch "$BOX/state/fail-migration"
deploy v2
check "the deploy fails" '[ "$RC" != 0 ] && grep -q "migrations failed" <<<"$OUT"'
check "both tags go back" '[ "$(envv RAAYTI_TAG)" = v1 ] && [ "$(envv RAAYTI_MARKETING_TAG)" = v1 ]'
check "nothing was restarted" '[ "$(runs api)" = "$REG/raayti-api:v1" ] && [ "$(runs marketing)" = "$REG/raayti-marketing:v1" ]'

printf '\ndeploy-rollback: %s passed, %s failed\n' "$pass" "$fail"
[ "$fail" = 0 ]
