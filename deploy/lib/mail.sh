# shellcheck shell=bash disable=SC2034
# Deliverability checks for the on-box send-only MTA (compose service `mail`, RUNBOOK.md §Email):
# the DNS records a receiver looks at (A + PTR of the HELO name, SPF, DKIM, DMARC), checked against
# public resolvers, and the MTA's queue outcome for one message. Sourced by bootstrap.sh and
# diagnose.sh. Needs lib/common.sh; `dig` (bind9-dnsutils) for the DNS checks.
#
#   mail_settings <env-file>          sets MAIL_FROM, MAIL_DOMAIN, MAIL_HOST, MAIL_SELECTOR, MAIL_RELAY, MAIL_RUA, MAIL_SMTP_HOST
#   mail_records <ip> <dkim-record>   expected records, one per line: KIND<TAB>TYPE<TAB>NAME<TAB>VALUE
#                                     (SPF merged into the domain's current record, DMARC kept if present)
#   mail_spf_merge <record> <mech>    an SPF record with one more mechanism (other senders kept)
#   mail_check_records <ip> <dkim>    MAIL_CHECK_ROWS: KIND<TAB>STATUS<TAB>TYPE<TAB>NAME<TAB>EXPECTED<TAB>FOUND
#   mail_outcome <message-id> <wait>  follows one message through the MTA log (MAIL_OUTCOME_* vars)

MAIL_DNS_SERVERS="${MAIL_DNS_SERVERS:-1.1.1.1 8.8.8.8}"
MAIL_CHECK_ROWS=()

mail_settings() {
    local env="$1"
    MAIL_FROM="$(env_get "$env" MAIL_FROM_ADDRESS | tr '[:upper:]' '[:lower:]')"
    MAIL_DOMAIN="${MAIL_FROM#*@}"
    MAIL_HOST="$(env_get "$env" MAIL_HOSTNAME | tr '[:upper:]' '[:lower:]')"
    [ -n "$MAIL_HOST" ] || MAIL_HOST="mail.$(env_get "$env" RAAYTI_DOMAIN)"
    MAIL_SELECTOR="$(env_get "$env" MAIL_DKIM_SELECTOR | tr '[:upper:]' '[:lower:]')"
    MAIL_SELECTOR="${MAIL_SELECTOR:-raayti}"
    MAIL_RELAY="$(env_get "$env" MAIL_RELAYHOST)"
    MAIL_RUA="$(env_get "$env" MAIL_DMARC_RUA)"
    [ -n "$MAIL_RUA" ] || MAIL_RUA="$(env_get "$env" ACME_EMAIL)"
    MAIL_SMTP_HOST="$(env_get "$env" SMTP_HOST)"
    MAIL_SMTP_HOST="${MAIL_SMTP_HOST:-mail}"
}

# mail_dig <type> <name> [server]: answers, one per line; TXT strings joined and unquoted.
mail_dig() {
    local type="$1" name="$2" server="${3:-${MAIL_DNS_SERVERS%% *}}"
    command -v dig >/dev/null || return 0
    if [ "$type" = TXT ]; then
        dig +short +time=3 +tries=2 "@$server" TXT "$name" 2>/dev/null | grep -v '^;' | sed -E 's/" "//g; s/^"//; s/"$//' || true
    elif [ "$type" = PTR ]; then
        dig +short +time=3 +tries=2 "@$server" -x "$name" 2>/dev/null | grep -v '^;' | sed 's/\.$//' | tr '[:upper:]' '[:lower:]' || true
    else
        dig +short +time=3 +tries=2 "@$server" "$type" "$name" 2>/dev/null | grep -v '^;' | grep -E '^[0-9.]+$' || true
    fi
}

# Relay host without brackets / port, e.g. [smtp.example.ir]:587 → smtp.example.ir
_mail_relay_name() { local r="${MAIL_RELAY#[}"; r="${r%%]*}"; printf '%s' "${r%%:*}"; }

# mail_spf_merge <existing-record> <mechanism>: the existing SPF record with <mechanism> added, so the
# stack's mail coexists with every other sender of the domain (a company mailbox provider on the
# shared apex, a newsletter tool). A domain may publish only ONE v=spf1 record: two make receivers
# fail SPF for every sender. The mechanism goes before the record's `all` / `redirect=` term (or at
# the end); a record that already lists it is returned unchanged; no record → a fresh `-all` one.
mail_spf_merge() {
    local existing="$1" mech="$2" term out="" placed=0
    if [ -z "$existing" ]; then
        printf 'v=spf1 %s -all' "$mech"
        return 0
    fi
    for term in $existing; do
        [ "$term" = "$mech" ] && { printf '%s' "$existing"; return 0; }
    done
    for term in $existing; do
        if [ $placed = 0 ] && [[ "$term" =~ ^[-~?+]?all$ || "$term" == redirect=* ]]; then
            out+=" $mech"
            placed=1
        fi
        out+=" $term"
    done
    [ $placed = 1 ] || out+=" $mech"
    printf '%s' "${out# }"
}

