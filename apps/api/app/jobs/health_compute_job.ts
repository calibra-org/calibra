import logger from "@adonisjs/core/services/logger";
import lock from "@adonisjs/lock/services/main";
import { Job } from "@adonisjs/queue";

import { HealthScoreService } from "#services/platform/health_score_service";

/**
 * Scheduled hourly (`health-compute`, minute 15 — see `start/schedules.ts`): scores every
 * non-archived shop in batches of 50 via {@link HealthScoreService}, overwrites today's snapshot and
 * prunes snapshots older than 180 days, under a 15-minute lock. Idempotent by construction.
 */
export default class HealthComputeJob extends Job<Record<string, never>> {
    static options = { queue: "default", maxRetries: 1, timeout: "15m" };

    async execute() {
        const [acquired, summary] = await lock
            .createLock("health-compute", "15m")
            .runImmediately(() => new HealthScoreService().runAll());
        if (!acquired) {
            logger.info("health-compute: another run holds the lock, skipping");
            return;
        }
        logger.info({ summary }, "health-compute: done");
    }
}
