#!/usr/bin/env bash
# Host routing of the production Caddyfile, in both domain layouts, in seconds: the real
# deploy/caddy/Caddyfile in front of four stub upstreams (api, platform, admin, web) that answer with
# their own name, on a throwaway docker network. Each request is sent with --resolve, so no DNS is
# needed; TLS is Caddy's internal CA (curl -k: this checks routing, not trust).
#
#   edge-layouts.sh            single domain (raayti.test for everything) + two domains
#                              (raayti.test platform, raayti-shops.test shops)
#   edge-layouts.sh single|split
#
# Exits non-zero when any host lands on the wrong app. Only resources named raayti-edge-* are touched.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CADDYFILE="$(dirname "$HERE")/caddy/Caddyfile"
IMAGE="${EDGE_CADDY_IMAGE:-caddy:2.11.9-alpine}"
NET=raayti-edge-net
PORT="${EDGE_PORT:-14943}"
pass=0 fail=0

cleanup() {
    docker rm -f raayti-edge-caddy raayti-edge-api raayti-edge-platform raayti-edge-admin raayti-edge-web >/dev/null 2>&1 || true
    docker network rm "$NET" >/dev/null 2>&1 || true
}
trap cleanup EXIT

stubs() {
    docker network create "$NET" >/dev/null
    local name port
    for pair in api:3333 platform:3002 admin:3001 web:3000; do
        name="${pair%%:*}" port="${pair##*:}"
        docker run -d --name "raayti-edge-$name" --network "$NET" --network-alias "$name" "$IMAGE" \
            caddy respond --listen ":$port" --body "app=$name" >/dev/null
    done
}

edge() {
    local domain="$1" shop="$2"
    docker rm -f raayti-edge-caddy >/dev/null 2>&1 || true
    docker run -d --name raayti-edge-caddy --network "$NET" -p "127.0.0.1:$PORT:443" \
        -e RAAYTI_DOMAIN="$domain" -e RAAYTI_SHOP_DOMAIN="$shop" -e ACME_EMAIL=ops@example.test \
        -e CADDY_TLS_MODE=internal -e RAAYTI_ENV=staging \
        -v "$CADDYFILE:/etc/caddy/Caddyfile:ro" "$IMAGE" >/dev/null
    for _ in $(seq 1 30); do
        curl -ksS -o /dev/null --resolve "api.$domain:$PORT:127.0.0.1" "https://api.$domain:$PORT/" 2>/dev/null && return 0
        sleep 1
    done
    docker logs raayti-edge-caddy 2>&1 | tail -20
    echo "edge-layouts: Caddy did not come up for $domain / $shop" >&2
    exit 1
}

# expect <host> <want>: want is app=<name>, 404, or redirect:<location prefix>.
expect() {
    local host="$1" want="$2" out code body location
    out="$(curl -ksS -D - -o - --max-time 10 --resolve "$host:$PORT:127.0.0.1" "https://$host:$PORT/probe" 2>/dev/null || true)"
    code="$(printf '%s\n' "$out" | awk 'NR == 1 {print $2}')"
    body="$(printf '%s\n' "$out" | tail -n 1)"
    location="$(printf '%s\n' "$out" | tr -d '\r' | awk -F': ' 'tolower($1) == "location" {print $2}')"
    local ok=0
    case "$want" in
        app=*) [ "$code" = 200 ] && [ "$body" = "$want" ] && ok=1 ;;
        404) [ "$code" = 404 ] && ok=1 ;;
        redirect:*) [[ "$code" =~ ^30[1278]$ ]] && [[ "$location" == "${want#redirect:}"* ]] && ok=1 ;;
    esac
    if [ $ok = 1 ]; then
        pass=$((pass + 1))
        printf 'PASS %-40s → %s\n' "$host" "$want"
    else
        fail=$((fail + 1))
        printf 'FAIL %-40s → want %s, got %s %s%s\n' "$host" "$want" "$code" "${body:0:40}" "${location:+ (Location: $location)}"
    fi
}

single() {
    local d=raayti.test
    echo "== one apex: platform and shops on $d"
    edge "$d" "$d"
    expect "api.$d" app=api
    expect "console.$d" app=platform
    expect "aurora.admin.$d" app=admin
    expect "aurora.$d" app=web
    expect "demo-shop.$d" app=web
    expect "$d" "redirect:https://console.$d"
    expect "www.$d" "redirect:https://console.$d"
    for label in admin mail media staging status errors grafana search storage s3 ns1 mx autodiscover postmaster no-reply demo test checkout raayti; do
        expect "$label.$d" 404
    done
}

split() {
    local d=raayti.test s=raayti-shops.test
    echo "== two apexes: platform on $d, shops on $s"
    edge "$d" "$s"
    expect "api.$d" app=api
    expect "console.$d" app=platform
    expect "aurora.admin.$d" app=admin
    expect "aurora.$s" app=web
    expect "$d" "redirect:https://console.$d"
    expect "$s" "redirect:https://console.$d"
    expect "www.$s" "redirect:https://console.$d"
    expect "mail.$s" 404
    expect "admin.$s" 404
}

cleanup
stubs
case "${1:-all}" in
    single) single ;;
    split) split ;;
    all) single; split ;;
    *) echo "usage: edge-layouts.sh [single|split]" >&2; exit 2 ;;
esac
echo "edge layouts: $pass passed, $fail failed"
[ "$fail" = 0 ]
