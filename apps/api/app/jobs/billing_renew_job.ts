import logger from "@adonisjs/core/services/logger";
import lock from "@adonisjs/lock/services/main";
import { Job } from "@adonisjs/queue";

import { BillingRenewService } from "#services/platform/billing_renew_service";

/**
 * Scheduled daily (`billing-renew`, 01:00 Tehran — see `start/schedules.ts`). Runs
 * {@link BillingRenewService} under a 15-minute lock so two workers never renew at once; a run that
 * can't take the lock is skipped and logged. The service is idempotent, so a retry is safe.
 */
export default class BillingRenewJob extends Job<Record<string, never>> {
    static options = { queue: "default", maxRetries: 1, timeout: "15m" };

    async execute() {
        const [acquired, summary] = await lock
            .createLock("billing-renew", "15m")
            .runImmediately(() => new BillingRenewService().run());
        if (!acquired) {
            logger.info("billing-renew: another run holds the lock, skipping");
            return;
        }
        logger.info({ summary }, "billing-renew: done");
    }
}
