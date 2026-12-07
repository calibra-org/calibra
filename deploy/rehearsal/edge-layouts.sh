#!/usr/bin/env bash
# Host routing of the production Caddyfile, in both domain layouts, in seconds: the real
# deploy/caddy/Caddyfile in front of five stub upstreams (api, platform, admin, web, marketing) that answer with
# their own name, on a throwaway docker network. The admin stub also sends a Location carrying a
# token, so the admin sites' log redaction is checked against what Caddy actually writes, and its own
# `Referrer-Policy: no-referrer`, which the edge must pass through (its policy is only a default for
# responses that set none). Each request is sent with --resolve, so no DNS is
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
# Values that must never reach the admin access log (admin_log_redaction).
SECRET_PATH=invpathsecret0001 SECRET_QUERY=querysecret0002 SECRET_LOCATION=locationsecret0003 SECRET_REFERER=referersecret0004

cleanup() {
    docker rm -f raayti-edge-caddy raayti-edge-api raayti-edge-platform raayti-edge-admin raayti-edge-web raayti-edge-marketing >/dev/null 2>&1 || true
    docker network rm "$NET" >/dev/null 2>&1 || true
}
trap cleanup EXIT

stubs() {
    docker network create "$NET" >/dev/null
    local name port
    for pair in api:3333 platform:3002 admin:3001 web:3000 marketing:3003; do
        name="${pair%%:*}" port="${pair##*:}"
        local extra=()
        [ "$name" = admin ] && extra=(--header "Location: https://admin.example.test/api/impersonate?token=$SECRET_LOCATION"
            --header "Referrer-Policy: no-referrer")
        docker run -d --name "raayti-edge-$name" --network "$NET" --network-alias "$name" "$IMAGE" \
            caddy respond --listen ":$port" --body "app=$name" "${extra[@]}" >/dev/null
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

# apex_headers <apex>: the landing's edge contract. The CSP and DENY framing on its pages, the stub's
# answer cached for five minutes (but never /start), the lead endpoints refused on the public api host, and (the edge
# runs with RAAYTI_ENV=staging) the disallow-all robots.txt answered by Caddy, not the upstream.
apex_headers() {
    local d="$1" hdrs body
    hdrs="$(curl -ksS -D - -o /dev/null --max-time 10 --resolve "$d:$PORT:127.0.0.1" "https://$d:$PORT/" 2>/dev/null | tr -d '\r' || true)"
    header_has "$d CSP" "$hdrs" "^content-security-policy: default-src 'self';.*frame-ancestors 'none'"
    header_has "$d X-Frame-Options" "$hdrs" "^x-frame-options: DENY"
    header_has "$d page cache" "$hdrs" "^cache-control: public, max-age=300, stale-while-revalidate=300"
    header_has "$d staging noindex" "$hdrs" "^x-robots-tag: noindex"
    hdrs="$(curl -ksS -D - -o /dev/null --max-time 10 --resolve "$d:$PORT:127.0.0.1" "https://$d:$PORT/start?s=invalid" 2>/dev/null | tr -d '\r' || true)"
    if grep -qi "^cache-control: public" <<<"$hdrs"; then
        fail=$((fail + 1))
        printf 'FAIL %-40s → /start must keep its private headers\n' "$d/start"
    else
        pass=$((pass + 1))
        printf 'PASS %-40s\n' "$d/start not publicly cached"
    fi
    body="$(curl -ksS --max-time 10 --resolve "$d:$PORT:127.0.0.1" "https://$d:$PORT/robots.txt" 2>/dev/null || true)"
    header_has "$d staging robots.txt" "$body" "^Disallow: /$"
    expect_path "api.$d" /api/v1/leads 404
    expect_path "api.$d" /api/v1/signup/otp 404
}

# header_has <label> <text> <extended regex>: one case-insensitive line match.
header_has() {
    if grep -qiE "$3" <<<"$2"; then
        pass=$((pass + 1))
        printf 'PASS %-40s\n' "$1"
    else
        fail=$((fail + 1))
        printf 'FAIL %-40s → no line matching %s\n' "$1" "$3"
    fi
}

# referrer_policy <host> <want>: the Referrer-Policy the edge answers with. An upstream's own policy
# survives (the admin's no-referrer on token pages and the old hosts' 308); a response without one
# gets the edge default.
referrer_policy() {
    local hdrs
    hdrs="$(curl -ksS -D - -o /dev/null --max-time 10 --resolve "$1:$PORT:127.0.0.1" "https://$1:$PORT/probe" 2>/dev/null | tr -d '\r' || true)"
    header_has "$1 referrer-policy $2" "$hdrs" "^referrer-policy: $2\$"
}

# admin_log_redaction <host>: one-time secrets in admin URLs never reach Caddy's access log. An
# invitation path, `token` / `code` / `next` query values and the upstream's Location are written as
# REDACTED, and the Referer not at all; an ordinary query value stays readable.
admin_log_redaction() {
    local host="$1" logs
    for path in "/invite/$SECRET_PATH" "/en/invite/$SECRET_PATH?x=1" "/reset-password?token=$SECRET_QUERY&invite=1" \
        "/api/signup-handoff?code=$SECRET_QUERY" "/login?next=%2F$SECRET_QUERY&keep=visible0005"; do
        curl -ksS -o /dev/null --max-time 10 -H "Referer: https://$host/invite/$SECRET_REFERER" \
            --resolve "$host:$PORT:127.0.0.1" "https://$host:$PORT$path" 2>/dev/null || true
    done
    sleep 1
    logs="$(docker logs raayti-edge-caddy 2>&1 | grep "\"host\":\"$host[:\"]" || true)"
    local secret leaked=0
    for secret in "$SECRET_PATH" "$SECRET_QUERY" "$SECRET_LOCATION" "$SECRET_REFERER"; do
        if grep -q "$secret" <<<"$logs"; then
            leaked=1
            printf 'FAIL %-40s → %s is in the access log\n' "$host log" "$secret"
        fi
    done
    if [ $leaked = 0 ] && grep -q '/invite/REDACTED' <<<"$logs" && grep -q 'token=REDACTED' <<<"$logs" &&
        grep -q 'code=REDACTED' <<<"$logs" && grep -q 'next=REDACTED' <<<"$logs" && grep -q 'keep=visible0005' <<<"$logs"; then
        pass=$((pass + 1))
        printf 'PASS %-40s\n' "$host log redacts invite paths, token/code/next, Location, Referer"
    else
        fail=$((fail + 1))
        [ $leaked = 1 ] || printf 'FAIL %-40s → expected REDACTED markers and the untouched keep= value\n' "$host log"
    fi
}

