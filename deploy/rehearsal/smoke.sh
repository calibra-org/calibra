#!/usr/bin/env bash
# Smoke test of a running staging stack through its real edge. Every request is logged with its
# status and time; exits non-zero when any check fails.
#
#   smoke.sh                                    # the local rehearsal (127.0.0.1:14443, internal CA)
#   EDGE_IP=203.0.113.10 HTTPS_PORT=443 HTTP_PORT=80 INSECURE=0 \
#   DOMAIN=staging.raayti.ir SHOP_DOMAIN=staging.raayti.com smoke.sh   # a real staging server
#
# Optional: SSH_CMD="ssh root@host" lets it check the on-demand TLS gate from inside the server.
# shellcheck disable=SC2016 # check conditions are eval'd later, single quotes on purpose
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
EDGE_IP="${EDGE_IP:-127.0.0.1}"
HTTPS_PORT="${HTTPS_PORT:-14443}"
HTTP_PORT="${HTTP_PORT:-14080}"
DOMAIN="${DOMAIN:-staging.raayti.localhost}"
SHOP_DOMAIN="${SHOP_DOMAIN:-staging-shops.raayti.localhost}"
SLUG="${SLUG:-demo}"
INSECURE="${INSECURE:-1}"
STAGING="${STAGING:-1}"
LOG="${SMOKE_LOG:-$HERE/.state/smoke-$(date -u +%Y%m%dT%H%M%SZ).log}"
if [ -z "${SSH_CMD:-}" ] && [ "$EDGE_IP" = 127.0.0.1 ] && [ -f "$HERE/.state/id_ed25519" ]; then
    SSH_CMD="ssh -p 14022 -i $HERE/.state/id_ed25519 -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o LogLevel=ERROR -o BatchMode=yes root@127.0.0.1"
fi
mkdir -p "$(dirname "$LOG")"
: >"$LOG"

pass=0 fail=0
k=()
[ "$INSECURE" = 1 ] && k=(-k)

log() { printf '%s\n' "$*" | tee -a "$LOG"; }

# req <scheme> <host> <path> → sets STATUS, BODY (file), HDRS (file), TIME
BODY="$(mktemp)" HDRS="$(mktemp)"
trap 'rm -f "$BODY" "$HDRS"' EXIT
req() {
    local scheme="$1" host="$2" path="$3" port out
    port=$HTTPS_PORT
    [ "$scheme" = http ] && port=$HTTP_PORT
    out="$(curl -sS "${k[@]}" -o "$BODY" -D "$HDRS" -w '%{http_code} %{time_total}' --connect-timeout 5 --max-time 30 \
        --resolve "$host:$port:$EDGE_IP" "$scheme://$host:$port$path" 2>>"$LOG")" || out="000 0"
    STATUS="${out%% *}"
    TIME="${out##* }"
    log "  GET $scheme://$host$path → $STATUS (${TIME}s)"
}

check() {
    local label="$1" cond="$2"
    if eval "$cond"; then
        pass=$((pass + 1))
        log "PASS $label"
    else
        fail=$((fail + 1))
        log "FAIL $label"
        log "     headers: $(tr -d '\r' <"$HDRS" | head -12 | tr '\n' '|')"
        log "     body: $(head -c 300 "$BODY" | tr '\n' ' ')"
    fi
}

log "smoke test $(date -u +%FT%TZ) edge=$EDGE_IP:$HTTPS_PORT domain=$DOMAIN shops=$SHOP_DOMAIN"

req https "api.$DOMAIN" /health/live
check "api liveness through Caddy" '[ "$STATUS" = 200 ] && grep -q ok "$BODY"'
req https "api.$DOMAIN" /metrics
check "api /metrics refused at the edge" '[ "$STATUS" = 404 ]'
req https "api.$DOMAIN" /health/ready
check "api readiness refused at the edge" '[ "$STATUS" = 404 ]'
req https "console.$DOMAIN" /api/health
check "console health" '[ "$STATUS" = 200 ]'
req https "console.$DOMAIN" /
check "console answers /" '[[ "$STATUS" =~ ^(200|30[0-9])$ ]]'
req https "console.$DOMAIN" /login
check "console login page renders" '[ "$STATUS" = 200 ] && grep -qi "<html" "$BODY"'
req https "$SLUG.admin.$DOMAIN" /
check "shop admin answers" '[[ "$STATUS" =~ ^(200|30[0-9])$ ]]'
req https "$SLUG.$SHOP_DOMAIN" /
check "demo storefront renders" '[ "$STATUS" = 200 ] && grep -qi "<html" "$BODY"'
check "storefront HTML is the shop (not an error page)" 'grep -qiE "lang=\"fa\"|dir=\"rtl\"" "$BODY"'
if [ "$STAGING" = 1 ]; then
    check "staging sends X-Robots-Tag: noindex" 'grep -qi "^x-robots-tag: *noindex" "$HDRS"'
    req https "$SLUG.$SHOP_DOMAIN" /robots.txt
    check "staging robots.txt disallows everything" '[ "$STATUS" = 200 ] && grep -q "Disallow: /" "$BODY"'
fi
req http "api.$DOMAIN" /health/live
check "plain HTTP redirects to HTTPS" '[[ "$STATUS" =~ ^30[178]$ ]] && grep -qi "^location: https://" "$HDRS"'
req https "media.$DOMAIN" /raayti-media/smoke-missing-object
check "media bucket is publicly readable by key (404 for a missing key, not 403)" '[ "$STATUS" = 404 ]'
req https "media.$DOMAIN" /raayti-media/
check "media bucket cannot be listed" '[ "$STATUS" = 403 ] || [ "$STATUS" = 405 ]'

if [ -n "${SSH_CMD:-}" ]; then
    gate() { $SSH_CMD "cd /srv/raayti/deploy && docker compose exec -T caddy wget -q -S -O /dev/null 'http://127.0.0.1:5555/internal/tls/ask?domain=$1' 2>&1 | awk '/^ *HTTP\\//{print \$2}' | tail -1" 2>>"$LOG" || true; }
    STATUS="$(gate "$SLUG.$SHOP_DOMAIN")"
    log "  ask $SLUG.$SHOP_DOMAIN → $STATUS"
    check "on-demand TLS gate approves a live shop host" '[ "$STATUS" = 200 ]'
    STATUS="$(gate "$SLUG.admin.$DOMAIN")"
    log "  ask $SLUG.admin.$DOMAIN → $STATUS"
    check "on-demand TLS gate approves that shop's admin host" '[ "$STATUS" = 200 ]'
    STATUS="$(gate "nosuchshop.admin.$DOMAIN")"
    log "  ask nosuchshop.admin.$DOMAIN → $STATUS"
    check "on-demand TLS gate refuses an unknown admin host" '[ "$STATUS" = 404 ]'
fi

log "smoke: $pass passed, $fail failed (log: $LOG)"
[ "$fail" = 0 ]
