import { mergeNextConfig } from "@raayti/shared/next-config";
import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";
import path from "node:path";

import devLoopConfig from "./config/next-dev-loop.mjs";
import servingConfig from "./config/next-serving.mjs";

const withNextIntl = createNextIntlPlugin("./src/lib/i18n/request.ts");

const nextConfig: NextConfig = {
    /** Self-contained server bundle for the Dockerfile (P7); do not change without rewriting it. */
    output: "standalone",
    reactStrictMode: true,
    /** Ties every build's assets to the image tag, so a rolling deploy never mixes two builds' chunks. */
    deploymentId: process.env.RAAYTI_TAG || undefined,
    /**
     * The landing is one static document for every visitor. Cache Components makes that explicit:
     * anything that reads the request outside a `<Suspense>` hole fails the build instead of quietly
     * turning `/` dynamic.
     */
    cacheComponents: true,
    /** `@raayti/shared` ships as raw TS source — Next compiles it like a local file. */
    transpilePackages: ["@raayti/shared"],
    /**
     * Dev-server cross-origin requests from a spin's Caddy hostname (`www.<slug>.raayti.localhost`,
     * once the opt-in spin role lands in P7) or plain `localhost`. `NEXT_DEV_ALLOWED_ORIGINS` (emitted
     * by spin) is merged in.
     */
    allowedDevOrigins: [
        "*.raayti.localhost",
        "*.*.raayti.localhost",
        "localhost",
        ...(process.env.NEXT_DEV_ALLOWED_ORIGINS?.split(",")
            .map((s) => s.trim())
            .filter(Boolean) ?? []),
    ],
    /**
     * Pin Turbopack's workspace root to the monorepo this `apps/marketing` lives in, so a nested
     * worktree doesn't make Turbopack pick the outer workspace and serve stale files from it.
     */
    turbopack: {
        root: path.resolve(import.meta.dirname, "../.."),
    },
    /** The owner's art in `public/art/` is served as AVIF first, WebP second, cached for 30 days. */
    images: {
        formats: ["image/avif", "image/webp"],
        minimumCacheTTL: 2592000,
    },
};

/**
 * The app's own keys plus the dev-loop and serving parts (`config/`), each with its own owner
 * (docs/performance-round-2.md §5.0). `mergeNextConfig` throws when two parts set the same key.
 */
export default function config(phase: string): NextConfig {
    return withNextIntl(mergeNextConfig(nextConfig, devLoopConfig(phase), servingConfig(phase)));
}