# The SPF record already published at <name> (the first resolver that answers), if exactly one.
_mail_spf_current() {
    local spf
    spf="$(_mail_found spf TXT "$1" | tr '|' '\n' | grep -i '^v=spf1' || true)"
    [ "$(printf '%s\n' "$spf" | grep -c .)" = 1 ] && printf '%s' "$spf"
    return 0
}

mail_records() {
    local ip="$1" dkim="$2" spf_now dmarc_now
    # Keep what the domain already publishes (other senders, the owner's own DMARC policy): the
    # suggested SPF is the current record plus this server, DMARC is suggested only when missing.
    spf_now="$(_mail_spf_current "$MAIL_DOMAIN")"
    dmarc_now="$(_mail_found dmarc TXT "_dmarc.$MAIL_DOMAIN" | tr '|' '\n' | grep '^v=DMARC1' | head -1 || true)"
    if [ -z "$MAIL_RELAY" ]; then
        printf 'a\tA\t%s\t%s\n' "$MAIL_HOST" "$ip"
        printf 'ptr\tPTR\t%s\t%s\n' "$ip" "$MAIL_HOST"
        printf 'spf\tTXT\t%s\t%s\n' "$MAIL_DOMAIN" "$(mail_spf_merge "$spf_now" "ip4:$ip")"
        printf 'helo-spf\tTXT\t%s\t%s\n' "$MAIL_HOST" "v=spf1 a -all"
    else
        printf 'spf\tTXT\t%s\t%s\n' "$MAIL_DOMAIN" "$(mail_spf_merge "$spf_now" "include:<the SPF include $(_mail_relay_name) documents>")"
    fi
    printf 'dkim\tTXT\t%s\t%s\n' "$MAIL_SELECTOR._domainkey.$MAIL_DOMAIN" "${dkim:-<run the mail step once the mail service is up>}"
    printf 'dmarc\tTXT\t%s\t%s\n' "_dmarc.$MAIL_DOMAIN" "${dmarc_now:-v=DMARC1; p=quarantine; adkim=r; aspf=r${MAIL_RUA:+; rua=mailto:$MAIL_RUA}}"
}

# _mail_found <kind> <type> <name>: what the first resolver that answers has, '|'-joined.
_mail_found() {
    local type="$2" name="$3" s out=""
    for s in $MAIL_DNS_SERVERS; do
        out="$(mail_dig "$type" "$name" "$s" | tr '\n' '|' | sed 's/|$//')"
        [ -n "$out" ] && break
    done
    printf '%s' "$out"
}

# One verdict per expected record: ok | missing | wrong (+ what was found). For SPF only records
# starting v=spf1 count (two of them is itself an error); DKIM compares the key; DMARC only needs a
# policy, so a stricter one the operator chose later (p=reject) stays ok.
mail_check_records() {
    local ip="$1" dkim="$2" kind type name want found status spf
    MAIL_CHECK_ROWS=()
    while IFS=$'\t' read -r kind type name want; do
        found="$(_mail_found "$kind" "$type" "$name")"
        status=missing
        case "$kind" in
            a) [ -n "$found" ] && { [[ "|$found|" == *"|$ip|"* ]] && status=ok || status=wrong; } ;;
            ptr) [ -n "$found" ] && { [[ "|$found|" == *"|$MAIL_HOST|"* ]] && status=ok || status=wrong; } ;;
            spf | helo-spf)
                spf="$(printf '%s' "$found" | tr '|' '\n' | grep -i '^v=spf1' || true)"
                found="$spf"
                if [ -z "$spf" ]; then
                    status=missing
                elif [ "$(printf '%s\n' "$spf" | wc -l)" -gt 1 ]; then
                    status=wrong found="two SPF records (receivers treat that as an error): $(printf '%s' "$spf" | tr '\n' '|')"
                elif [ "$kind" = helo-spf ]; then
                    status=ok
                elif [ -n "$MAIL_RELAY" ]; then
                    [[ "$spf" == *include:* || "$spf" == *ip4:* || "$spf" == *" a"* ]] && status=ok || status=wrong
                else
                    [[ " $spf " == *" ip4:$ip "* || " $spf " == *" ip4:$ip/32 "* ]] && status=ok || status=wrong
                fi
                ;;
            dkim)
                if [ -n "$found" ]; then
                    local p_found p_want
                    p_found="$(printf '%s' "$found" | tr -d ' ' | grep -o 'p=[A-Za-z0-9+/=]*' | head -1)"
                    p_want="$(printf '%s' "$want" | tr -d ' ' | grep -o 'p=[A-Za-z0-9+/=]*' | head -1)"
                    if [ -n "$p_want" ] && [ "$p_found" = "$p_want" ]; then status=ok; else status=wrong; fi
                fi
                ;;
            dmarc) [ -n "$found" ] && { [[ "$found" == v=DMARC1* ]] && status=ok || status=wrong; } ;;
        esac
        MAIL_CHECK_ROWS+=("$kind"$'\t'"$status"$'\t'"$type"$'\t'"$name"$'\t'"$want"$'\t'"${found:-}")
    done < <(mail_records "$ip" "$dkim")
}

