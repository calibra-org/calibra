import logger from "@adonisjs/core/services/logger";
import lock from "@adonisjs/lock/services/main";
import { Job } from "@adonisjs/queue";

import { BillingDunningService } from "#services/platform/billing_dunning_service";

/**
 * Scheduled daily (`billing-dunning`, 09:00 Tehran — see `start/schedules.ts`): reconcile, flag
 * shops due for suspension, and send the reminder cadence via {@link BillingDunningService}, under a
 * 15-minute lock. Idempotent — reminders are recorded per invoice + offset and never double-send.
 */
export default class BillingDunningJob extends Job<Record<string, never>> {
    static options = { queue: "default", maxRetries: 1, timeout: "15m" };

    async execute() {
        const [acquired, summary] = await lock
            .createLock("billing-dunning", "15m")
            .runImmediately(() => new BillingDunningService().run());
        if (!acquired) {
            logger.info("billing-dunning: another run holds the lock, skipping");
            return;
        }
        logger.info({ summary }, "billing-dunning: done");
    }
}
