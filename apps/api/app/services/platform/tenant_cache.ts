import cache from "@adonisjs/cache/services/main";

import { CacheTags } from "#services/cache_keys";

/**
 * Drop every cached tenant resolution (`CacheKeys.tenant.byRef` / `byHost`, tag `CacheTags.tenants`).
 * Call after the control-plane write commits — status, maintenance, plan / tier, and domain changes —
 * so the request gate sees the new state immediately instead of after the 60s TTL. The tag is the
 * one un-namespaced control-plane tag; the Redis bus fans the eviction out to every process.
 */
export async function invalidateTenantResolution(): Promise<void> {
    await cache.deleteByTag({ tags: [CacheTags.tenants] });
}
