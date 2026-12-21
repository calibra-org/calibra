import logger from "@adonisjs/core/services/logger";
import lock from "@adonisjs/lock/services/main";
import { Job } from "@adonisjs/queue";

/**
 * Daily at 04:30 Tehran (`support-attachments-prune`), under a lock: Support uploads never sent after
 * 24 hours (`#services/support/support_jobs#prunePendingUploads`).
 */
export default class SupportAttachmentsPruneJob extends Job<Record<string, never>> {
    static options = { queue: "messages", maxRetries: 0, timeout: "5m" };

    async execute() {
        const { prunePendingUploads } = await import("#services/support/support_jobs");
        const [acquired, result] = await lock
            .createLock("support-attachments-prune", "5m")
            .runImmediately(() => prunePendingUploads());
        if (!acquired) return;
        logger.info({ result }, "support-attachments-prune done");
    }
}
