import logger from "@adonisjs/core/services/logger";

import type Order from "#models/order";
import { onCommit } from "#services/cache_invalidation";
import { SampleDataService } from "#services/samples/sample_data_service";
import { isSampleOrder } from "#services/samples/sample_kinds";

/**
 * Listener of `order:placed` and `order:status_changed`: a shop that still shows sample orders gets
 * the job that retires them, after the commit. The events fire inside the checkout's transaction and
 * before the order knows whether the staff placed it, so the job decides, not this. Never throws into
 * the checkout.
 */
export async function scheduleSampleRetirement(order: Order): Promise<void> {
    if (isSampleOrder(order)) return;
    try {
        if (!(await SampleDataService.hasPeople())) return;
        const tenantId = String(order.tenantId);
        onCommit(async () => {
            const { default: RetireSampleOrdersJob } = await import("#jobs/retire_sample_orders_job");
            await RetireSampleOrdersJob.dispatch({ tenantId });
        });
    } catch (error) {
        logger.error({ err: error, order_id: String(order.id) }, "sample retirement not scheduled");
    }
}
