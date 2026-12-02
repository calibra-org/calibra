/**
 * The serving part of `next.config.ts` (docs/performance-round-2.md §5.0: owned by workstream D): how
 * the server talks to the edge and the API (response compression, keep-alive, …). Merged with the
 * app's own keys and the dev-loop part by `mergeNextConfig`, which throws if two parts set the same key.
 *
 * @param {string} _phase
 * @returns {import("next").NextConfig}
 */
export default function servingConfig(_phase) {
    return {};
}
