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
     * any local file via `transpilePackages`, and `@tailwindcss/postcss` then scans the compiled
     * output for utility classes. This is the whole mechanism that styles panel-kit primitives;
     * there is no `@source` directive. Drop panel-kit here and its primitives render unstyled.
     */
    transpilePackages: ["@raayti/shared", "@raayti/panel-kit"],
    /**
     * Allow dev-server cross-origin requests from the per-spin Caddy hostname. The control plane is
     * a single global host (NOT per-tenant), reached at `console.<slug>.raayti.localhost:<caddyHttps>`
     * in a spin and `console.localhost:<port>` directly. Next's glob `*` matches one dot-less label,
     * so `*.raayti.localhost` catches `console.raayti.localhost` and `*.*.raayti.localhost` catches
     * `console.<slug>.raayti.localhost`. `NEXT_DEV_ALLOWED_ORIGINS` (emitted by spin) is merged in.
     */
    allowedDevOrigins: [
        "*.raayti.localhost",
        "*.*.raayti.localhost",
        "console.localhost",
        ...(process.env.NEXT_DEV_ALLOWED_ORIGINS?.split(",")
            .map((s) => s.trim())
            .filter(Boolean) ?? []),
    ],
    /**
     * Pin Turbopack's workspace root to the monorepo this `apps/platform` lives in, so a nested
     * worktree (`.claude/worktrees/<slug>/apps/platform`) doesn't make Turbopack pick the outer
     * workspace and serve stale files from the wrong tree.
     */
    turbopack: {
        root: path.resolve(import.meta.dirname, "../.."),
    },
    experimental: {
        /**
         * Reuse a visited page's server render for 5 minutes (the default for dynamic pages is 0:
         * every click waits on the server). The pages render only their shell; data comes from
         * TanStack Query, which keeps its own freshness. A 401 on a reused page sends the browser
         * to `/login` (`QueryProvider`), since no server render runs to bounce it.
         */
        staleTimes: { dynamic: 300, static: 300 },
    },
};

/**
 * The app's own keys plus the dev-loop and serving parts (`config/`), each with its own owner
 * (docs/performance-round-2.md §5.0). `mergeNextConfig` throws when two parts set the same key.
 */
export default function config(phase: string): NextConfig {
    return withNextIntl(mergeNextConfig(nextConfig, devLoopConfig(phase), servingConfig(phase)));
}
