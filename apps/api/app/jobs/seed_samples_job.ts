import logger from "@adonisjs/core/services/logger";
import { exponentialBackoff, Job } from "@adonisjs/queue";

export interface SeedSamplesPayload {
    /** Tenant id as a string (bigint-safe in the JSON payload). */
    tenantId: string;
}

/**
 * Seeds the sample data of a shop whose creation request could not (`docs/samples.md`). Safe to run
 * any number of times: a shop that is no longer `pending` is left alone.
 */
export default class SeedSamplesJob extends Job<SeedSamplesPayload> {
    static options = {
        queue: "default",
        retry: { maxRetries: 4, backoff: exponentialBackoff({ baseDelay: "5s", maxDelay: "1m" }) },
        timeout: "2m",
    };

    async execute() {
        const { SampleDataService } = await import("#services/samples/sample_data_service");
        const outcome = await SampleDataService.seed(BigInt(this.payload.tenantId));
        if (outcome === "pending")
            throw new Error(`samples of tenant ${this.payload.tenantId} are being seeded elsewhere; retrying`);
    }

    async failed(error: Error) {
        logger.error({ err: error, tenant_id: this.payload.tenantId }, "sample seeding gave up");
        const { SampleDataService } = await import("#services/samples/sample_data_service");
        await SampleDataService.markFailed(BigInt(this.payload.tenantId));
    }
}
