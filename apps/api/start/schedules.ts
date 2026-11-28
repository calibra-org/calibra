import app from "@adonisjs/core/services/app";
import logger from "@adonisjs/core/services/logger";

/**
 * Registers the control-plane schedules on the queue's built-in scheduler (`queue_schedules`), only
 * in the worker process (`node ace queue:work`) and never under tests. Each schedule has a stable id,
 * so re-registering on every worker boot updates the row instead of duplicating it. Seams for the
 * later milestones (usage rollup, domain recheck, health) register here too.
 *
 *   billing-renew    0 1 * * *   BillingRenewJob
 *   billing-dunning  0 9 * * *   BillingDunningJob
 */
const isWorker = app.getEnvironment() === "console" && process.argv.includes("queue:work");

if (isWorker && !app.inTest) {
    const register = async () => {
        const { default: BillingRenewJob } = await import("#jobs/billing_renew_job");
        const { default: BillingDunningJob } = await import("#jobs/billing_dunning_job");
        await BillingRenewJob.schedule({}).id("billing-renew").cron("0 1 * * *").timezone("Asia/Tehran").run();
        await BillingDunningJob.schedule({}).id("billing-dunning").cron("0 9 * * *").timezone("Asia/Tehran").run();
    };
    app.ready(() => {
        register().catch((err) => logger.error({ err }, "schedules: registration failed"));
    });
}
