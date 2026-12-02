/**
 * The serving part of `next.config.ts` (docs/performance-round-2.md §5.0: owned by workstream D): how
 * the server talks to the edge and the API (response compression, keep-alive, …). Merged with the
 * app's own keys and the dev-loop part by `mergeNextConfig`, which throws if two parts set the same key.
 *
 * - `compress: false`: the edge compresses (Caddy, `encode zstd gzip` in deploy/caddy/Caddyfile).
 *   When Next gzips, it does so on its own event loop, one streamed chunk at a time, and Caddy passes
 *   an already-encoded body through untouched, so browsers never get zstd and a streamed page
 *   compresses badly. Behind the edge every response is compressed once, as zstd when the browser
 *   accepts it. The perf harness's edge emulator (`scripts/perf/edge-proxy.mjs`) does the same.
 *
 * @param {string} _phase
 * @returns {import("next").NextConfig}
 */
export default function servingConfig(_phase) {
    return { compress: false };
}
