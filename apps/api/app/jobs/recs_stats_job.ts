import logger from "@adonisjs/core/services/logger";
import lock from "@adonisjs/lock/services/main";
import { Job } from "@adonisjs/queue";

export interface RecsStatsPayload {
    /** Tenant id as a string (bigint-safe in the JSON payload). */
    tenantId: string;
}

/** A shop's nightly run should take seconds; above this it is logged for the "night unfinished" alert (§6.4). */
const SLOW_RUN_MS = 300_000;

/**
 * One shop's nightly recommendations run (enqueued by `RecsDispatchJob`, or on demand with
 * `node ace recs:run`), inside the shop's RLS context on the `raayti_app` role:
 *
 * 1. `recs-stats`: `product_stats` (counters, 30-day reference prices, the frozen `popularity_rank`)
 *    and `rec_shop_state`;
 * 2. `recs-neighbors` (Phase 1): the precomputed neighbour lists (`product_neighbors`), in a
 *    transaction of its own, so a failure there never rolls the ranks back. Skipped when its inputs
 *    are unchanged.
 * 3. The Phase 2 gate (W10 / W11), once a week per shop, in its own transaction.
 *
 * A per-shop lock keeps one run per shop at a time; a run that cannot get it is skipped (the other run
 * writes the same night's answer).
 */
export default class RecsStatsJob extends Job<RecsStatsPayload> {
    static options = { queue: "recs", maxRetries: 1, timeout: "15m" };

    async execute() {
        const { runShopGatesIfDue, runShopNeighborsFor, runShopStats } = await import("#services/recs/runner");
        const tenantId = BigInt(this.payload.tenantId);
        const started = Date.now();
        const [acquired, result] = await lock.createLock(`recs-stats:${tenantId}`, "15m").runImmediately(async () => {
            const stats = await runShopStats(tenantId);
            let neighbors: Awaited<ReturnType<typeof runShopNeighborsFor>> | { error: string } | null = null;
            try {
                neighbors = await runShopNeighborsFor(tenantId);
            } catch (error) {
                logger.error({ err: error, tenant_id: String(tenantId) }, "recs-neighbors: shop run failed");
                neighbors = { error: error instanceof Error ? error.message : String(error) };
            }
            /** The weekly Phase 2 gate (W10 / W11): its own transaction, never fatal to the night. */
            let gates: unknown = null;
            try {
                gates = await runShopGatesIfDue(tenantId);
            } catch (error) {
                logger.error({ err: error, tenant_id: String(tenantId) }, "recs-gates: shop evaluation failed");
            }
            return { stats, neighbors, gates: gates === null ? "not_due" : "evaluated" };
        });
        if (!acquired) {
            logger.info({ tenant_id: String(tenantId) }, "recs-stats: another run holds the shop's lock; skipped");
            return;
        }
        const ms = Date.now() - started;
        const log = { tenant_id: String(tenantId), ms, ...result.stats, neighbors: result.neighbors };
        if (ms > SLOW_RUN_MS) logger.warn(log, "recs-stats: slow shop run");
        else logger.info(log, "recs-stats: shop done");
    }
}
