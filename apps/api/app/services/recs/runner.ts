import { activeTenantIds, dispatchOffsetMinutes, type PruneResult, pruneShopRecs } from "#services/recs/jobs";
import { type NeighborRunResult, runShopNeighbors } from "#services/recs/neighbors";
import { computeShopStats, type ShopStatsResult } from "#services/recs/popularity";
import { forEachTenant } from "#services/tenant_runner";

/**
 * Entry points shared by the recommendation jobs and `node ace recs:run`: each per-shop body runs in
 * that shop's RLS context on the `raayti_app` role (`forEachTenant`), never on `postgres_admin`.
 */

/** Run one shop's nightly stats now. */
export async function runShopStats(tenantId: bigint | number, now: Date = new Date()): Promise<ShopStatsResult> {
    let result: ShopStatsResult | null = null;
    await forEachTenant(async () => {
        result = await computeShopStats(now);
    }, Number(tenantId));
    return result!;
}

/**
 * Run one shop's neighbour build now (`recs-neighbors`, Phase 1), in its own transaction after the
 * stats: a failure here never rolls back the night's popularity ranks. `force` ignores the inputs hash.
 */
export async function runShopNeighborsFor(
    tenantId: bigint | number,
    now: Date = new Date(),
    options: { force?: boolean } = {},
): Promise<NeighborRunResult> {
    let result: NeighborRunResult | null = null;
    await forEachTenant(async () => {
        result = await runShopNeighbors(now, options);
    }, Number(tenantId));
    return result!;
}

/** Enqueue one shop's run `delayMs` from now (the real queue in production; specs pass a collector). */
export type EnqueueShopRun = (tenantId: bigint, delayMs: number) => Promise<void>;

const enqueueOnQueue: EnqueueShopRun = async (tenantId, delayMs) => {
    const { default: RecsStatsJob } = await import("#jobs/recs_stats_job");
    const dispatcher = RecsStatsJob.dispatch({ tenantId: String(tenantId) });
    if (delayMs > 0) dispatcher.in(delayMs);
    await dispatcher;
};

/** `recs-dispatch`: one delayed run per active shop at its fixed offset into the night. Returns the shop count. */
export async function dispatchNightlyRecs(enqueue: EnqueueShopRun = enqueueOnQueue): Promise<number> {
    const tenants = await activeTenantIds();
    for (const tenantId of tenants) {
        await enqueue(tenantId, dispatchOffsetMinutes(tenantId) * 60_000);
    }
    return tenants.length;
}

/** `recs-prune` for every shop (or one), summed. */
export async function pruneAllShops(now: Date = new Date(), onlyTenantId?: number): Promise<PruneResult> {
    const totals: PruneResult = { recEvents: 0, priceChanges: 0, productStats: 0 };
    await forEachTenant(async () => {
        const pruned = await pruneShopRecs(now);
        totals.recEvents += pruned.recEvents;
        totals.priceChanges += pruned.priceChanges;
        totals.productStats += pruned.productStats;
    }, onlyTenantId);
    return totals;
}
