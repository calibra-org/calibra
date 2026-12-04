import { evaluateShopGates, gatesDue, type Phase2Gates, readPhase2Gates } from "#services/recs/gates";
import { activeTenantIds, dispatchOffsetMinutes, type PruneResult, pruneShopRecs } from "#services/recs/jobs";
import { type NeighborRunResult, runShopNeighbors } from "#services/recs/neighbors";
import { computeShopStats, type ShopStatsResult } from "#services/recs/popularity";
import { hadRecentActivity, refreshShopTrend, TREND_HOURLY_TIER } from "#services/recs/trending";
import { currentTenantId, currentTrx } from "#services/tenant_context";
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

/**
 * The weekly Phase 2 gate (W10 / W11, `#services/recs/gates`) after the nightly lists, in its own
 * transaction: `null` when it was not due this night.
 */
export async function runShopGatesIfDue(tenantId: bigint | number, now: Date = new Date()): Promise<Phase2Gates | null> {
    let result: Phase2Gates | null = null;
    await forEachTenant(async () => {
        if (!gatesDue(await readPhase2Gates(), now)) return;
        result = await evaluateShopGates(now);
    }, Number(tenantId));
    return result;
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
    const totals: PruneResult = { recEvents: 0, priceChanges: 0, productStats: 0, searchTerms: 0 };
    await forEachTenant(async () => {
        const pruned = await pruneShopRecs(now);
        totals.recEvents += pruned.recEvents;
        totals.priceChanges += pruned.priceChanges;
        totals.productStats += pruned.productStats;
        totals.searchTerms += pruned.searchTerms;
    }, onlyTenantId);
    return totals;
}

/**
 * `recs-trend`: the hourly trend refresh of every active T2+ shop with activity in the last hour,
 * each under its RLS context and the shop's nightly lock (a shop whose night is running is skipped:
 * that run writes the same scores). Returns how many shops were refreshed.
 */
export async function refreshTrendingShops(now: Date = new Date()): Promise<number> {
    const { default: lock } = await import("@adonisjs/lock/services/main");
    let refreshed = 0;
    for (const tenantId of await activeTenantIds()) {
        await lock.createLock(`recs-stats:${tenantId}`, "5m").runImmediately(async () => {
            await forEachTenant(async () => {
                const state = await currentTrx().rawQuery<{ rows: Array<{ tier: number }> }>(
                    "SELECT tier FROM rec_shop_state WHERE tenant_id = ?",
                    [String(currentTenantId())],
                );
                if (Number(state.rows[0]?.tier ?? 0) < TREND_HOURLY_TIER) return;
                if (!(await hadRecentActivity(now))) return;
                await refreshShopTrend(now);
                refreshed += 1;
            }, Number(tenantId));
        });
    }
    return refreshed;
}
