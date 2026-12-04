#!/bin/sh
# shellcheck shell=sh
# Entrypoint of the send-only MTA (deploy/mail/Dockerfile). Configures Postfix + OpenDKIM from the
# environment on every start, so a changed .env applies with a plain container restart.
#
#   raayti-mail run              configure, then run syslogd + opendkim + postfix in the foreground
#   raayti-mail init             create the DKIM key and the TLS certificate if missing, then exit
#   raayti-mail dkim-record      the DKIM TXT value to publish (public key only)
#   raayti-mail health           healthcheck: postfix master + :25 listener, opendkim + its milter port
#   raayti-mail queue            queue summary (postqueue -p)
#   raayti-mail send-test <to>   one test message straight into Postfix (bypasses the api); prints
#                                the Message-ID to look for in the log
#
# Environment
#   MAIL_FROM_ADDRESS   required; its domain is the signing (DKIM d=) and envelope domain
#   MAIL_HOSTNAME       HELO / banner name, must match the server IP's PTR (default mail.<from domain>)
#   MAIL_DKIM_SELECTOR  default raayti
#   MAIL_SUBNET         the only clients allowed to send (the compose `mail` network), default 10.203.1.0/24
#   MAIL_RELAYHOST      optional smarthost, e.g. [smtp.provider.ir]:587 — then nothing goes direct
#   MAIL_RELAYHOST_USERNAME / MAIL_RELAYHOST_PASSWORD   its SASL login (TLS becomes mandatory)
#   MAIL_BOUNCE_ADDRESS bounces (DSNs to MAIL_FROM_ADDRESS) are redirected here; empty = discarded, logged
#   MAIL_TRANSPORT_MAP  optional routing overrides, comma-separated domain=transport:nexthop
#                       (the rehearsal points a test domain at a local catcher with it)
#
# Logs go to stdout (docker logs) as syslog lines: `<date> <host> mail.info postfix/smtp[pid]: QUEUEID:
# to=<…>, relay=…, status=sent|deferred|bounced (…)`. The DKIM private key never leaves the volume.
set -eu

STATE=/var/lib/raayti-mail
TLS_PUBLIC=/run/raayti/mail-tls

log() { printf 'raayti-mail: %s\n' "$*" >&2; }
die() { log "$*"; exit 1; }

lower() { printf '%s' "$1" | tr '[:upper:]' '[:lower:]'; }

load_env() {
    [ -n "${MAIL_FROM_ADDRESS:-}" ] || die "MAIL_FROM_ADDRESS is required"
    case "$MAIL_FROM_ADDRESS" in *@*.*) ;; *) die "MAIL_FROM_ADDRESS '$MAIL_FROM_ADDRESS' is not an address" ;; esac
    FROM="$(lower "$MAIL_FROM_ADDRESS")"
    DOMAIN="${FROM#*@}"
    HOST="$(lower "${MAIL_HOSTNAME:-mail.$DOMAIN}")"
    SELECTOR="$(lower "${MAIL_DKIM_SELECTOR:-raayti}")"
    SUBNET="${MAIL_SUBNET:-10.203.1.0/24}"
    KEY="$STATE/dkim/$SELECTOR.$DOMAIN.key"
}

ensure_keys() {
    install -d -m 0700 -o opendkim -g opendkim "$STATE/dkim"
    if [ ! -s "$KEY" ]; then
        log "generating the DKIM key for selector $SELECTOR, domain $DOMAIN (2048-bit RSA)"
        (umask 077 && openssl genrsa -out "$KEY.tmp" 2048 2>/dev/null)
        mv "$KEY.tmp" "$KEY"
    fi
    chown opendkim:opendkim "$KEY"
    chmod 0600 "$KEY"

    # Self-signed certificate for the api → mail STARTTLS hop. The api pins it (SMTP_TLS_CA_FILE) and
    # verifies the name `mail`, so the internal hop is encrypted and authenticated, not merely "TLS".
    install -d -m 0700 "$STATE/tls"
    install -d -m 0755 "$TLS_PUBLIC"
    if [ ! -s "$STATE/tls/key.pem" ] || [ ! -s "$TLS_PUBLIC/cert.pem" ]; then
        log "generating the internal STARTTLS certificate (CN=mail, 10 years)"
        (umask 077 && openssl req -x509 -newkey rsa:2048 -sha256 -days 3650 -nodes \
            -subj "/CN=mail" -addext "subjectAltName=DNS:mail" -addext "basicConstraints=critical,CA:TRUE" \
            -keyout "$STATE/tls/key.pem" -out "$STATE/tls/cert.pem" 2>/dev/null)
        install -m 0644 "$STATE/tls/cert.pem" "$TLS_PUBLIC/cert.pem"
    fi
}

