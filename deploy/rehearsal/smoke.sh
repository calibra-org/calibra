#!/usr/bin/env bash
# Smoke test of a running staging stack through its real edge. Every request is logged with its
# status and time; exits non-zero when any check fails.
#
#   smoke.sh                                    # the local rehearsal (127.0.0.1:14443, internal CA)
#   EDGE_IP=203.0.113.10 HTTPS_PORT=443 HTTP_PORT=80 INSECURE=0 \
#   DOMAIN=staging.raayti.com smoke.sh             # a real staging server (one apex; SHOP_DOMAIN=…
#                                                   # only for a separate shop apex)
#
# Optional: SSH_CMD="ssh root@host" lets it check the on-demand TLS gate from inside the server.
# With SSH_CMD and MAIL_CATCHER_API (a Mailpit API that receives MAIL_TO's domain, the rehearsal's
# raayti-rehearsal-mx), it also sends mail-test messages and verifies DKIM, From and HELO on arrival.
# shellcheck disable=SC2016 # check conditions are eval'd later, single quotes on purpose
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
EDGE_IP="${EDGE_IP:-127.0.0.1}"
HTTPS_PORT="${HTTPS_PORT:-14443}"
HTTP_PORT="${HTTP_PORT:-14080}"
DOMAIN="${DOMAIN:-staging.raayti.localhost}"
SHOP_DOMAIN="${SHOP_DOMAIN:-$DOMAIN}"
SLUG="${SLUG:-demo-shop}"
INSECURE="${INSECURE:-1}"
STAGING="${STAGING:-1}"
LOG="${SMOKE_LOG:-$HERE/.state/smoke-$(date -u +%Y%m%dT%H%M%SZ).log}"
if [ -z "${SSH_CMD:-}" ] && [ "$EDGE_IP" = 127.0.0.1 ] && [ -f "$HERE/.state/id_ed25519" ]; then
    SSH_CMD="ssh -p 14022 -i $HERE/.state/id_ed25519 -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o LogLevel=ERROR -o BatchMode=yes root@127.0.0.1"
    MAIL_CATCHER_API="${MAIL_CATCHER_API-http://127.0.0.1:14825}"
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
# The admin is one host, the shop in the path (docs/multi-workspace.md). `/` is the resolver (sign-in
# or the last shop), `/<slug>/` a shop's dashboard behind the sign-in.
req https "dashboard.$DOMAIN" /
check "the admin host answers / (resolver)" '[[ "$STATUS" =~ ^(200|30[0-9])$ ]]'
req https "dashboard.$DOMAIN" /login
check "the admin sign-in page renders" '[ "$STATUS" = 200 ] && grep -qi "<html" "$BODY"'
check "the admin sends a nonce CSP and no framing" 'grep -qi "^content-security-policy:.*nonce-" "$HDRS" && grep -qi "^x-frame-options: SAMEORIGIN" "$HDRS"'
req https "dashboard.$DOMAIN" "/$SLUG/"
check "the shop's admin path answers" '[[ "$STATUS" =~ ^(200|30[0-9])$ ]]'
# The old per-shop hosts stay and 308 to the path form, path and query kept, from the configured host.
# The origin is built the way the admin builds it: a `*.localhost` admin (the rehearsal) keeps the
# port the request came in on, which curl names in Host unless it is 443; a real domain never does.
ADMIN_ORIGIN="https://dashboard.$DOMAIN"
[[ "$DOMAIN" == *localhost && "$HTTPS_PORT" != 443 ]] && ADMIN_ORIGIN="$ADMIN_ORIGIN:$HTTPS_PORT"
req https "$SLUG.admin.$DOMAIN" "/orders?x=1"
check "the old shop admin host 308s to dashboard.$DOMAIN/$SLUG/orders?x=1" '[ "$STATUS" = 308 ] && grep -qiF "location: $ADMIN_ORIGIN/$SLUG/orders?x=1" <(tr -d "\r" <"$HDRS" | grep -i "^location:")'
check "the old host's redirect is never cached and sends no referrer" 'grep -qi "^cache-control: no-store" "$HDRS" && grep -qi "^referrer-policy: no-referrer" "$HDRS"'
req https "$SLUG.admin.$DOMAIN" "/api/signup-handoff?code=x"
check "the old host's signup handoff 308s to the root-level handoff" '[ "$STATUS" = 308 ] && grep -qiF "location: $ADMIN_ORIGIN/api/signup-handoff?code=x" <(tr -d "\r" <"$HDRS" | grep -i "^location:")'
req https "$SLUG.admin.$DOMAIN" "/api/admin/orders"
check "the old host refuses stale API calls (404 E_MOVED)" '[ "$STATUS" = 404 ] && grep -q E_MOVED "$BODY"'
# The former admin host 308s to the dashboard host, path and query kept.
req https "admin.$DOMAIN" "/$SLUG/orders?x=1"
check "the former admin host 308s to dashboard.$DOMAIN/$SLUG/orders?x=1" '[ "$STATUS" = 308 ] && grep -qiF "location: $ADMIN_ORIGIN/$SLUG/orders?x=1" <(tr -d "\r" <"$HDRS" | grep -i "^location:")'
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
# One apex: every platform host is also a syntactically valid shop host. The apps must stay apart:
# `/api/suggest` exists only on the storefront, so a shop answers it and nothing else does.
req https "$SLUG.$SHOP_DOMAIN" "/api/suggest?q=a"
check "the demo shop answers its own storefront API" '[ "$STATUS" = 200 ] && grep -q "\"categories\"" "$BODY"'
for host in "api.$DOMAIN" "console.$DOMAIN" "dashboard.$DOMAIN" "admin.$DOMAIN" "mcp.$DOMAIN" "$SLUG.admin.$DOMAIN"; do
    req https "$host" "/api/suggest?q=a"
    check "$host is not served as a shop" '! { [ "$STATUS" = 200 ] && grep -q "\"categories\"" "$BODY"; }'
