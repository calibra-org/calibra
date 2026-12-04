import logger from "@adonisjs/core/services/logger";
import lock from "@adonisjs/lock/services/main";
import { Job } from "@adonisjs/queue";

/**
 * `recs-trend` (hourly at :20 Tehran, `start/schedules.ts`): refreshes the "Trending this week"
 * score (`product_stats.trend`) of T2+ shops that had product views, cart adds or orders in the last
 * hour (`docs/recommendations.md` §4.3, §6.4, P2.2). Smaller shops keep the nightly score: their
 * windows are 3 vs 28 days, an hour moves nothing. Each shop runs under its RLS context and skips
 * itself while its nightly run holds the shop's lock. Rides the `recs` queue.
 */
export default class RecsTrendJob extends Job<Record<string, never>> {
    static options = { queue: "recs", maxRetries: 0, timeout: "10m" };

    async execute() {
        const { refreshTrendingShops } = await import("#services/recs/runner");
        await lock.createLock("recs-trend", "10m").runImmediately(async () => {
            const refreshed = await refreshTrendingShops();
            if (refreshed > 0) logger.info({ shops: refreshed }, "recs-trend: trend scores refreshed");
        });
    }
}
