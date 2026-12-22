import logger from "@adonisjs/core/services/logger";
import { exponentialBackoff, Job } from "@adonisjs/queue";

export interface RetireSampleOrdersPayload {
    /** Tenant id as a string (bigint-safe in the JSON payload). */
    tenantId: string;
}

/**
 * Deletes a shop's sample orders and customers once it has a real order (`docs/samples.md`). Reads the
 * committed rows and decides again, so a dispatch that was too early changes nothing.
 */
export default class RetireSampleOrdersJob extends Job<RetireSampleOrdersPayload> {
    static options = {
        queue: "default",
        retry: { maxRetries: 4, backoff: exponentialBackoff({ baseDelay: "5s", maxDelay: "5m" }) },
        timeout: "1m",
    };

    async execute() {
        const { forEachTenant } = await import("#services/tenant_runner");
        const { SampleDataService } = await import("#services/samples/sample_data_service");
        await forEachTenant(async () => {
            await SampleDataService.retireOrders();
        }, Number(this.payload.tenantId));
    }

    async failed(error: Error) {
        logger.error(
            { err: error, tenant_id: this.payload.tenantId },
            "sample orders not retired; the next real order tries again",
        );
    }
}
