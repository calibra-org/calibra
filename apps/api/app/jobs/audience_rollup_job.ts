import logger from "@adonisjs/core/services/logger";
import lock from "@adonisjs/lock/services/main";
import { Job } from "@adonisjs/queue";

/**
 * Scheduled every 15 minutes (`audience-rollup`, see `start/schedules.ts`): rebuilds yesterday and
 * today's `analytics_daily` rows for every shop from sessions + pageviews and busts each shop's
 * Audience cache. Idempotent (delete + insert per day) and serialised by a lock, so an overlapping
 * run is skipped rather than doubled.
 */
export default class AudienceRollupJob extends Job<Record<string, never>> {
    static options = { queue: "default", maxRetries: 0, timeout: "10m" };

    async execute() {
        const { rollupRecentAudience } = await import("#services/audience/rollup");
        const [acquired, result] = await lock.createLock("audience-rollup", "10m").runImmediately(() => rollupRecentAudience());
        if (!acquired) {
            logger.info("audience-rollup: another run holds the lock, skipping");
            return;
        }
        logger.debug({ ...result }, "audience-rollup: done");
    }
}