dkim_record() {
    [ -s "$KEY" ] || die "no DKIM key yet for $SELECTOR.$DOMAIN (raayti-mail init)"
    printf 'v=DKIM1; k=rsa; p=%s\n' "$(openssl rsa -in "$KEY" -pubout -outform DER 2>/dev/null | openssl base64 -A)"
}

configure_opendkim() {
    install -d -m 0755 -o opendkim -g opendkim /run/opendkim
    cat >/etc/opendkim/opendkim.conf <<EOF
# Written by raayti-mail on every start.
Syslog                  yes
SyslogSuccess           yes
LogWhy                  yes
UMask                   007
Mode                    s
Socket                  inet:8891@127.0.0.1
PidFile                 /run/opendkim/opendkim.pid
UserID                  opendkim:opendkim
Canonicalization        relaxed/relaxed
SignatureAlgorithm      rsa-sha256
OversignHeaders         From
Domain                  $DOMAIN
Selector                $SELECTOR
KeyFile                 $KEY
InternalHosts           csl:127.0.0.1,$SUBNET
EOF
}

configure_postfix() {
    relay_tls="may"
    : >/etc/postfix/virtual
    : >/etc/postfix/transport
    : >/etc/postfix/sasl_passwd
    chmod 0600 /etc/postfix/sasl_passwd
    # Bounces come back to the envelope sender (MAIL_FROM_ADDRESS). This box has no mailboxes, so they
    # go to MAIL_BOUNCE_ADDRESS, or are discarded with a log line.
    if [ -n "${MAIL_BOUNCE_ADDRESS:-}" ]; then
        printf '%s %s\n' "$FROM" "$(lower "$MAIL_BOUNCE_ADDRESS")" >/etc/postfix/virtual
    else
        printf '%s discard:bounce discarded (MAIL_BOUNCE_ADDRESS is not set)\n' "$FROM" >/etc/postfix/transport
    fi
    if [ -n "${MAIL_TRANSPORT_MAP:-}" ]; then
        printf '%s\n' "$MAIL_TRANSPORT_MAP" | tr ',' '\n' | while IFS='=' read -r dom nexthop; do
            [ -n "$dom" ] && [ -n "$nexthop" ] && printf '%s %s\n' "$(lower "$dom")" "$nexthop" >>/etc/postfix/transport
        done
    fi
    if [ -n "${MAIL_RELAYHOST:-}" ] && [ -n "${MAIL_RELAYHOST_USERNAME:-}" ]; then
        printf '%s %s:%s\n' "$MAIL_RELAYHOST" "$MAIL_RELAYHOST_USERNAME" "${MAIL_RELAYHOST_PASSWORD:-}" >/etc/postfix/sasl_passwd
        relay_tls="encrypt"
    fi

    postconf -e \
        "compatibility_level = 3.6" \
        "myhostname = $HOST" \
        "mydomain = $DOMAIN" \
        "myorigin = $DOMAIN" \
        "mydestination =" \
        "local_recipient_maps =" \
        "local_transport = error:5.1.1 this server does not accept mail" \
        "relay_domains =" \
        "alias_maps =" \
        "alias_database =" \
        "inet_interfaces = all" \
        "inet_protocols = ipv4" \
        "mynetworks_style = host" \
        "mynetworks = 127.0.0.0/8 $SUBNET" \
        "smtpd_client_restrictions = permit_mynetworks, reject" \
        "smtpd_relay_restrictions = permit_mynetworks, reject" \
        "smtpd_recipient_restrictions = permit_mynetworks, reject" \
        "smtpd_banner = \$myhostname ESMTP" \
        "disable_vrfy_command = yes" \
        "smtpd_tls_security_level = may" \
        "smtpd_tls_cert_file = $STATE/tls/cert.pem" \
        "smtpd_tls_key_file = $STATE/tls/key.pem" \
        "smtpd_tls_loglevel = 0" \
        "smtp_tls_security_level = $relay_tls" \
        "smtp_tls_CAfile = /etc/ssl/certs/ca-certificates.crt" \
        "smtp_tls_loglevel = 1" \
        "smtp_helo_name = \$myhostname" \
        "smtp_address_preference = ipv4" \
        "relayhost = ${MAIL_RELAYHOST:-}" \
        "smtp_sasl_auth_enable = $([ -s /etc/postfix/sasl_passwd ] && echo yes || echo no)" \
        "smtp_sasl_password_maps = texthash:/etc/postfix/sasl_passwd" \
        "smtp_sasl_security_options = noanonymous" \
        "smtp_sasl_tls_security_options = noanonymous" \
        "virtual_alias_maps = texthash:/etc/postfix/virtual" \
        "transport_maps = texthash:/etc/postfix/transport" \
        "message_size_limit = 26214400" \
        "maximal_queue_lifetime = 2d" \
        "bounce_queue_lifetime = 1d" \
        "notify_classes =" \
        "biff = no" \
        "append_dot_mydomain = no" \
        "smtpd_milters = inet:127.0.0.1:8891" \
        "non_smtpd_milters = \$smtpd_milters" \
        "milter_default_action = tempfail" \
        "milter_protocol = 6" \
        "maillog_file ="
    # Containers have no syslog by default: busybox syslogd below writes to stdout.
    postfix set-permissions >/dev/null 2>&1 || true
    postfix check
}

