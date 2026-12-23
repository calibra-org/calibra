#!/usr/bin/env bash
# Host routing of the production Caddyfile, in both domain layouts, in seconds: the real
# deploy/caddy/Caddyfile in front of six stub upstreams (api, platform, admin, web, marketing, mcp) that answer
# with their own name, on a throwaway docker network. The api and mcp stubs, asked with X-Edge-Echo: 1,
# answer with what reached them instead (the rewritten URI, X-Forwarded-For, X-Real-IP and any
# X-Raayti-Mcp-* header), so the MCP host's rewrites and the edge's header stripping are checked too. The admin stub also sends a Location carrying a
# token, so the admin sites' log redaction is checked against what Caddy actually writes (the web stub
# does the same with a sales-invoice link, the marketing stub with a sign-up's one-time link), and its own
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
# …and the MCP host's (mcp_log_redaction): the consent handle and an authorization code.
SECRET_MAR=mar_marsecret0005 SECRET_CODE=mac_codesecret0006
# …and the shops' and the api's (link_log_redaction): sales-invoice link tokens, 22 characters each.
SECRET_LINK=linksecret000000000007 SECRET_RETURN=returnsecret0000000008
STUB_DIR="$(mktemp -d)"

cleanup() {
    docker rm -f raayti-edge-caddy raayti-edge-api raayti-edge-platform raayti-edge-admin raayti-edge-web raayti-edge-marketing raayti-edge-mcp >/dev/null 2>&1 || true
    docker network rm "$NET" >/dev/null 2>&1 || true
}
trap 'cleanup; rm -rf "$STUB_DIR"' EXIT

# echo_stub <name> <port>: a Caddyfile for a stub that answers app=<name>, or, asked with
# X-Edge-Echo: 1, what reached it.
echo_stub() {
    cat >"$STUB_DIR/$1.caddy" <<EOF
{
	admin off
	auto_https off
}
:$2 {
	@echo header X-Edge-Echo 1
	respond @echo "app=$1 uri={uri} xff={header.X-Forwarded-For} xri={header.X-Real-IP} mcp={header.X-Raayti-Mcp-Service}{header.X-Raayti-Mcp-Tool}"
	respond "app=$1"
}
EOF
    chmod 644 "$STUB_DIR/$1.caddy"
}

