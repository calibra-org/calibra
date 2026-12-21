# syntax=docker/dockerfile:1.7
#
# Shop admin panel (Next.js standalone). Build from the REPO ROOT:
#
#   docker build -f apps/admin/Dockerfile \
#     --build-arg NEXT_PUBLIC_API_BASE_URL=https://api.example.ir \
#     --build-arg NEXT_PUBLIC_ADMIN_ROOT=admin.example.ir \
#     --build-arg NEXT_PUBLIC_CONSOLE_URL=https://console.example.ir \
#     -t raayti-admin .
#
# NEXT_PUBLIC_* values are inlined into the bundle at BUILD time (server and client code alike), so
# each environment needs its own image — setting them at `docker run` has no effect.
#
# Iran-friendly knobs: NODE_IMAGE (in-country registry mirror) and NPM_REGISTRY (reachable npm mirror).

ARG NODE_IMAGE=node:26.3.0-alpine

FROM ${NODE_IMAGE} AS base
ARG NPM_REGISTRY=https://registry.npmjs.org/
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    npm_config_registry=${NPM_REGISTRY} \
    TURBO_TELEMETRY_DISABLED=1 \
    NEXT_TELEMETRY_DISABLED=1
# Node 25+ no longer bundles corepack, so pnpm comes from npm (which honours npm_config_registry).
RUN apk add --no-cache libc6-compat \
    && npm install -g pnpm@10.32.1 \
    && npm cache clean --force
WORKDIR /repo

# Prune to the admin's workspace closure (admin + sdk + shared + panel-kit + links + composer + invoicing + tsconfig presets).
FROM base AS pruner
COPY . .
RUN pnpm dlx turbo@2.10.12 prune @raayti/admin --docker

FROM base AS builder
COPY --from=pruner /repo/out/json/ ./
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm config set store-dir /pnpm/store \
    && pnpm install --frozen-lockfile
COPY --from=pruner /repo/out/full/ ./
ARG NEXT_PUBLIC_API_BASE_URL
ARG NEXT_PUBLIC_DEFAULT_LOCALE=fa
ARG NEXT_PUBLIC_ADMIN_ROOT
ARG NEXT_PUBLIC_CONSOLE_URL
ARG NEXT_PUBLIC_STOREFRONT_URL
ARG NEXT_PUBLIC_WEB_BASE_URL
ENV NEXT_PUBLIC_API_BASE_URL=${NEXT_PUBLIC_API_BASE_URL} \
    NEXT_PUBLIC_DEFAULT_LOCALE=${NEXT_PUBLIC_DEFAULT_LOCALE} \
    NEXT_PUBLIC_ADMIN_ROOT=${NEXT_PUBLIC_ADMIN_ROOT} \
    NEXT_PUBLIC_CONSOLE_URL=${NEXT_PUBLIC_CONSOLE_URL} \
    NEXT_PUBLIC_STOREFRONT_URL=${NEXT_PUBLIC_STOREFRONT_URL} \
    NEXT_PUBLIC_WEB_BASE_URL=${NEXT_PUBLIC_WEB_BASE_URL}
RUN pnpm turbo run build --filter=@raayti/admin \
    && mkdir -p apps/admin/public

FROM ${NODE_IMAGE} AS runner
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3001 \
    HOSTNAME=0.0.0.0
RUN apk add --no-cache tini \
    && addgroup -S -g 1001 nodejs \
    && adduser -S -u 1001 -G nodejs nextjs
COPY --from=builder --chown=nextjs:nodejs /repo/apps/admin/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /repo/apps/admin/.next/static ./apps/admin/.next/static
COPY --from=builder --chown=nextjs:nodejs /repo/apps/admin/public ./apps/admin/public
USER nextjs
EXPOSE 3001
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 \
    CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3001)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "apps/admin/server.js"]
