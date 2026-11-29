# syntax=docker/dockerfile:1.7
#
# Platform console / control plane (Next.js standalone). Build from the REPO ROOT:
#
#   docker build -f apps/platform/Dockerfile \
#     --build-arg NEXT_PUBLIC_API_BASE_URL=https://api.example.ir \
#     -t calibra-platform .
#
# NEXT_PUBLIC_* values are inlined into the bundle at BUILD time (server and client code alike), so
# each environment needs its own image — setting them at `docker run` has no effect.
#
# Iran-friendly knobs: NODE_IMAGE (in-country registry mirror) and NPM_REGISTRY (reachable npm mirror).

ARG NODE_IMAGE=node:24.14.0-alpine

FROM ${NODE_IMAGE} AS base
ARG NPM_REGISTRY=https://registry.npmjs.org/
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    COREPACK_NPM_REGISTRY=${NPM_REGISTRY} \
    npm_config_registry=${NPM_REGISTRY} \
    TURBO_TELEMETRY_DISABLED=1 \
    NEXT_TELEMETRY_DISABLED=1
RUN apk add --no-cache libc6-compat \
    && corepack enable \
    && corepack prepare pnpm@10.32.1 --activate
WORKDIR /repo

# Prune to the console's workspace closure (platform + sdk + shared + panel-kit + tsconfig presets).
FROM base AS pruner
COPY . .
RUN pnpm dlx turbo@2.10.12 prune @calibra/platform --docker

FROM base AS builder
COPY --from=pruner /repo/out/json/ ./
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm config set store-dir /pnpm/store \
    && pnpm install --frozen-lockfile
COPY --from=pruner /repo/out/full/ ./
ARG NEXT_PUBLIC_API_BASE_URL
ARG NEXT_PUBLIC_DEFAULT_LOCALE=fa
ARG NEXT_PUBLIC_GRAFANA_BASE
ARG NEXT_PUBLIC_GRAFANA_TENANT_DASHBOARD_UID
ENV NEXT_PUBLIC_API_BASE_URL=${NEXT_PUBLIC_API_BASE_URL} \
    NEXT_PUBLIC_DEFAULT_LOCALE=${NEXT_PUBLIC_DEFAULT_LOCALE} \
    NEXT_PUBLIC_GRAFANA_BASE=${NEXT_PUBLIC_GRAFANA_BASE} \
    NEXT_PUBLIC_GRAFANA_TENANT_DASHBOARD_UID=${NEXT_PUBLIC_GRAFANA_TENANT_DASHBOARD_UID}
RUN pnpm turbo run build --filter=@calibra/platform \
    && mkdir -p apps/platform/public

FROM ${NODE_IMAGE} AS runner
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3002 \
    HOSTNAME=0.0.0.0
RUN apk add --no-cache tini \
    && addgroup -S -g 1001 nodejs \
    && adduser -S -u 1001 -G nodejs nextjs
COPY --from=builder --chown=nextjs:nodejs /repo/apps/platform/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /repo/apps/platform/.next/static ./apps/platform/.next/static
COPY --from=builder --chown=nextjs:nodejs /repo/apps/platform/public ./apps/platform/public
USER nextjs
EXPOSE 3002
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 \
    CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3002)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "apps/platform/server.js"]
