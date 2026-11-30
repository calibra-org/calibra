/**
 * Wraps `cache.getOrSet` once at boot so every cached read in the API gets two behaviours without
 * touching its call site:
 *
 * 1. **Lazy tenant transaction.** Before a factory runs (a cache miss), the active tenant context's
 *    transaction is opened if it is lazy (`runWithLazyTenant`). A public catalog request answered
 *    entirely from the cache therefore never runs `BEGIN` / `set_config` / `COMMIT`.
 * 2. **Hit / miss accounting** for the access log and the `X-Calibra-Cache` response header
 *    (`#services/request_stats`).
 *
 * Both handles (tenant store, request stats) are captured when the read starts, so the wrapper does
 * not depend on async-context propagation inside the cache engine.
 */
import cache from "@adonisjs/cache/services/main";

import { currentRequestStats } from "#services/request_stats";
import { maybeTenantContext } from "#services/tenant_context";

type GetOrSet = typeof cache.getOrSet;
type GetOrSetOptions = Parameters<GetOrSet>[0];

const original = cache.getOrSet.bind(cache) as GetOrSet;

const wrapped = async function getOrSetWithHooks(options: GetOrSetOptions) {
    const stats = currentRequestStats();
    const tenant = maybeTenantContext();
    let ran = false;
    const factory = options.factory as (ctx: unknown) => unknown;
    const settle = () => {
        if (!stats) return;
        if (ran) stats.cacheMisses += 1;
        else stats.cacheHits += 1;
    };
    try {
        const value = await original({
            ...options,
            factory: async (ctx: unknown) => {
                ran = true;
                if (tenant && !tenant.isOpen) await tenant.ensure();
                return factory(ctx);
            },
        } as GetOrSetOptions);
        settle();
        return value;
    } catch (error) {
        settle();
        throw error;
    }
};

cache.getOrSet = wrapped as GetOrSet;
