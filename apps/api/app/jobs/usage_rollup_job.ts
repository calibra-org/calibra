import logger from "@adonisjs/core/services/logger";
import lock from "@adonisjs/lock/services/main";
import { Job } from "@adonisjs/queue";

import { UsageRollupService } from "#services/platform/usage_rollup_service";

/**
 * Scheduled nightly (`usage-rollup`, 00:30 Tehran — see `start/schedules.ts`): rolls yesterday and
 * today-so-far into `tenant_usage_daily` via {@link UsageRollupService} under a 15-minute lock.
 * Idempotent — every row is an overwrite.
 */
export default class UsageRollupJob extends Job<Record<string, never>> {
    static options = { queue: "default", maxRetries: 1, timeout: "15m" };

    async execute() {
        const [acquired, days] = await lock
            .createLock("usage-rollup", "15m")
            .runImmediately(() => new UsageRollupService().rollupRecent());
        if (!acquired) {
            logger.info("usage-rollup: another run holds the lock, skipping");
            return;
        }
        logger.info({ days }, "usage-rollup: done");
    }
}
