import logger from "@adonisjs/core/services/logger";
import lock from "@adonisjs/lock/services/main";
import { Job } from "@adonisjs/queue";

/**
 * Hourly (`support-lifecycle`), under a lock: the day-3 reminder, day-7 auto-solve, auto-close after
 * 5 days solved, snoozes waking and temporary access expiring (`#services/support/support_jobs#runLifecycle`).
 */
export default class SupportLifecycleJob extends Job<Record<string, never>> {
    static options = { queue: "messages", maxRetries: 0, timeout: "10m" };

    async execute() {
        const { runLifecycle } = await import("#services/support/support_jobs");
        const [acquired, result] = await lock.createLock("support-lifecycle", "10m").runImmediately(() => runLifecycle());
        if (!acquired) return;
        logger.info({ result }, "support-lifecycle done");
    }
}
