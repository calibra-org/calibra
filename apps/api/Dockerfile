# syntax=docker/dockerfile:1.7
#
# AdonisJS API image. Build from the REPO ROOT (the context needs the workspace):
#
#   docker build -f apps/api/Dockerfile -t raayti-api .
#
# One image, two roles — pick with the command:
#   api     node bin/server.js                                      (default CMD)
#   worker  node ace queue:work --queue=default,imports,exports,messages     (also registers the cron schedules)
#   ace     node ace <command>                                      (migrations, seeders, cart:purge, …)
#
# `--target worker` builds the same layers with the worker CMD baked in, for platforms that cannot
# override the command.
#
# Iran-friendly knobs: NODE_IMAGE points the base image at an in-country mirror
# (e.g. docker.arvancloud.ir/library/node:26.3.0-alpine) and NPM_REGISTRY at a reachable npm mirror.

ARG NODE_IMAGE=node:26.3.0-alpine

FROM ${NODE_IMAGE} AS base
ARG NPM_REGISTRY=https://registry.npmjs.org/
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    npm_config_registry=${NPM_REGISTRY} \
    TURBO_TELEMETRY_DISABLED=1
# Node 25+ no longer bundles corepack, so pnpm comes from npm (which honours npm_config_registry).
RUN apk add --no-cache libc6-compat \
    && npm install -g pnpm@10.32.1 \
    && npm cache clean --force
WORKDIR /repo

# Prune the monorepo to the api's dependency closure so unrelated workspaces never bust the cache.
FROM base AS pruner
COPY . .
RUN pnpm dlx turbo@2.10.12 prune @raayti/api --docker

FROM base AS builder
COPY --from=pruner /repo/out/json/ ./
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm config set store-dir /pnpm/store \
    && pnpm install --frozen-lockfile
COPY --from=pruner /repo/out/full/ ./
# Workspace packages the api imports at runtime from their built `dist/` (e.g. @raayti/composer)
# must be built first: neither the install nor the api's own build compiles them.
RUN pnpm --filter "@raayti/api^..." run build \
    && pnpm --filter @raayti/api run build
# `pnpm deploy` resolves a flat, production-only node_modules for the api; only that tree is kept —
# the runtime is the compiled `build/` output plus the non-TS assets `node ace build` does not copy
# (no adonisrc metaFiles): the i18n catalogs, the demo banners' Vazirmatn font, the sample
# products of new shops and the Iran region
# datasets read at runtime by iran_county_resolver and the system region seeders. Dev-only seed
# images stay out.
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm --filter @raayti/api deploy --prod --legacy /tmp/api-deploy \
    && mkdir -p /prod/api/resources \
    && cp -r apps/api/build/. /prod/api/ \
    && mv /tmp/api-deploy/node_modules /prod/api/node_modules \
    && rm -rf /prod/api/resources/lang \
    && cp -r apps/api/resources/lang /prod/api/resources/lang \
    && cp -r apps/api/resources/fonts /prod/api/resources/fonts \
    && cp -r apps/api/resources/samples /prod/api/resources/samples \
    && mkdir -p /prod/api/database \
    && cp -r apps/api/database/data /prod/api/database/data \
    && mkdir -p /prod/api/storage/imports /prod/api/storage/exports /prod/api/tmp

FROM ${NODE_IMAGE} AS api
WORKDIR /app
# Git sha of the build (images workflow passes it); shown in the console's Infrastructure → App panel.
ARG RAAYTI_VERSION=dev
ENV RAAYTI_VERSION=${RAAYTI_VERSION} \
    NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3333 \
    TZ=UTC
RUN apk add --no-cache tini \
    && addgroup -S -g 1001 nodejs \
    && adduser -S -u 1001 -G nodejs adonis
COPY --from=builder --chown=adonis:nodejs /prod/api ./
USER adonis
# `storage/` holds import/export files. Mount ONE volume here and share it with the worker.
VOLUME ["/app/storage"]
EXPOSE 3333
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=3 \
    CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3333)+'/health/live').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "bin/server.js"]

FROM api AS worker
# The worker has no HTTP port; liveness is the process itself (compose restarts it on exit).
HEALTHCHECK NONE
CMD ["node", "ace", "queue:work", "--queue=default,imports,exports,messages"]

# Default target: the HTTP API.
FROM api