cmd_run() {
    load_env
    ensure_keys
    configure_opendkim
    configure_postfix
    log "send-only MTA: helo $HOST, from domain $DOMAIN, dkim selector $SELECTOR, clients $SUBNET, $([ -n "${MAIL_RELAYHOST:-}" ] && echo "relay via $MAIL_RELAYHOST" || echo "direct delivery (MX)")"
    rm -f /run/opendkim/opendkim.pid /var/spool/postfix/pid/master.pid
    syslogd -n -S -O /dev/stdout &
    syslog_pid=$!
    sleep 0.3
    opendkim -f -x /etc/opendkim/opendkim.conf &
    dkim_pid=$!
    postfix start-fg &
    postfix_pid=$!
    trap 'postfix stop >/dev/null 2>&1; kill "$dkim_pid" "$syslog_pid" 2>/dev/null; exit 0' TERM INT
    # Any of the three dying ends the container; the restart policy brings it back.
    while kill -0 "$postfix_pid" 2>/dev/null && kill -0 "$dkim_pid" 2>/dev/null && kill -0 "$syslog_pid" 2>/dev/null; do
        sleep 5
    done
    log "a process exited (postfix $postfix_pid, opendkim $dkim_pid, syslogd $syslog_pid) — stopping"
    postfix stop >/dev/null 2>&1 || true
    kill "$dkim_pid" "$syslog_pid" 2>/dev/null || true
    exit 1
}

cmd_health() {
    postfix status >/dev/null 2>&1 || die "postfix master is not running"
    pgrep -x opendkim >/dev/null || die "opendkim is not running"
    nc -z -w 3 127.0.0.1 8891 || die "opendkim is not listening on 8891"
    # A listening socket, not a test connection: a probe every 30 s would fill the log.
    netstat -ltn 2>/dev/null | grep -q '0.0.0.0:25 ' || die "postfix is not listening on :25"
}

cmd_send_test() {
    to="${1:-}"
    [ -n "$to" ] || die "usage: raayti-mail send-test <address>"
    load_env
    id="raayti-mail-test.$(date +%s).$$@$DOMAIN"
    sendmail -f "$FROM" -t <<EOF
From: Raayti mail test <$FROM>
To: <$to>
Subject: Raayti mail test (direct through the MTA)
Message-ID: <$id>
Date: $(date -R)
MIME-Version: 1.0
Content-Type: text/plain; charset=utf-8

This message was sent straight into the server's MTA by raayti-mail send-test.
If it is in the inbox (not spam), PTR, SPF, DKIM and DMARC are working.
EOF
    printf 'message_id=<%s>\n' "$id"
}


case "${1:-run}" in
    run) cmd_run ;;
    init) load_env; ensure_keys; log "DKIM key and TLS certificate ready" ;;
    dkim-record) load_env; dkim_record ;;
    health) cmd_health ;;
    queue) postqueue -p ;;
    send-test) shift; cmd_send_test "$@" ;;
    *) exec "$@" ;;
esac
