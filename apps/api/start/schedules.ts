import app from "@adonisjs/core/services/app";
import logger from "@adonisjs/core/services/logger";

/**
 * Registers the control-plane schedules on the queue's built-in scheduler (`queue_schedules`), only
 * in the worker process (`node ace queue:work`) and never under tests. Each schedule has a stable id,
 * so re-registering on every worker boot updates the row instead of duplicating it.
 *
 *   billing-renew    0 1 * * *   BillingRenewJob
 *   billing-dunning  0 9 * * *   BillingDunningJob
 *   usage-rollup     30 0 * * *  UsageRollupJob
 *   domains-recheck  0 3 * * *   DomainsRecheckJob
 *   health-compute   15 * * * *  HealthComputeJob
 *   messages-sweep   every 10 min  MessagesSweepJob (re-dispatch overdue queued messages)
 */
const isWorker = app.getEnvironment() === "console" && process.argv.includes("queue:work");

if (isWorker && !app.inTest) {
    const register = async () => {
        const { default: BillingRenewJob } = await import("#jobs/billing_renew_job");
        const { default: BillingDunningJob } = await import("#jobs/billing_dunning_job");
        await BillingRenewJob.schedule({}).id("billing-renew").cron("0 1 * * *").timezone("Asia/Tehran").run();
        await BillingDunningJob.schedule({}).id("billing-dunning").cron("0 9 * * *").timezone("Asia/Tehran").run();
        const { default: UsageRollupJob } = await import("#jobs/usage_rollup_job");
        const { default: DomainsRecheckJob } = await import("#jobs/domains_recheck_job");
        await UsageRollupJob.schedule({}).id("usage-rollup").cron("30 0 * * *").timezone("Asia/Tehran").run();
        await DomainsRecheckJob.schedule({}).id("domains-recheck").cron("0 3 * * *").timezone("Asia/Tehran").run();
        const { default: HealthComputeJob } = await import("#jobs/health_compute_job");
        await HealthComputeJob.schedule({}).id("health-compute").cron("15 * * * *").timezone("Asia/Tehran").run();
        const { default: MessagesSweepJob } = await import("#jobs/messages_sweep_job");
        await MessagesSweepJob.schedule({}).id("messages-sweep").cron("*/10 * * * *").timezone("Asia/Tehran").run();
    };
    app.ready(() => {
        register().catch((err) => logger.error({ err }, "schedules: registration failed"));
    });
}
