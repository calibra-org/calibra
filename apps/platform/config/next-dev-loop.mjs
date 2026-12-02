import { PHASE_DEVELOPMENT_SERVER } from "next/constants.js";

/**
 * The dev-loop part of `next.config.ts` (docs/performance-round-2.md §5.0: owned by workstream C).
 * Dev-server and Turbopack tuning lives here, apart from the app's own keys and the serving part, and
 * `mergeNextConfig` throws if another part sets the same key.
 *
 * Anything here is for `next dev` only: every other phase gets `{}`, so production output never
 * changes because of a dev flag.
 *
 * @param {string} phase
 * @returns {import("next").NextConfig}
 */
export default function devLoopConfig(phase) {
    if (phase !== PHASE_DEVELOPMENT_SERVER) return {};
    return {
        experimental: {
            /**
             * Run `generateStaticParams` (the locale params of the root layout) in a worker thread, not
             * a forked process. `next dev` builds a fresh static-paths worker for every request to a
             * dynamic route, and again in the background when the answer is already cached; forking a
             * multi-GB server cost tens of ms of each warm request (`generate-params` in the dev log),
             * a thread about 2 ms (docs/performance-round-2/c-dev-loop.md, C6).
             */
            workerThreads: true,
        },
    };
}
