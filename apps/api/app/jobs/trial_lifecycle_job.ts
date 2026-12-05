import logger from "@adonisjs/core/services/logger";
import lock from "@adonisjs/lock/services/main";
import { Job } from "@adonisjs/queue";

import { TrialService } from "#services/platform/trial_service";

/**
 * Scheduled nightly (`trial-lifecycle`, 00:40 Tehran, before `billing-renew` at 01:00; see
 * `start/schedules.ts`). Runs {@link TrialService} under a 15-minute lock so two workers never text
 * or pause at once; a run that can't take the lock is skipped. Every step is stamped, so a retry is safe.
 */
export default class TrialLifecycleJob extends Job<Record<string, never>> {
    static options = { queue: "default", maxRetries: 1, timeout: "15m" };

    async execute() {
        const [acquired, summary] = await lock
            .createLock("trial-lifecycle", "15m")
            .runImmediately(() => new TrialService().run());
        if (!acquired) {
            logger.info("trial-lifecycle: another run holds the lock, skipping");
            return;
        }
        if (summary.reminded + summary.paused > 0) logger.info({ summary }, "trial-lifecycle: done");
    }
}
