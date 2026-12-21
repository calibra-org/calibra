import logger from "@adonisjs/core/services/logger";
import lock from "@adonisjs/lock/services/main";
import { Job } from "@adonisjs/queue";

/**
 * Daily at 03:00 Tehran (`support-stats`), under a lock: the median first response per priority over 14
 * days, read by the shop's expected-reply line (`#services/support/support_jobs#computeResponseStats`).
 */
export default class SupportStatsJob extends Job<Record<string, never>> {
    static options = { queue: "messages", maxRetries: 0, timeout: "5m" };

    async execute() {
        const { computeResponseStats } = await import("#services/support/support_jobs");
        const [acquired, result] = await lock.createLock("support-stats", "5m").runImmediately(() => computeResponseStats());
        if (!acquired) return;
        logger.info({ result }, "support-stats done");
    }
}
