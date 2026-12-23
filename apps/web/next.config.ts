import { mergeNextConfig } from "@raayti/shared/next-config";
import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";
import path from "node:path";

import devLoopConfig from "./config/next-dev-loop.mjs";
import servingConfig from "./config/next-serving.mjs";

const withNextIntl = createNextIntlPlugin("./src/lib/i18n/request.ts");

/**
 * Media hosts product images are served from. Production points `NEXT_PUBLIC_MEDIA_URL` at the
 * bucket/CDN (`MEDIA_PUBLIC_URL` on the api); the spin serves MinIO on `localhost:<port>`, which the
 * `localhost` patterns below already cover.
 */
function mediaPattern(): { protocol: "http" | "https"; hostname: string; port?: string; pathname: string }[] {
    const raw = process.env.NEXT_PUBLIC_MEDIA_URL;
    if (!raw) return [];
    try {
        const url = new URL(raw);
        return [
            {
                protocol: url.protocol === "http:" ? "http" : "https",
                hostname: url.hostname,
                ...(url.port ? { port: url.port } : {}),
                pathname: "/**",
            },
        ];
    } catch {
        return [];
    }
}

/**
 * The shared cache handlers (docs/performance.md §8.8): route shells, `'use cache'` components and
 * `'use cache: remote'` data, all checked against one Redis tag ledger, so a bust delivered to one
 * replica reaches every replica. Wired into every production build (the standalone server freezes its
 * config at build time); at runtime they use Redis only when `CACHE_REDIS_URL` is set and otherwise
 * behave like Next's in-process caches. `next dev` keeps Next's own handlers.
 */
const sharedCache: Pick<NextConfig, "cacheHandler" | "cacheHandlers" | "cacheMaxMemorySize"> =
    process.env.NODE_ENV === "production" && process.env.RAAYTI_CACHE_HANDLERS !== "0"
        ? {
              cacheHandler: path.resolve(import.meta.dirname, "cache/isr-handler.mjs"),
              cacheHandlers: {
                  default: path.resolve(import.meta.dirname, "cache/memory-handler.mjs"),
                  remote: path.resolve(import.meta.dirname, "cache/remote-handler.mjs"),
              },
              /** Our handlers size their own in-process L1 (`CACHE_L1_MB`). */
              cacheMaxMemorySize: 0,
          }
        : {};