stubs() {
    docker network create "$NET" >/dev/null
    local name port
    for pair in api:3333 mcp:3004; do
        name="${pair%%:*}" port="${pair##*:}"
        echo_stub "$name" "$port"
        docker run -d --name "raayti-edge-$name" --network "$NET" --network-alias "$name" \
            -v "$STUB_DIR/$name.caddy:/etc/caddy/Caddyfile:ro" "$IMAGE" >/dev/null
    done
    for pair in platform:3002 admin:3001 web:3000 marketing:3003; do
        name="${pair%%:*}" port="${pair##*:}"
        local extra=()
        [ "$name" = admin ] && extra=(--header "Location: https://admin.example.test/api/impersonate?token=$SECRET_LOCATION"
            --header "Referrer-Policy: no-referrer")
        [ "$name" = marketing ] && extra=(--header "Location: https://dashboard.example.test/api/signup-handoff?code=$SECRET_LOCATION")
        [ "$name" = web ] && extra=(--header "Location: https://aurora.example.test/i/$SECRET_RETURN?payment=failed"
            --header "X-Nextjs-Rewritten-Query: t=$SECRET_RETURN")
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
# answer cached for five minutes (but never /signup, which shows one visitor's own number and shops),
# the no-JavaScript sign-up's redirect to the dashboard allowed, the signup endpoints refused on the
# public api host, and (the edge runs with RAAYTI_ENV=staging) the disallow-all robots.txt answered by
# Caddy, not the upstream.
apex_headers() {
    local d="$1" hdrs body
    hdrs="$(curl -ksS -D - -o /dev/null --max-time 10 --resolve "$d:$PORT:127.0.0.1" "https://$d:$PORT/" 2>/dev/null | tr -d '\r' || true)"
    header_has "$d CSP" "$hdrs" "^content-security-policy: default-src 'self';.*frame-ancestors 'none'"
    header_has "$d CSP lets the sign-up end on the dashboard" "$hdrs" "form-action 'self' https://dashboard\.${d//./\\.};"
    header_has "$d X-Frame-Options" "$hdrs" "^x-frame-options: DENY"
    header_has "$d page cache" "$hdrs" "^cache-control: public, max-age=300, stale-while-revalidate=300"
    header_has "$d staging noindex" "$hdrs" "^x-robots-tag: noindex"
    local path
    for path in "/signup" "/signup?ref=hero&e=E_INVALID_OTP"; do
        hdrs="$(curl -ksS -D - -o /dev/null --max-time 10 --resolve "$d:$PORT:127.0.0.1" "https://$d:$PORT$path" 2>/dev/null | tr -d '\r' || true)"
        if ! grep -qE "^HTTP/[0-9.]+ 200" <<<"$hdrs" || grep -qi "^cache-control: public" <<<"$hdrs"; then
            fail=$((fail + 1))
            printf 'FAIL %-40s → must answer 200 with its own private headers\n' "$d$path"
        else
            pass=$((pass + 1))
            printf 'PASS %-40s\n' "$d$path not publicly cached"
        fi
    done
    body="$(curl -ksS --max-time 10 --resolve "$d:$PORT:127.0.0.1" "https://$d:$PORT/robots.txt" 2>/dev/null || true)"
    header_has "$d staging robots.txt" "$body" "^Disallow: /$"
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

# echo_has <label> <host> <path> <extended regex> [curl args…]: the echoing stub behind <host><path>
# answers a line matching the regex (what the edge forwarded).
echo_has() {
    local label="$1" host="$2" path="$3" want="$4" body
    shift 4
    body="$(curl -ksS --max-time 10 -H 'X-Edge-Echo: 1' "$@" --resolve "$host:$PORT:127.0.0.1" "https://$host:$PORT$path" 2>/dev/null || true)"
    if grep -qE "$want" <<<"$body"; then
        pass=$((pass + 1))
        printf 'PASS %-40s\n' "$label"
    else
        fail=$((fail + 1))
        printf 'FAIL %-40s → got %s\n' "$label" "${body:0:120}"
    fi
}

# mcp_edge <domain>: the MCP host (docs/mcp.md §2.5). apps/mcp answers /mcp and the protected
# resource metadata; the OAuth metadata and /oauth/* reach the api rewritten to /api/v1/oauth/*,
# with the caller's address as a single X-Forwarded-For; the internal surfaces are refused; and no
# X-Raayti-Mcp-* header from the internet reaches any upstream. The public api host never answers
# the OAuth endpoints.
mcp_edge() {
    local d="$1" forged=(-H 'X-Raayti-Mcp-Service: forged0007' -H 'X-Raayti-Mcp-Tool: forged0008')
    echo_has "mcp.$d /mcp → mcp" "mcp.$d" /mcp '^app=mcp uri=/mcp '
    echo_has "mcp.$d resource metadata → mcp" "mcp.$d" /.well-known/oauth-protected-resource/mcp '^app=mcp uri=/.well-known/oauth-protected-resource/mcp '
    echo_has "mcp.$d mcp gets X-Real-IP" "mcp.$d" /mcp ' xri=[0-9a-f.:]+ '
    echo_has "mcp.$d AS metadata → api" "mcp.$d" /.well-known/oauth-authorization-server '^app=api uri=/api/v1/oauth/metadata '
    echo_has "mcp.$d /oauth/token → api" "mcp.$d" '/oauth/token?x=1' '^app=api uri=/api/v1/oauth/token\?x=1 '
    echo_has "mcp.$d /oauth/authorize → api" "mcp.$d" '/oauth/authorize?client_id=c' '^app=api uri=/api/v1/oauth/authorize\?client_id=c '
    echo_has "mcp.$d oauth XFF is one address" "mcp.$d" /oauth/register ' xff=[0-9a-f.:]+ xri=' -H 'X-Forwarded-For: 198.51.100.7, 198.51.100.8'
    echo_has "mcp.$d strips X-Raayti-Mcp-* (mcp)" "mcp.$d" /mcp ' mcp=$' "${forged[@]}"
    echo_has "mcp.$d strips X-Raayti-Mcp-* (oauth)" "mcp.$d" /oauth/token ' mcp=$' "${forged[@]}"
    echo_has "api.$d strips X-Raayti-Mcp-*" "api.$d" /api/v1/admin/products ' mcp=$' "${forged[@]}"
    for path in /metrics /internal/mcp/introspect /health/ready; do
        expect_path "mcp.$d" "$path" 404
    done
    expect_path "api.$d" /api/v1/oauth/token 404
    expect_path "api.$d" /api/v1/oauth 404
    expect_path "api.$d" /api/v1/oauth/metadata 404
}

# mcp_log_redaction <host>: the consent handle and authorization codes never reach the MCP host's log.
mcp_log_redaction() {
    local host="$1" logs
    curl -ksS -o /dev/null --max-time 10 --resolve "$host:$PORT:127.0.0.1" \
        "https://$host:$PORT/oauth/authorize?request=$SECRET_MAR&code=$SECRET_CODE&state=visible0009" 2>/dev/null || true
    sleep 1
    logs="$(docker logs raayti-edge-caddy 2>&1 | grep "\"host\":\"$host[:\"]" || true)"
    if ! grep -qE "$SECRET_MAR|$SECRET_CODE" <<<"$logs" && grep -q 'request=REDACTED' <<<"$logs" &&
        grep -q 'code=REDACTED' <<<"$logs" && grep -q 'state=visible0009' <<<"$logs"; then
        pass=$((pass + 1))
        printf 'PASS %-40s\n' "$host log redacts request= and code="
    else
        fail=$((fail + 1))
        printf 'FAIL %-40s → the consent handle or code is in the access log, or nothing was logged\n' "$host log"
    fi
}

# link_log_redaction <host>: a sales invoice's link token never reaches the log of a shop or of the
# api, in the path, the `t` value, the upstream's Location or a header that repeats the page's address.
link_log_redaction() {
    local host="$1" logs path
    for path in "/i/$SECRET_LINK?payment=visible0010" "/en/i/$SECRET_LINK" "/i?t=$SECRET_LINK" \
        "/api/invoice/$SECRET_LINK/pdf" "/api/v1/storefront/sales-invoices/$SECRET_LINK/pay"; do
        curl -ksS -o /dev/null --max-time 10 -H "Referer: https://$host/i/$SECRET_LINK" -H "Next-Url: /i/$SECRET_LINK" \
            -H "Next-Router-State-Tree: %5B%22i%22%2C%22$SECRET_LINK%22%5D" \
            --resolve "$host:$PORT:127.0.0.1" "https://$host:$PORT$path" 2>/dev/null || true
    done
    sleep 1
    logs="$(docker logs raayti-edge-caddy 2>&1 | grep "\"host\":\"$host[:\"]" || true)"
    if ! grep -qE "$SECRET_LINK|$SECRET_RETURN" <<<"$logs" && grep -q '"/i/REDACTED?payment=visible0010"' <<<"$logs" &&
        grep -q '"/en/i/REDACTED"' <<<"$logs" && grep -q '"/i?t=REDACTED"' <<<"$logs" &&
        grep -q '"/api/invoice/REDACTED/pdf"' <<<"$logs" && grep -q '/sales-invoices/REDACTED/pay"' <<<"$logs"; then
        pass=$((pass + 1))
        printf 'PASS %-40s\n' "$host log redacts sales-invoice links"
    else
        fail=$((fail + 1))
        printf 'FAIL %-40s → a sales-invoice link token is in the access log, or nothing was logged\n' "$host log"
    fi
}

