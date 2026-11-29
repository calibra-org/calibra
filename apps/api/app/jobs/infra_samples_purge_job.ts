import logger from "@adonisjs/core/services/logger";
import { Job } from "@adonisjs/queue";

/**
 * Scheduled hourly (`infra-samples-purge`, see `start/schedules.ts`): delete Infrastructure
 * time-series samples (`infra_samples` + per-shop `tenant_usage_samples`) older than
 * `SAMPLE_RETENTION_DAYS` (7 days). One `DELETE … WHERE ts < …`
 * served by the BRIN index on `ts`; the hourly cadence keeps each run to ~1/168th of the table.
 */
export default class InfraSamplesPurgeJob extends Job<Record<string, never>> {
    static options = { queue: "default", maxRetries: 0, timeout: "2m" };

    async execute() {
        const { purgeSamples, SAMPLE_RETENTION_DAYS } = await import("#services/infrastructure/samples");
        const { purgeTenantSamples } = await import("#services/infrastructure/tenant_usage");
        const deleted = await purgeSamples();
        const tenantDeleted = await purgeTenantSamples(SAMPLE_RETENTION_DAYS);
        if (deleted + tenantDeleted > 0) logger.debug({ deleted, tenantDeleted }, "infra-samples-purge: pruned old samples");
    }
}
