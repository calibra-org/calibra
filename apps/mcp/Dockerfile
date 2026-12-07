# syntax=docker/dockerfile:1.7
#
# Raayti MCP server (`docs/mcp.md` §2.2). Build from the REPO ROOT:
#
#   docker build -f apps/mcp/Dockerfile -t raayti-mcp .
#
# Stateless: no database, no volume. Configuration is runtime env only (MCP_PUBLIC_URL,
# MCP_API_BASE_URL, MCP_SERVICE_SECRET, MCP_REQUEST_STATE_KEY, MCP_ADMIN_ORIGIN, …; see src/env.ts).
#
# Iran-friendly knobs: NODE_IMAGE (in-country registry mirror) and NPM_REGISTRY (reachable npm mirror).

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

# Prune to the server's workspace closure (mcp + sdk + links + shared + tsconfig presets).
FROM base AS pruner
COPY . .
RUN pnpm dlx turbo@2.10.12 prune @raayti/mcp --docker

FROM base AS builder
COPY --from=pruner /repo/out/json/ ./
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm config set store-dir /pnpm/store \
    && pnpm install --frozen-lockfile
COPY --from=pruner /repo/out/full/ ./
# The bundle inlines the workspace packages (some resolve to their built `dist/`), so they build first.
RUN pnpm --filter "@raayti/mcp^..." run build \
    && pnpm --filter @raayti/mcp run build
# Only the externals of the bundle are needed at runtime (the MCP SDK and zod): `pnpm deploy`
# resolves a flat, production-only node_modules for them.
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm --filter @raayti/mcp deploy --prod --legacy /tmp/mcp-deploy \
    && mkdir -p /prod/mcp \
    && cp -r apps/mcp/dist /prod/mcp/dist \
    && cp apps/mcp/package.json /prod/mcp/package.json \
    && mv /tmp/mcp-deploy/node_modules /prod/mcp/node_modules

FROM ${NODE_IMAGE} AS runner
WORKDIR /app
ARG RAAYTI_VERSION=dev
ENV RAAYTI_VERSION=${RAAYTI_VERSION} \
    NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3004 \
    TZ=UTC
RUN apk add --no-cache tini \
    && addgroup -S -g 1001 nodejs \
    && adduser -S -u 1001 -G nodejs mcp
COPY --from=builder --chown=mcp:nodejs /prod/mcp ./
USER mcp
EXPOSE 3004
HEALTHCHECK --interval=15s --timeout=5s --start-period=10s --retries=3 \
    CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3004)+'/health/live').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "--enable-source-maps", "dist/server.mjs"]
