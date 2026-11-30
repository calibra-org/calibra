/**
 * `cacheHandlers.default` (plain `'use cache'`: cached components and pure derivations): in-process
 * only, but checked against the shared tag ledger, so a bust delivered to another replica still
 * misses here (docs/performance.md §8.8).
 */
import { createUseCacheHandler } from "./use-cache-handler.mjs";

export default createUseCacheHandler({ namespace: "mem", shared: false });
