/**
 * `cacheHandlers.remote` (`'use cache: remote'`, the public API payloads in `src/lib/data/public/*`):
 * the in-process L1 in front of the shared Redis, so every replica reuses one fetch per shop and
 * locale, and entries survive a restart of the same build. Fails open (docs/performance.md §8.8).
 */
import { createUseCacheHandler } from "./use-cache-handler.mjs";

export default createUseCacheHandler({ namespace: "uc", shared: true });
