import logger from "@adonisjs/core/services/logger";
import { Job } from "@adonisjs/queue";

/**
 * Scheduled nightly (`signup-prune`, 04:20 Tehran, see `start/schedules.ts`): drops signup OTP rows
 * past 30 days, ledger rows past 13 months and spent or expired handoff codes past a day
 * (`#services/platform/signup_prune`).
 */
export default class SignupPruneJob extends Job<Record<string, never>> {
    static options = { queue: "default", maxRetries: 1, timeout: "5m" };

    async execute() {
        const { pruneSignupData } = await import("#services/platform/signup_prune");
        const deleted = await pruneSignupData();
        if (deleted.verifications + deleted.signups + deleted.handoffs > 0)
            logger.info(deleted, "signup-prune: pruned signup data");
    }
}