const nextConfig: NextConfig = {
    ...sharedCache,
    /**
     * Skew protection across replicas during a rolling deploy: a browser holding the previous build's
     * chunks gets a hard navigation instead of a broken client transition. The image tag is the id.
     */
    deploymentId: process.env.RAAYTI_TAG || undefined,
    /**
     * With a `deploymentId` and no build id of our own, Next names EVERY build the same
     * (`build-TfctsWXpff2fKS`). The shared shell cache is keyed by the build id, so a new release then
     * served the previous one's pages, whose stylesheets and scripts are gone. `null` = Next's random id.
     */
    generateBuildId: () => process.env.RAAYTI_TAG || null,
    /**
     * `standalone` produces a self-contained server bundle in `.next/standalone/` — required for
     * the Dockerfile here. Do not switch back without rewriting it.
     */
    output: "standalone",
    reactStrictMode: true,
    /**
     * Cache Components: `'use cache'` / `'use cache: remote'` loaders (`lib/data/public/*`) keyed by
     * an explicit tenant + locale. Every root layout still opts out of instant rendering
     * (`instant = false`) until the cached-shell phase (docs/performance.md §8.2, §8.10 P2).
     */
    cacheComponents: true,
    /**
     * Off on purpose: the "one shared App Shell per route" prefetch cannot apply behind the proxy's
     * rewrite (each shop's shell is its own URL), and it slowed a cold first visit (docs/performance.md
     * §8.1, S1). `ShopLink` decides prefetching instead.
     */
    partialPrefetching: false,
    /**
     * Owner decision: instant tag busts from the API after every write, plus a 5-minute safety TTL
     * (`revalidate`). `stale` is how long the client router reuses an entry. `catalog` lists are
     * capped further to the next sale / deal boundary (`boundaryLife`).
     */
    cacheLife: {
        shop: { stale: 300, revalidate: 300, expire: 3600 },
        catalog: { stale: 60, revalidate: 300, expire: 3600 },
        reference: { stale: 3600, revalidate: 86400, expire: 604800 },
    },
    /** `@raayti/shared` ships as raw TS source — Next compiles it like a local file (the SDK ships a built `dist`). */
    transpilePackages: ["@raayti/shared"],
    /**
     * Allow dev-server requests from the per-spin Caddy hostnames. Next's `*` matches exactly one
     * dot-less label, so every depth needs its own pattern:
     * - `web.<spin>.raayti.localhost` → `*.*.raayti.localhost`
     * - `<shop>.web.<spin>.raayti.localhost` → `*.*.*.raayti.localhost`
     * - `<shop>.shops.localhost` (direct dev-server access, no Caddy) → `*.shops.localhost`
     */
    allowedDevOrigins: [
        "*.raayti.localhost",
        "*.*.raayti.localhost",
        "*.*.*.raayti.localhost",
        "*.shops.localhost",
        ...(process.env.NEXT_DEV_ALLOWED_ORIGINS?.split(",")
            .map((s) => s.trim())
            .filter(Boolean) ?? []),
    ],
    images: {
        /**
         * The spin's MinIO bucket lives on `localhost`, which the optimizer refuses by default (SSRF
         * guard). Allowed in development only; production media comes from a public bucket/CDN.
         */
        dangerouslyAllowLocalIP: process.env.NODE_ENV !== "production",
        /**
         * The widths the shop actually renders (phone → 1920 hero; 48–384px thumbnails and cards).
         * A fixed `sizes="64px"` lists EVERY configured width in `srcSet`, so the defaults (up to
         * 3840) bloated a card-heavy home page's HTML by hundreds of KB. 2048 serves the full-width
         * hero on retina laptops (originals are capped at 2000px, so nothing larger exists).
         */
        deviceSizes: [640, 828, 1080, 1280, 1920, 2048],
        imageSizes: [48, 64, 96, 128, 160, 256, 384],
        /** 75 is the default; 90 is for product photos, whose fine print the default smears. */
        qualities: [75, 90],
        remotePatterns: [
            { protocol: "http", hostname: "localhost", pathname: "/**" },
            { protocol: "http", hostname: "127.0.0.1", pathname: "/**" },
            ...mediaPattern(),
        ],
    },
    /**
     * The Composer editor page (`/__editor`, outside the proxy) may never be framed: SameSite=Strict
     * only stops cross-SITE framing, and a sibling shop or the admin is the same site, so Publish or
     * Restore could be clickjacked. (`Vary: Cookie` for editor renders is appended at the edge,
     * `deploy/caddy/Caddyfile`: Next replaces any `Vary` set here or in the proxy on pages.)
     */
    async headers() {
        const noFraming = [
            { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
            { key: "X-Frame-Options", value: "DENY" },
        ];
        return [
            { source: "/__editor", headers: noFraming },
            { source: "/__editor/:path*", headers: noFraming },
        ];
    },
    experimental: {
        /**
         * Router cache lifetimes (seconds), mirrored by `lib/client/router-freshness.ts`. A page the
         * shopper navigated to, and a fully prefetched one (`ShopLink`), are reused for 5 min (the
         * server's safety TTL), so a revisit renders from the client cache with no `loading.tsx`
         * skeleton; older than a minute, it then refreshes quietly in place (`useQuietRefresh`; live
         * pages such as the cart on every revisit). 30 s for visited pages left listings revisited
         * between 30 s and 5 min on their grid skeleton (verification, docs/performance.md §11).
         * Safe because the cart, the session and favourites are client state.
         */
        staleTimes: { dynamic: 300, static: 300 },
    },
    /** Pin Turbopack's root to this monorepo so a worktree nested under the main checkout never resolves the outer workspace. */
    turbopack: {
        root: path.resolve(import.meta.dirname, "../.."),
    },
};

/**
 * The app's own keys plus the dev-loop and serving parts (`config/`), each with its own owner
 * (docs/performance-round-2.md §5.0). `mergeNextConfig` throws when two parts set the same key.
 */
export default function config(phase: string): NextConfig {
    return withNextIntl(mergeNextConfig(nextConfig, devLoopConfig(phase), servingConfig(phase)));
}
