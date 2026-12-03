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
 * One shop's nightly recommendations run (`recs-stats`, enqueued by `RecsDispatchJob`, or on demand
 * with `node ace recs:run`): `product_stats` (counters, 30-day reference prices, the frozen
 * `popularity_rank`) and `rec_shop_state`, inside the shop's RLS context on the `raayti_app` role. A
 * per-shop lock keeps one run per shop at a time; a run that cannot get it is skipped (the other run
 * writes the same night's answer).
 */
export default class RecsStatsJob extends Job<RecsStatsPayload> {
    static options = { queue: "recs", maxRetries: 1, timeout: "10m" };

    async execute() {
        const { runShopStats } = await import("#services/recs/runner");
        const tenantId = BigInt(this.payload.tenantId);
        const started = Date.now();
        const [acquired, result] = await lock
            .createLock(`recs-stats:${tenantId}`, "10m")
            .runImmediately(async () => runShopStats(tenantId));
        if (!acquired) {
            logger.info({ tenant_id: String(tenantId) }, "recs-stats: another run holds the shop's lock; skipped");
            return;
        }
        const ms = Date.now() - started;
        const log = { tenant_id: String(tenantId), ms, ...result };
        if (ms > SLOW_RUN_MS) logger.warn(log, "recs-stats: slow shop run");
        else logger.info(log, "recs-stats: shop done");
    }
}