# error_log_redaction <host>: with its app down, a failed request is logged once more, by Caddy's own
# logger: the link token must not be there either. Stops the web stub, so it runs last.
error_log_redaction() {
    local host="$1" logs
    docker rm -f raayti-edge-web >/dev/null 2>&1 || true
    curl -ksS -o /dev/null --max-time 30 -H "Referer: https://$host/i/$SECRET_LINK" -H "Next-Url: /i/$SECRET_LINK" \
        --resolve "$host:$PORT:127.0.0.1" "https://$host:$PORT/i/$SECRET_LINK?down=1" 2>/dev/null || true
    sleep 1
    logs="$(docker logs raayti-edge-caddy 2>&1 | grep '"logger":"http.log.error' || true)"
    if ! grep -q "$SECRET_LINK" <<<"$logs" && grep -q '"/i/REDACTED?down=1"' <<<"$logs"; then
        pass=$((pass + 1))
        printf 'PASS %-40s\n' "$host error log redacts sales-invoice links"
    else
        fail=$((fail + 1))
        printf 'FAIL %-40s → a sales-invoice link token is in the error log, or nothing was logged\n' "$host error log"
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
    expect "mcp.$d" app=mcp
    expect "aurora.$d" app=web
    expect "demo-shop.$d" app=web
    expect "$d" app=marketing
    expect "www.$d" "redirect:https://$d/"
    apex_headers "$d"
    referrer_policy "dashboard.$d" no-referrer
    referrer_policy "api.$d" strict-origin-when-cross-origin
    referrer_policy "aurora.$d" strict-origin-when-cross-origin
    admin_log_redaction "dashboard.$d"
    admin_log_redaction "$d"
    mcp_edge "$d"
    mcp_log_redaction "mcp.$d"
    link_log_redaction "aurora.$d"
    link_log_redaction "api.$d"
    for label in admin mail staging status errors grafana search storage s3 ns1 mx autodiscover postmaster no-reply demo test checkout raayti; do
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
    expect "mcp.$d" app=mcp
    expect "aurora.$s" app=web
    expect "$d" app=marketing
    expect "www.$d" "redirect:https://$d/"
    expect "$s" "redirect:https://$d/"
    expect "www.$s" "redirect:https://$d/"
    expect "mail.$s" 404
    expect "admin.$s" 404
    expect "dashboard.$s" 404
    expect "mcp.$s" 404
    mcp_edge "$d"
    error_log_redaction "aurora.$s"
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