done
# admin.<d> is the admin itself when the shops share the apex; under a separate shop apex it is refused.
labels=(mail staging status grafana ns1 postmaster)
[ "$SHOP_DOMAIN" != "$DOMAIN" ] && labels=(admin "${labels[@]}")
for label in "${labels[@]}"; do
    req https "$label.$SHOP_DOMAIN" /
    check "reserved label $label.$SHOP_DOMAIN is refused at the edge (404, no storefront)" '[ "$STATUS" = 404 ] && ! grep -qi "<html" "$BODY"'
done
# The apex is raayti.com, the marketing landing; www. and a separate shop apex 301 to it.
req https "$DOMAIN" /
check "the apex serves the marketing landing" '[ "$STATUS" = 200 ] && grep -q "<html lang=\"fa\" dir=\"rtl\"" "$BODY" && grep -q "data-hero" "$BODY"'
check "the apex sends its CSP and DENY framing" 'grep -qi "^content-security-policy: default-src .self.;.*frame-ancestors .none." "$HDRS" && grep -qi "^x-frame-options: DENY" "$HDRS"'
check "the apex page is cached five minutes at the edge" 'grep -qi "^cache-control: public, max-age=300, stale-while-revalidate=300" "$HDRS"'
ASSET="$(grep -oE '/_next/static/[^"]+\.css' "$BODY" | head -1 || true)"
if [ -n "$ASSET" ]; then
    curl -sS "${k[@]}" -o /dev/null -D "$HDRS" -H "Accept-Encoding: zstd, gzip" --connect-timeout 5 --max-time 30 \
        --resolve "$DOMAIN:$HTTPS_PORT:$EDGE_IP" "https://$DOMAIN:$HTTPS_PORT$ASSET" 2>>"$LOG" || true
    log "  GET https://$DOMAIN$ASSET (Accept-Encoding: zstd, gzip)"
