import { mergeNextConfig } from "@raayti/shared/next-config";
import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";
import path from "node:path";

import devLoopConfig from "./config/next-dev-loop.mjs";
import servingConfig from "./config/next-serving.mjs";

const withNextIntl = createNextIntlPlugin("./src/lib/i18n/request.ts");

const nextConfig: NextConfig = {
    /** Self-contained server bundle for the Dockerfile; do not change without rewriting it. */
    output: "standalone",
    reactStrictMode: true,
    /**
     * `@raayti/shared` and `@raayti/panel-kit` ship as raw TS source — Next compiles them like
     * any local file via `transpilePackages`. Note this is a webpack/Turbopack mechanism only: it
     * does NOT feed Tailwind's content scanner, which ignores `node_modules`. Tailwind picks up
     * panel-kit's utility classes via the explicit `@source` directive in `src/styles/globals.css`
     * (mirroring `apps/platform`). Both pieces are required — drop either and panel-kit primitives
     * render unsized / unstyled.
     */
    transpilePackages: ["@raayti/shared", "@raayti/panel-kit"],
    /**
     * Allow dev-server cross-origin requests from the per-spin Caddy hostnames. The spin
     * fronts the dev server at `https://admin.<slug>.raayti.localhost:<caddyHttps>`; without
     * this list Next.js 15.3+ blocks `/_next/webpack-hmr` and other dev resources because
     * they originate from a hostname other than the dev server's own.
     *
     * Next's glob `*` matches a single dot-less segment, so `*.raayti.localhost` only catches
     * `<one>.raayti.localhost`. Our hostnames have two labels before `.raayti.localhost`
     * (`admin.<slug>.raayti.localhost`), so we also include `*.*.raayti.localhost`. Spin.mjs
     * additionally emits `NEXT_DEV_ALLOWED_ORIGINS` with the literal hostnames as belt-and-
     * suspenders for any pattern Next doesn't accept; we merge that in here.
     */
    allowedDevOrigins: [
        "*.raayti.localhost",
        "*.*.raayti.localhost",
        /**
         * Per-tenant admin subdomains in dev (Phase 4). A shop's admin is reached at
         * `<slug>.admin.localhost:<port>`; Next's glob `*` matches a single dot-less label, so
         * `*.admin.localhost` catches `aurora.admin.localhost` / `mehr.admin.localhost`.
         */
        "*.admin.localhost",
        /** Per-tenant admin via the spin's Caddy: `<tenant>.admin.<spin>.raayti.localhost`. */
        "*.admin.*.raayti.localhost",
        ...(process.env.NEXT_DEV_ALLOWED_ORIGINS?.split(",")
            .map((s) => s.trim())
            .filter(Boolean) ?? []),
    ],
    /**
     * Pin Turbopack's workspace root to the monorepo this `apps/admin` lives in. Without
     * this, when the dir tree contains another `pnpm-workspace.yaml` higher up (e.g. when
     * `apps/admin` runs from inside a `.claude/worktrees/<slug>/apps/admin` directory nested
     * under the main repo), Turbopack picks the outer workspace and starts serving stale
     * files from the wrong tree.
     */
    /**
     * The standalone `/reports` pages were dropped in favour of the `/analytics` section, which
     * covers the same sales / top-product views. Old bookmarks land on analytics instead of a 404.
     */
    async redirects() {
        return [
            { source: "/reports/:path*", destination: "/analytics", permanent: true },
            { source: "/:locale(en|fa)/reports/:path*", destination: "/:locale/analytics", permanent: true },
            { source: "/reports", destination: "/analytics", permanent: true },
            { source: "/:locale(en|fa)/reports", destination: "/:locale/analytics", permanent: true },
            /** The retired Branding tab's guessable URL goes straight to Shop design, where the look is edited now. */
            { source: "/settings/branding", destination: "/design", permanent: false },
            { source: "/:locale(en|fa)/settings/branding", destination: "/:locale/design", permanent: false },
            /**
             * The store-config index pages (`/settings`, `/shipping`, `/tax`) and the two retired tabs
             * (`/branding`, `/banners`) only redirect. They sit under the section group's loading
             * boundary, so a page-level `redirect()` streams the skeleton first and redirects in the
             * browser (+70–110 ms per hard load); answered here, the redirect never renders. The
             * pages stay as the fallback.
             */
            ...(
                [
                    ["/settings", "/settings/general"],
                    ["/shipping", "/shipping/zones"],
                    ["/tax", "/tax/classes"],
                    ["/branding", "/design"],
                    ["/banners", "/design"],
                ] as const
            ).flatMap(([from, to]) => [
                { source: from, destination: to, permanent: false },
                { source: `/:locale(en|fa)${from}`, destination: `/:locale${to}`, permanent: false },
            ]),
        ];
    },
    turbopack: {
        root: path.resolve(import.meta.dirname, "../.."),
    },
    experimental: {
        /**
         * Reuse a visited page's server render for 5 minutes (the default for dynamic pages is 0:
         * every click waits on the server). Every authenticated route is dynamic (the layout reads
         * cookies), but its pages render only the shell; their data comes from TanStack Query, whose
         * own `staleTime` decides when it refetches. 300 s matches the storefront and the queries'
         * 5-minute default. A 401 from the BFF on a reused page sends the browser to `/login`
         * (`QueryProvider`), since no server render runs to bounce it.
         */
        staleTimes: { dynamic: 300, static: 300 },
    },
    /**
     * The `@adonisjs/transmit-client` hard-codes `${baseUrl}/__transmit/events` for the SSE
     * handshake and `/__transmit/{subscribe,unsubscribe}` for channel management — there is no
     * client-side override. We host the proxy under `/api/__transmit/*` (where the rest of the
     * admin same-origin proxies live) and rewrite the top-level path here.
     */
    async rewrites() {
        return [
            {
                source: "/__transmit/:path*",
                destination: "/api/transmit/:path*",
            },
        ];
    },
};

/**
 * The app's own keys plus the dev-loop and serving parts (`config/`), each with its own owner
 * (docs/performance-round-2.md §5.0). `mergeNextConfig` throws when two parts set the same key.
 */
export default function config(phase: string): NextConfig {
    return withNextIntl(mergeNextConfig(nextConfig, devLoopConfig(phase), servingConfig(phase)));
}
