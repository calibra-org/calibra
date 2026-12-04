# Send-only MTA for the stack (compose service `mail`, RUNBOOK.md §Email): Postfix + OpenDKIM on
# Alpine. It relays mail from the containers on the internal `mail` network and accepts nothing from
# anywhere else; it has no mailboxes. Built on the server by deploy.sh / bootstrap.sh (no registry).
# APK_MIRROR swaps the Alpine package mirror (e.g. https://mirror.arvancloud.ir/alpine from Iran).
ARG ALPINE_IMAGE=alpine:3.22
FROM ${ALPINE_IMAGE}

ARG APK_MIRROR=
RUN set -eu; \
    if [ -n "$APK_MIRROR" ]; then sed -i -E "s#^https?://[^ ]*/alpine#${APK_MIRROR%/}#" /etc/apk/repositories; fi; \
    apk add --no-cache postfix opendkim opendkim-utils cyrus-sasl cyrus-sasl-login ca-certificates openssl; \
    rm -f /etc/postfix/aliases.lmdb /etc/postfix/aliases.db

COPY raayti-mail.sh /usr/local/bin/raayti-mail
RUN chmod 0755 /usr/local/bin/raayti-mail

# Queue (kept across restarts so deferred mail is retried), DKIM key + TLS key, public TLS cert.
VOLUME ["/var/spool/postfix", "/var/lib/raayti-mail", "/run/raayti/mail-tls"]

HEALTHCHECK --interval=30s --timeout=10s --start-period=20s --retries=3 CMD ["raayti-mail", "health"]
ENTRYPOINT ["raayti-mail"]
CMD ["run"]