fi
check "the landing's hashed assets are immutable and zstd-encoded" '[ -n "$ASSET" ] && grep -qi "^cache-control:.*immutable" "$HDRS" && grep -qi "^content-encoding: zstd" "$HDRS"'
req https "$DOMAIN" /api/health
check "marketing health through the apex" '[ "$STATUS" = 200 ]'
req https "$DOMAIN" /robots.txt
if [ "$STAGING" = 1 ]; then
    check "staging apex robots.txt disallows everything" '[ "$STATUS" = 200 ] && grep -qx "Disallow: /" <(tr -d "\r" <"$BODY")'
    req https "$DOMAIN" /
    check "staging apex sends X-Robots-Tag: noindex" 'grep -qi "^x-robots-tag: *noindex" "$HDRS"'
else
    # A marketing image built for another origin serves noindex and staging canonicals on production.
    check "production robots.txt does not disallow the site" '[ "$STATUS" = 200 ] && ! grep -qx "Disallow: /" <(tr -d "\r" <"$BODY")'
    req https "$DOMAIN" /
    check "the home canonical is https://$DOMAIN" 'grep -qE "<link rel=\"canonical\" href=\"https://$DOMAIN/?\"" "$BODY"'
fi
req https "api.$DOMAIN" /api/v1/leads
check "the lead endpoint is refused on the public api host" '[ "$STATUS" = 404 ]'
req https "api.$DOMAIN" /api/v1/signup/otp
check "the signup endpoints are refused on the public api host" '[ "$STATUS" = 404 ]'
req https "www.$DOMAIN" /
check "www.$DOMAIN redirects to the apex" '[ "$STATUS" = 301 ] && grep -qi "^location: https://$DOMAIN/" "$HDRS"'
if [ "$SHOP_DOMAIN" != "$DOMAIN" ]; then
    req https "$SHOP_DOMAIN" /
    check "the shop apex redirects to the apex" '[ "$STATUS" = 301 ] && grep -qi "^location: https://$DOMAIN/" "$HDRS"'
fi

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
    check "on-demand TLS gate approves that shop's old admin host (it 308s)" '[ "$STATUS" = 200 ]'
    STATUS="$(gate "nosuchshop.admin.$DOMAIN")"
    log "  ask nosuchshop.admin.$DOMAIN → $STATUS"
    check "on-demand TLS gate refuses an unknown admin host" '[ "$STATUS" = 404 ]'
    for host in "api.$DOMAIN" "console.$DOMAIN" "dashboard.$DOMAIN" "admin.$DOMAIN" "mcp.$DOMAIN" "www.$DOMAIN" "media.$DOMAIN" "mail.$DOMAIN" \
        "staging.$SHOP_DOMAIN" "grafana.$SHOP_DOMAIN" "$DOMAIN" "$SHOP_DOMAIN"; do
        STATUS="$(gate "$host")"
        log "  ask $host → $STATUS"
        check "on-demand TLS gate refuses the platform host $host" '[ "$STATUS" = 404 ]'
    done
fi

