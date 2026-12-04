import logger from "@adonisjs/core/services/logger";
import lock from "@adonisjs/lock/services/main";
import { Job } from "@adonisjs/queue";

export interface RecsContentPayload {
    /** Tenant id as a string (bigint-safe in the JSON payload). */
    tenantId: string;
    productIds: number[];
}

/**
 * `recs-content` (`docs/recommendations.md` §4.10, §6.4): content lists for just-saved products, so a
 * new product has a "similar" list within about a minute. Queued by `queueRecsContent` (coalesced per
 * shop), on the `recs` queue, inside the shop's RLS context. Skipped while the shop's nightly run holds
 * its lock (that run writes the same lists).
 */
export default class RecsContentJob extends Job<RecsContentPayload> {
    static options = { queue: "recs", maxRetries: 1, timeout: "5m" };

    async execute() {
        const { refreshContentLists } = await import("#services/recs/content_refresh");
        const { forEachTenant } = await import("#services/tenant_runner");
        const tenantId = BigInt(this.payload.tenantId);
        const [acquired] = await lock.createLock(`recs-stats:${tenantId}`, "10m").runImmediately(async () => {
            await forEachTenant(async () => {
                const written = await refreshContentLists(this.payload.productIds);
                logger.info({ tenant_id: String(tenantId), written }, "recs-content: lists written");
            }, Number(tenantId));
        });
        if (!acquired)
            logger.info({ tenant_id: String(tenantId) }, "recs-content: the shop's nightly run is in progress; skipped");
    }
}
