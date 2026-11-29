import logger from "@adonisjs/core/services/logger";
import lock from "@adonisjs/lock/services/main";
import { Job } from "@adonisjs/queue";

/**
 * Scheduled every 10 minutes (`messages-sweep`, see `start/schedules.ts`), under a lock:
 *
 * 1. Re-dispatches `queued` message deliveries that are overdue — a quiet-hours release, retry or
 *    fresh send whose queue job was lost (worker crash mid-job, wiped queue table). The outbox row
 *    is the source of truth, so a held SMS goes out after a restart even if its delayed job did not
 *    survive. Duplicate dispatches are harmless: the send job locks the row and skips anything no
 *    longer `queued`.
 * 2. Polls delivery status for recent `sent` SMS on gateways without push reports (SMS.ir, Ghasedak).
 */
export default class MessagesSweepJob extends Job<Record<string, never>> {
    static options = { queue: "messages", maxRetries: 0, timeout: "5m" };

    async execute() {
        const { messagingService } = await import("#services/messaging/messaging_service");
        const [acquired, result] = await lock.createLock("messages-sweep", "8m").runImmediately(async () => ({
            redispatched: await messagingService.sweepOverdue(),
            polled: await messagingService.pollPendingStatuses(),
        }));
        if (!acquired || !result) return;
        if (result.redispatched > 0)
            logger.warn({ count: result.redispatched }, "messages-sweep: re-dispatched overdue deliveries");
        if (result.polled > 0) logger.info({ count: result.polled }, "messages-sweep: delivery statuses settled by polling");
    }
}