# Mail: one message through the api's mailer (STARTTLS to the MTA, certificate pinned), and one
# straight into the MTA, each followed through the MTA log by bootstrap.sh mail-test. The rehearsal
# routes the test domain to a Mailpit "MX" (MAIL_TRANSPORT_MAP); the message must arrive there with
# a DKIM signature that verifies against the key the MTA publishes, the right From and HELO.
if [ -n "${SSH_CMD:-}" ] && [ -n "${MAIL_CATCHER_API:-}" ]; then
    MAIL_TO="${MAIL_TO:-rehearsal@example.test}"
    FROM_WANT="${MAIL_FROM_WANT:-no-reply@$DOMAIN}"
    HELO_WANT="${MAIL_HELO_WANT:-mail.$DOMAIN}"
    MAILDIR="$(mktemp -d)"
    $SSH_CMD "cd /srv/raayti/deploy && docker compose exec -T mail raayti-mail dkim-record" >"$MAILDIR/dkim.txt" 2>>"$LOG" || true
    log "  dkim record: $(cut -c1-48 "$MAILDIR/dkim.txt")…"
    check "MTA publishes a DKIM key record" 'grep -q "^v=DKIM1; k=rsa; p=" "$MAILDIR/dkim.txt"'
    for path in api direct; do
        flag=""
        [ "$path" = direct ] && flag="--direct"
        $SSH_CMD "/srv/raayti/deploy/bootstrap.sh mail-test --to $MAIL_TO $flag --wait 60 --json" >"$MAILDIR/$path.out" 2>>"$LOG" || true
        tail -n 1 "$MAILDIR/$path.out" >"$MAILDIR/$path.json"
        log "  mail-test ($path): $(python3 -c 'import json,sys; d=json.load(open(sys.argv[1])); print(d["status"], d["queue_id"], d["relay"], d["reason"][:90])' "$MAILDIR/$path.json" 2>/dev/null || head -c 300 "$MAILDIR/$path.out")"
        check "mail-test via $path: the MTA delivered it (status=sent)" 'python3 -c "import json,sys; sys.exit(json.load(open(sys.argv[1]))[\"status\"] != \"sent\")" "$MAILDIR/$path.json"'
        msgid="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["message_id"].strip("<>"))' "$MAILDIR/$path.json" 2>/dev/null || true)"
        raw="$MAILDIR/$path.eml"
        : >"$raw"
        for _ in 1 2 3 4 5; do
            id="$(curl -fsS "$MAIL_CATCHER_API/api/v1/messages?limit=50" 2>>"$LOG" | python3 -c 'import json,sys
want = sys.argv[1]
for m in json.load(sys.stdin).get("messages", []):
    if m.get("MessageID") == want:
        print(m["ID"]); break' "$msgid" 2>/dev/null || true)"
            if [ -n "$id" ]; then curl -fsS "$MAIL_CATCHER_API/api/v1/message/$id/raw" >"$raw" 2>>"$LOG" || true; break; fi
            sleep 2
        done
        check "mail ($path) arrived at the recipient's MX" '[ -s "$raw" ]'
        log "  $(node "$HERE/dkim-verify.mjs" "$raw" "$MAILDIR/dkim.txt" 2>&1 | tr '\n' ' ')"
        check "mail ($path) carries a DKIM-Signature that verifies against the published key" 'node "$HERE/dkim-verify.mjs" "$raw" "$MAILDIR/dkim.txt" >/dev/null 2>&1'
        check "mail ($path) is signed for the From domain with the configured selector" 'tr -d "\r\n\t " <"$raw" | grep -q "d=${FROM_WANT#*@};s=raayti;"'
        check "mail ($path) is From $FROM_WANT" 'grep -qiE "^From:.*<?$FROM_WANT>?" "$raw"'
        check "mail ($path) was handed over with HELO $HELO_WANT" 'grep -qE "^Received: from $HELO_WANT " "$raw"'
    done
    STATUS="$($SSH_CMD "cd /srv/raayti/deploy && docker compose exec -T web node -e \"require('net').connect(25,'mail').on('connect',()=>{console.log('open');process.exit(0)}).on('error',e=>{console.log(e.code);process.exit(0)})\"" 2>>"$LOG" || true)"
    log "  storefront → mail:25: $STATUS"
    check "the storefront container cannot reach the MTA (not on the mail network)" '[ "$STATUS" = ENOTFOUND ] || [ "$STATUS" = EAI_AGAIN ]'
    STATUS="$($SSH_CMD "ss -ltnH '( sport = :25 or sport = :587 or sport = :465 )' | wc -l" 2>>"$LOG" || echo x)"
    check "no SMTP port is published on the server" '[ "$STATUS" = 0 ]'
    rm -rf "$MAILDIR"
fi

log "smoke: $pass passed, $fail failed (log: $LOG)"
[ "$fail" = 0 ]
