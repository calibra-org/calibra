import { Job } from "@adonisjs/queue";

import { withJobTenantContext } from "#jobs/with_job_tenant_context";
import { recordQueueJobOutcome } from "#services/metrics/domain_metrics";
import { type RunOrderExportOptions, runOrderExport } from "#services/order_export/order_export_runner";

/**
 * Background shell around {@link runOrderExport} for orders CSV exports above the synchronous
 * ceiling. Same posture as {@link RunExportJob}: the `exports` queue, no retries (a failed run
 * leaves the row `failed` and the operator re-runs it), a 1h timeout, and the tenant context
 * discovered from the owning `order_exports` row.
 */
export default class RunOrderExportJob extends Job<RunOrderExportOptions> {
    static options = {
        queue: "exports",
        maxRetries: 0,
        timeout: "1h",
    };

    async execute() {
        const startedAt = process.hrtime.bigint();
        try {
            await withJobTenantContext("order_exports", this.payload.exportId, () => runOrderExport(this.payload));
            recordQueueJobOutcome("exports", "completed", Number(process.hrtime.bigint() - startedAt) / 1e9);
        } catch (err) {
            recordQueueJobOutcome("exports", "failed", Number(process.hrtime.bigint() - startedAt) / 1e9);
            throw err;
        }
    }
}
