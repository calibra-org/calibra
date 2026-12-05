# syntax=docker/dockerfile:1.7
#
# raayti.com, the marketing landing (Next.js standalone). Build from the REPO ROOT:
#
#   docker build -f apps/marketing/Dockerfile \
#     --build-arg NEXT_PUBLIC_SITE_URL=https://raayti.com \
#     -t raayti-marketing .
#
# NEXT_PUBLIC_* values are inlined into the bundle at BUILD time, so each origin needs its own image.
# NEXT_PUBLIC_SITE_URL decides more than links here: only `https://raayti.com` builds an indexable
# site (robots allow, canonicals, og:image, the sitemap URL). Never promote a staging image to
# production: it would serve `noindex` and a disallow-all robots.txt on the apex with no error
# anywhere (apps/marketing/AGENTS.md "One image per origin").
#
# Runtime env: API_BASE_URL (the lead form's server action → http://api:3333 on the edge network).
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

# Prune to the landing's workspace closure (marketing + shared + tsconfig presets).
FROM base AS pruner
COPY . .
RUN pnpm dlx turbo@2.10.12 prune @raayti/marketing --docker

FROM base AS builder
COPY --from=pruner /repo/out/json/ ./
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm config set store-dir /pnpm/store \
    && pnpm install --frozen-lockfile
COPY --from=pruner /repo/out/full/ ./
ARG NEXT_PUBLIC_SITE_URL
ARG NEXT_PUBLIC_DEFAULT_LOCALE=fa
# "true" once self-serve signup opens (P9): the CTAs go to /signup and the trial copy appears.
ARG NEXT_PUBLIC_SIGNUP_OPEN=false
# The image tag (git sha): Next's deploymentId, so a browser holding the previous build's chunks
# does a hard navigation instead of a broken client transition during a rolling deploy.
ARG RAAYTI_TAG
ENV NEXT_PUBLIC_SITE_URL=${NEXT_PUBLIC_SITE_URL} \
    NEXT_PUBLIC_DEFAULT_LOCALE=${NEXT_PUBLIC_DEFAULT_LOCALE} \
    NEXT_PUBLIC_SIGNUP_OPEN=${NEXT_PUBLIC_SIGNUP_OPEN} \
    RAAYTI_TAG=${RAAYTI_TAG}
RUN test -n "$NEXT_PUBLIC_SITE_URL" || { echo "NEXT_PUBLIC_SITE_URL is required (https://raayti.com for production)" >&2; exit 1; } \
    && pnpm turbo run build --filter=@raayti/marketing \
    && mkdir -p apps/marketing/public

FROM ${NODE_IMAGE} AS runner
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3003 \
    HOSTNAME=0.0.0.0
RUN apk add --no-cache tini \
    && addgroup -S -g 1001 nodejs \
    && adduser -S -u 1001 -G nodejs nextjs
COPY --from=builder --chown=nextjs:nodejs /repo/apps/marketing/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /repo/apps/marketing/.next/static ./apps/marketing/.next/static
COPY --from=builder --chown=nextjs:nodejs /repo/apps/marketing/public ./apps/marketing/public
# next/image writes its optimized variants here (the owner's art in public/art/).
RUN mkdir -p apps/marketing/.next/cache && chown nextjs:nodejs apps/marketing/.next/cache
USER nextjs
EXPOSE 3003
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 \
    CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3003)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "apps/marketing/server.js"]
