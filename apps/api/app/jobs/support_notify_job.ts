import logger from "@adonisjs/core/services/logger";
import { Job } from "@adonisjs/queue";

import type { SupportNotifyPayload } from "#services/support/ticket_notifier";

/**
 * Raayti Support's notification fan-out (`docs/support.md` §4 "Jobs", `SupportNotifyJob`): one
 * moment of one ticket (or one incident update for one shop), run in that shop's tenant context on
 * the runtime role, after the producing transaction committed. Delayed dispatches carry the undo
 * window, the 10-minute unread wait and quiet-hours holds. Never throws: a failed notice must not
 * fail the request that produced it under the sync driver.
 */
export default class SupportNotifyJob extends Job<SupportNotifyPayload> {
    static options = { queue: "messages", maxRetries: 0, timeout: "2m" };

    async execute() {
        const { forEachTenant } = await import("#services/tenant_runner");
        const { runSupportNotify } = await import("#services/support/ticket_notifier");
        try {
            await forEachTenant(() => runSupportNotify(this.payload), this.payload.tenantId);
        } catch (error) {
            logger.error({ err: error, kind: this.payload.kind, tenant_id: this.payload.tenantId }, "support notify failed");
        }
    }
}
