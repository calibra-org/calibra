import logger from "@adonisjs/core/services/logger";
import lock from "@adonisjs/lock/services/main";
import { Job } from "@adonisjs/queue";

/**
 * Every 2 minutes (`support-sla-sweep`), under a lock: Raayti Support's SLA breach stamps, 75 % warnings,
 * operator alerts and the unread-SMS catch-up (`#services/support/support_jobs#sweepSla`).
 */
export default class SupportSlaSweepJob extends Job<Record<string, never>> {
    static options = { queue: "messages", maxRetries: 0, timeout: "2m" };

    async execute() {
        const { sweepSla } = await import("#services/support/support_jobs");
        const [acquired, result] = await lock.createLock("support-sla-sweep", "2m").runImmediately(() => sweepSla());
        if (!acquired) return;
        logger.info({ result }, "support-sla-sweep done");
    }
}
