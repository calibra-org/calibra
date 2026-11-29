import type { NextConfig } from "next";

const nextConfig: NextConfig = {
    /**
     * `standalone` produces a self-contained server bundle in `.next/standalone/` — required for
     * the Dockerfile here. Do not switch back without rewriting it.
     */
    output: "standalone",
    reactStrictMode: true,
    /**
     * Allow dev-server requests from the per-spin Caddy hostnames (`web.<slug>.calibra.localhost`).
     * Next's `*` matches a single dot-less label, hence both patterns.
     */
    allowedDevOrigins: ["*.calibra.localhost", "*.*.calibra.localhost"],
};

export default nextConfig;