mail_check_print() {
    local row kind status type name want found
    for row in "${MAIL_CHECK_ROWS[@]}"; do
        IFS=$'\t' read -r kind status type name want found <<<"$row"
        printf '%-8s %-7s %-4s %-45s %s\n' "$kind" "$status" "$type" "$name" "${found:+found: ${found:0:120}}"
    done
}

mail_check_json() {
    local row kind status type name want found first=1
    printf '['
    for row in "${MAIL_CHECK_ROWS[@]}"; do
        IFS=$'\t' read -r kind status type name want found <<<"$row"
        [ $first = 1 ] || printf ','
        first=0
        printf '{"kind":%s,"status":%s,"type":%s,"name":%s,"expected":%s,"found":%s}' "$(json_str "$kind")" \
            "$(json_str "$status")" "$(json_str "$type")" "$(json_str "$name")" "$(json_str "$want")" "$(json_str "$found")"
    done
    printf ']'
}

# mail_outcome <compose-fn> <message-id> <wait-s> <since>: follows one message through the MTA log.
# Sets MAIL_OUTCOME_QUEUE_ID, MAIL_OUTCOME_STATUS (sent | deferred | bounced | expired | queued |
# not-found), MAIL_OUTCOME_RELAY, MAIL_OUTCOME_DSN, MAIL_OUTCOME_REASON and MAIL_OUTCOME_LINES.
# The first delivery attempt decides: a deferral is not final for Postfix (it retries for 2 days),
# but its reason names the cause (port 25 blocked, greylisting, a block list), so it is reported.
mail_outcome() {
    local compose_fn="$1" id="$2" wait="$3" since="$4" deadline logs line qid=""
    id="${id#<}"
    id="${id%>}"
    deadline=$(($(date +%s) + wait))
    MAIL_OUTCOME_QUEUE_ID="" MAIL_OUTCOME_STATUS="not-found" MAIL_OUTCOME_RELAY="" MAIL_OUTCOME_DSN="" MAIL_OUTCOME_REASON="" MAIL_OUTCOME_LINES=""
    while :; do
        logs="$("$compose_fn" logs --no-color --no-log-prefix --since "$since" mail 2>/dev/null || true)"
        if [ -z "$qid" ]; then
            qid="$(printf '%s\n' "$logs" | grep -F "message-id=<$id>" | sed -nE 's/.*: ([0-9A-F]{6,}): message-id=.*/\1/p' | head -1 || true)"
            [ -n "$qid" ] && MAIL_OUTCOME_QUEUE_ID="$qid" MAIL_OUTCOME_STATUS=queued
        fi
        if [ -n "$qid" ]; then
            MAIL_OUTCOME_LINES="$(printf '%s\n' "$logs" | grep -F " $qid: " || true)"
            line="$(printf '%s\n' "$MAIL_OUTCOME_LINES" | grep -E ' status=(sent|bounced|deferred|expired)' | tail -1 || true)"
            if [ -n "$line" ]; then
                MAIL_OUTCOME_STATUS="$(sed -nE 's/.* status=([a-z]+).*/\1/p' <<<"$line")"
                MAIL_OUTCOME_RELAY="$(sed -nE 's/.* relay=([^,]+),.*/\1/p' <<<"$line")"
                MAIL_OUTCOME_DSN="$(sed -nE 's/.* dsn=([0-9.]+),.*/\1/p' <<<"$line")"
                MAIL_OUTCOME_REASON="$(sed -nE 's/.* status=[a-z]+ \((.*)\)$/\1/p' <<<"$line")"
                return 0
            fi
        fi
        [ "$(date +%s)" -ge "$deadline" ] && return 0
        sleep 3
    done
}
