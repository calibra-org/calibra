# syntax=docker/dockerfile:1.7
#
# Storefront (Next.js standalone). Deliberately generic: it assumes only `output: "standalone"` and
# a `build` script, so it survives the storefront being rebuilt from scratch. Build from the REPO ROOT:
#
#   docker build -f apps/web/Dockerfile \
#     --build-arg NEXT_PUBLIC_API_BASE_URL=https://api.example.ir \
#     --build-arg NEXT_PUBLIC_SHOPS_ROOT=example.com \
#     --build-arg NEXT_PUBLIC_MEDIA_URL=https://media.example.ir/raayti-media \
#     -t raayti-web .
#
# NEXT_PUBLIC_* values are inlined at BUILD time; each environment needs its own image. At runtime the
# server may set API_BASE_URL (e.g. an internal service URL) to override NEXT_PUBLIC_API_BASE_URL for
# its own server-side API calls.
#
# Health: the probe treats any non-5xx answer on HEALTHCHECK_PATH as alive, so it works whether or
# not the app defines a dedicated route there.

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

FROM base AS pruner
COPY . .
RUN pnpm dlx turbo@2.10.12 prune @raayti/web --docker

FROM base AS builder
COPY --from=pruner /repo/out/json/ ./
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm config set store-dir /pnpm/store \
    && pnpm install --frozen-lockfile
COPY --from=pruner /repo/out/full/ ./
ARG NEXT_PUBLIC_API_BASE_URL
ARG NEXT_PUBLIC_DEFAULT_LOCALE=fa
ARG NEXT_PUBLIC_SITE_URL
ARG NEXT_PUBLIC_SHOPS_ROOT
# Public bucket/CDN origin product images are served from (MEDIA_PUBLIC_URL on the api); next/image only optimizes listed hosts.
ARG NEXT_PUBLIC_MEDIA_URL
# The image tag (git sha): Next's deploymentId, so a browser holding the previous build's chunks
# does a hard navigation instead of a broken client transition during a rolling deploy.
ARG RAAYTI_TAG
ENV NEXT_PUBLIC_API_BASE_URL=${NEXT_PUBLIC_API_BASE_URL} \
    NEXT_PUBLIC_DEFAULT_LOCALE=${NEXT_PUBLIC_DEFAULT_LOCALE} \
    NEXT_PUBLIC_SITE_URL=${NEXT_PUBLIC_SITE_URL} \
    NEXT_PUBLIC_SHOPS_ROOT=${NEXT_PUBLIC_SHOPS_ROOT} \
    NEXT_PUBLIC_MEDIA_URL=${NEXT_PUBLIC_MEDIA_URL} \
    RAAYTI_TAG=${RAAYTI_TAG}
RUN pnpm turbo run build --filter=@raayti/web \
    && mkdir -p apps/web/public

FROM ${NODE_IMAGE} AS runner
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    HEALTHCHECK_PATH=/api/health
RUN apk add --no-cache tini \
    && addgroup -S -g 1001 nodejs \
    && adduser -S -u 1001 -G nodejs nextjs
COPY --from=builder --chown=nextjs:nodejs /repo/apps/web/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /repo/apps/web/.next/static ./apps/web/.next/static
COPY --from=builder --chown=nextjs:nodejs /repo/apps/web/public ./apps/web/public
# Optimized images are written here; compose mounts the `web_next_cache` volume on it, which takes
# this directory's owner on first use.
RUN mkdir -p apps/web/.next/cache && chown nextjs:nodejs apps/web/.next/cache
USER nextjs
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 \
    CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+process.env.HEALTHCHECK_PATH,{redirect:'manual'}).then(r=>process.exit(r.status<500?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "apps/web/server.js"]
