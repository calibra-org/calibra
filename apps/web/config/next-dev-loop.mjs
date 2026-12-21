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
            instantInsights: { validationLevel: instantValidationLevel() },
            /**
             * Lazy compilation of dynamic `import()`s (`turbopackLazyDynamicImports` + `…SSR`) stays OFF.
             * It made first compiles 20–40% faster, but it breaks the cached page shells: a shell
             * rendered before an island compiled points at the island's placeholder chunk, the
             * compile replaces that chunk, and Turbopack's HMR orders every page that loads the old
             * shell to restart, which reloads the same shell: an endless reload loop on every bazaar
             * page (and `ChunkLoadError`s on lazily loaded sheets).
             */
            /**
             * Run `generateStaticParams` in a worker thread, not a forked process: `next dev` builds a
             * fresh static-paths worker for every request to a dynamic route, and forking a multi-GB
             * server costs tens of ms of each warm request (docs/performance-round-2/c-dev-loop.md, C6).
             * Next already runs its instant-navigation validation in worker threads.
             */
            workerThreads: true,
        },
    };
}

const VALIDATION_LEVELS = ["warning", "manual-warning", "experimental-error", "experimental-manual-error"];

/**
 * How much `next dev` validates pages for instant navigation (Cache Components), from
 * `RAAYTI_INSTANT_VALIDATION`. Daily dev defaults to `manual-warning`: only segments with an explicit
 * `instant` export are validated. Next's own default (`warning`) validates every page on every request,
 * which measured as most of the storefront's dev cost: the warm home page took 2.8 s instead of 1.2 s,
 * the first compile of the home page 12.6 s instead of 9.9 s, and the server's heap peaked at 2.4 GB
 * instead of 0.8 GB (docs/performance-round-2/c-dev-loop.md, C5).
 *
 * The insights gate (`scripts/insights-crawl.mjs`) and anyone checking a route for blocking data run
 * the dev server with `RAAYTI_INSTANT_VALIDATION=warning`, so every page is validated there.
 *
 * @returns {"warning" | "manual-warning" | "experimental-error" | "experimental-manual-error"}
 */
function instantValidationLevel() {
    const level = process.env.RAAYTI_INSTANT_VALIDATION?.trim();
    if (!level) return "manual-warning";
    if (!VALIDATION_LEVELS.includes(level)) {
        throw new Error(`RAAYTI_INSTANT_VALIDATION must be one of ${VALIDATION_LEVELS.join(", ")}; got "${level}"`);
    }
    return /** @type {"warning" | "manual-warning" | "experimental-error" | "experimental-manual-error"} */ (level);
}
