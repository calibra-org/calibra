import logger from "@adonisjs/core/services/logger";
import { Job } from "@adonisjs/queue";

export interface EvaluateProductAlertsPayload {
    tenantId: number;
    productIds: number[];
}

/**
 * Fulfils the back-in-stock / price-drop alerts waiting on a set of products (dispatched after a
 * stock or price write commits — see `scheduleProductAlerts`). One pass handles a bounded batch in
 * one tenant transaction; when more matching alerts remain it dispatches itself again, so a large
 * fan-out is spread over several short jobs instead of one long transaction. Re-running is safe:
 * fulfilled alerts are no longer active and every message carries a per-alert idempotency key.
 */
export default class EvaluateProductAlertsJob extends Job<EvaluateProductAlertsPayload> {
    static options = { queue: "messages", maxRetries: 2, timeout: "5m" };

    async execute() {
        const { tenantId, productIds } = this.payload;
        const { forEachTenant } = await import("#services/tenant_runner");
        const { evaluateProductAlerts } = await import("#services/product_alerts");
        let more = false;
        await forEachTenant(async () => {
            const result = await evaluateProductAlerts(productIds);
            more = result.more;
            if (result.notified > 0) logger.info({ tenant_id: tenantId, notified: result.notified }, "product alerts fulfilled");
        }, tenantId);
        if (more) await EvaluateProductAlertsJob.dispatch({ tenantId, productIds });
    }
}
