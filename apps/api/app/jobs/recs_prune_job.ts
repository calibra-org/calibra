import logger from "@adonisjs/core/services/logger";
import lock from "@adonisjs/lock/services/main";
import { Job } from "@adonisjs/queue";

/**
 * `recs-prune` (05:45 Tehran, `start/schedules.ts`): the recommendations retention pass for every
 * shop, each under its own RLS context (`#services/recs/jobs` `pruneShopRecs`): `rec_events` past
 * 90 days, price history past 180 days (keeping each product's price at the cutoff), stats of
 * deleted products (`docs/recommendations-reference.md`).
 */
export default class RecsPruneJob extends Job<Record<string, never>> {
    static options = { queue: "recs", maxRetries: 1, timeout: "15m" };

    async execute() {
        const { pruneAllShops } = await import("#services/recs/runner");
        await lock.createLock("recs-prune", "15m").runImmediately(async () => {
            const totals = await pruneAllShops();
            if (totals.recEvents + totals.priceChanges + totals.productStats > 0) {
                logger.info(totals, "recs-prune: pruned recommendation data");
            }
        });
    }
}
