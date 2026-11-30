import logger from "@adonisjs/core/services/logger";
import { Job } from "@adonisjs/queue";

/**
 * Scheduled nightly (`audience-prune`, 04:10 Tehran — see `start/schedules.ts`): drops raw
 * pageviews past 90 days, sessions past 13 months, Web Vitals samples past 30 days and their daily
 * rollups past 13 months (`#services/audience/rollup` `pruneAudience`). The visit rollups stay.
 */
export default class AudiencePruneJob extends Job<Record<string, never>> {
    static options = { queue: "default", maxRetries: 1, timeout: "15m" };

    async execute() {
        const { pruneAudience } = await import("#services/audience/rollup");
        const deleted = await pruneAudience();
        if (deleted.events + deleted.sessions + deleted.vitals + deleted.vitalsDaily > 0)
            logger.info(deleted, "audience-prune: pruned raw analytics");
    }
}
