# syntax=docker/dockerfile:1.7
#
# Caddy with one caddy-dns provider module baked in, for CADDY_TLS_MODE=dns (wildcard certificates
# over ACME DNS-01). Build where the Go module proxy is reachable (CI, not the VPS) and push to
# your registry:
#
#   docker build -f deploy/caddy/Dockerfile \
#     --build-arg CADDY_DNS_MODULE=github.com/caddy-dns/acmedns \
#     -t <registry>/calibra-caddy:<tag> deploy/caddy
#
# Pick the module for wherever the zone's DNS is hosted (RUNBOOK.md §TLS). With no module the result
# is plain Caddy — enough for CADDY_TLS_MODE=files or internal.

ARG CADDY_VERSION=2.10

FROM caddy:${CADDY_VERSION}-builder AS builder
ARG CADDY_DNS_MODULE=
RUN if [ -n "$CADDY_DNS_MODULE" ]; then xcaddy build --with "$CADDY_DNS_MODULE"; else xcaddy build; fi

FROM caddy:${CADDY_VERSION}-alpine
COPY --from=builder /usr/bin/caddy /usr/bin/caddy
COPY Caddyfile /etc/caddy/Caddyfile
