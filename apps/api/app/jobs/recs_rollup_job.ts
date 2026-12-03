import logger from "@adonisjs/core/services/logger";
import lock from "@adonisjs/lock/services/main";
import { Job } from "@adonisjs/queue";

/**
 * `recs-rollup` (every 15 minutes, `start/schedules.ts`): same-visit order attribution into
 * `rec_daily` for yesterday and today, per shop under its RLS context, then the pooled holdout read
 * across shops and a bust of every shop's Recommendations card (`#services/recs/report`). Locked, so
 * an overlapping run is skipped rather than doubled.
 */
export default class RecsRollupJob extends Job<Record<string, never>> {
    static options = { queue: "recs", maxRetries: 0, timeout: "10m" };

    async execute() {
        const { rollupRecs } = await import("#services/recs/report");
        const [acquired, result] = await lock.createLock("recs-rollup", "10m").runImmediately(() => rollupRecs());
        if (!acquired) {
            logger.info("recs-rollup: another run holds the lock, skipping");
            return;
        }
        logger.debug({ shops: result?.shops, status: result?.platform.status }, "recs-rollup: done");
    }
}