# expect_path <host> <path> <status>
expect_path() {
    local code
    code="$(curl -ksS -o /dev/null -w '%{http_code}' --max-time 10 --resolve "$1:$PORT:127.0.0.1" "https://$1:$PORT$2" 2>/dev/null || true)"
    if [ "$code" = "$3" ]; then
        pass=$((pass + 1))
        printf 'PASS %-40s → %s\n' "$1$2" "$3"
    else
        fail=$((fail + 1))
        printf 'FAIL %-40s → want %s, got %s\n' "$1$2" "$3" "$code"
    fi
}

single() {
    local d=raayti.test
    echo "== one apex: platform and shops on $d"
    edge "$d" "$d"
    expect "api.$d" app=api
    expect "console.$d" app=platform
    expect "dashboard.$d" app=admin
    expect "admin.$d" "redirect:https://dashboard.$d/probe"
    expect "aurora.admin.$d" app=admin
    expect "aurora.$d" app=web
    expect "demo-shop.$d" app=web
    expect "$d" app=marketing
    expect "www.$d" "redirect:https://$d/"
    apex_headers "$d"
    referrer_policy "dashboard.$d" no-referrer
    referrer_policy "admin.$d" no-referrer
    referrer_policy "aurora.admin.$d" no-referrer
    referrer_policy "api.$d" strict-origin-when-cross-origin
    referrer_policy "aurora.$d" strict-origin-when-cross-origin
    admin_log_redaction "dashboard.$d"
    admin_log_redaction "aurora.admin.$d"
    for label in mail media staging status errors grafana search storage s3 ns1 mx autodiscover postmaster no-reply demo test checkout raayti; do
        expect "$label.$d" 404
    done
}

split() {
    local d=raayti.test s=raayti-shops.test
    echo "== two apexes: platform on $d, shops on $s"
    edge "$d" "$s"
    expect "api.$d" app=api
    expect "console.$d" app=platform
    expect "dashboard.$d" app=admin
    expect "admin.$d" "redirect:https://dashboard.$d/probe"
    expect "aurora.admin.$d" app=admin
    expect "aurora.$s" app=web
    expect "$d" app=marketing
    expect "www.$d" "redirect:https://$d/"
    expect "$s" "redirect:https://$d/"
    expect "www.$s" "redirect:https://$d/"
    expect "mail.$s" 404
    expect "admin.$s" 404
    expect "dashboard.$s" 404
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
