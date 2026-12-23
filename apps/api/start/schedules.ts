import app from "@adonisjs/core/services/app";
import logger from "@adonisjs/core/services/logger";

/**
 * Registers the control-plane schedules on the queue's built-in scheduler (`queue_schedules`), only
 * in the worker process (`node ace queue:work`) and never under tests. Each schedule has a stable id,
 * so re-registering on every worker boot updates the row instead of duplicating it.
 *
 *   trial-lifecycle  40 0 * * *  TrialLifecycleJob (self-serve trial reminders 3 d / 1 d out, then the
 *                                storefront pause; before billing-renew, which converts a trial whose
 *                                post-trial invoice is missing)
 *   billing-renew    0 1 * * *   BillingRenewJob
 *   billing-dunning  0 9 * * *   BillingDunningJob
 *   usage-rollup     30 0 * * *  UsageRollupJob
 *   domains-recheck  0 3 * * *   DomainsRecheckJob
 *   domains-waiting  every 10 min DomainsRecheckJob (only domains added lately that do not work yet)
 *   health-compute   15 * * * *  HealthComputeJob
 *   messages-sweep   every 10 min  MessagesSweepJob (re-dispatch overdue queued messages)
 *   infra-samples-purge  7 * * * *  InfraSamplesPurgeJob (drop Infrastructure samples > 7 days)
 *   product-alerts-sweep 23 * * * * ProductAlertsSweepJob (re-check active back-in-stock / price-drop alerts)
 *   audience-rollup  every 15 min  AudienceRollupJob (rebuild yesterday + today's Audience rollups)
 *   audience-prune   10 4 * * *    AudiencePruneJob (drop pageviews > 90 days, sessions > 13 months)
 *   signup-prune     20 4 * * *    SignupPruneJob (signup OTP rows > 30 days, ledger > 13 months, handoff codes > 1 day)
 *   invitations-sweep 35 * * * *   InvitationsSweepJob (revoke pending team invitations past their expiry)
 *   listing-prices   every minute  ListingPricesJob (re-stamp prices a sale / deal window moved)
 *   storefront-boundaries every minute StorefrontBoundariesJob (revalidate storefront tags of sale / deal / slide windows)
 *   pages-publish    every minute  PagesPublishJob (publish content pages whose scheduled time has come)
 *   posts-publish    every minute  PostsPublishJob (publish blog posts whose scheduled time has come)
 *   recs-dispatch    30 3 * * *    RecsDispatchJob (one delayed RecsStatsJob per shop, spread over 03:30–06:30:
 *                                  product stats + popularity ranks, then the neighbour lists)
 *   recs-prune       45 5 * * *    RecsPruneJob (rec_events > 90 days, price history > 180 days)
 *   recs-rollup      every 15 min  RecsRollupJob (same-visit order attribution, the pooled holdout read)
 *   recs-trend       20 * * * *    RecsTrendJob (hourly trend scores of T2+ shops with activity in the last hour)
 *   ai-sweep         15 * * * *    AiSweepJob (idle grants, expired tokens and plans, used OAuth rows, DCR clients;
 *                                  `docs/mcp.md` §3.6)
 *   mcp-log-prune    40 3 * * *    McpLogPruneJob (MCP request log > 90 days, budgets > 35 days, security events > 180 days)
 *   support-sla-sweep every 2 min SupportSlaSweepJob (Support SLA breach stamps, 75 % warnings, operator alerts,
 *                                  the «still unread» SMS catch-up)
 *   support-lifecycle 5 * * * *   SupportLifecycleJob (day-3 reminder, day-7 auto-solve, auto-close 5 days after
 *                                  solved, snoozes waking, temporary access expiring)
 *   support-stats    0 3 * * *     SupportStatsJob (median first response per priority over 14 days)
 *   support-attachments-prune 30 4 * * * SupportAttachmentsPruneJob (Support uploads never sent after 24 hours)
 *   sales-invoices-sweep every 5 min SalesInvoicesSweepJob (the halfway payment reminder SMS, and paid sales
 *                                  invoices whose listener failed; `docs/invoices.md` §9.3)
 *
 * The `recs-*` jobs (and the per-shop `RecsStatsJob` runs they enqueue, and the on-save
 * `RecsContentJob`) ride the `recs` queue, which
 * only the `recs-worker` container consumes (`queue:work --queue=recs --concurrency=1`): whichever
 * worker claims the due schedule, the job itself lands on that queue.
 */
const isWorker = app.getEnvironment() === "console" && process.argv.includes("queue:work");

if (isWorker && !app.inTest) {
    const register = async () => {
        const { default: TrialLifecycleJob } = await import("#jobs/trial_lifecycle_job");
        await TrialLifecycleJob.schedule({}).id("trial-lifecycle").cron("40 0 * * *").timezone("Asia/Tehran").run();
        const { default: BillingRenewJob } = await import("#jobs/billing_renew_job");
        const { default: BillingDunningJob } = await import("#jobs/billing_dunning_job");
        await BillingRenewJob.schedule({}).id("billing-renew").cron("0 1 * * *").timezone("Asia/Tehran").run();
        await BillingDunningJob.schedule({}).id("billing-dunning").cron("0 9 * * *").timezone("Asia/Tehran").run();
        const { default: UsageRollupJob } = await import("#jobs/usage_rollup_job");
        const { default: DomainsRecheckJob } = await import("#jobs/domains_recheck_job");
        await UsageRollupJob.schedule({}).id("usage-rollup").cron("30 0 * * *").timezone("Asia/Tehran").run();
        await DomainsRecheckJob.schedule({}).id("domains-recheck").cron("0 3 * * *").timezone("Asia/Tehran").run();
        await DomainsRecheckJob.schedule({ waitingOnly: true })
            .id("domains-waiting")
            .cron("*/10 * * * *")
            .timezone("Asia/Tehran")
            .run();
        const { default: HealthComputeJob } = await import("#jobs/health_compute_job");
        await HealthComputeJob.schedule({}).id("health-compute").cron("15 * * * *").timezone("Asia/Tehran").run();
        const { default: MessagesSweepJob } = await import("#jobs/messages_sweep_job");
        await MessagesSweepJob.schedule({}).id("messages-sweep").cron("*/10 * * * *").timezone("Asia/Tehran").run();
        const { default: InfraSamplesPurgeJob } = await import("#jobs/infra_samples_purge_job");
        await InfraSamplesPurgeJob.schedule({}).id("infra-samples-purge").cron("7 * * * *").timezone("Asia/Tehran").run();
        const { default: ProductAlertsSweepJob } = await import("#jobs/product_alerts_sweep_job");
        await ProductAlertsSweepJob.schedule({}).id("product-alerts-sweep").cron("23 * * * *").timezone("Asia/Tehran").run();
        const { default: AudienceRollupJob } = await import("#jobs/audience_rollup_job");
        const { default: AudiencePruneJob } = await import("#jobs/audience_prune_job");
        await AudienceRollupJob.schedule({}).id("audience-rollup").cron("*/15 * * * *").timezone("Asia/Tehran").run();
        await AudiencePruneJob.schedule({}).id("audience-prune").cron("10 4 * * *").timezone("Asia/Tehran").run();
        const { default: SignupPruneJob } = await import("#jobs/signup_prune_job");
        await SignupPruneJob.schedule({}).id("signup-prune").cron("20 4 * * *").timezone("Asia/Tehran").run();
        const { default: InvitationsSweepJob } = await import("#jobs/invitations_sweep_job");
        await InvitationsSweepJob.schedule({}).id("invitations-sweep").cron("35 * * * *").timezone("Asia/Tehran").run();
        const { default: ListingPricesJob } = await import("#jobs/listing_prices_job");
        await ListingPricesJob.schedule({}).id("listing-prices").cron("* * * * *").timezone("Asia/Tehran").run();
        const { default: StorefrontBoundariesJob } = await import("#jobs/storefront_boundaries_job");
        await StorefrontBoundariesJob.schedule({}).id("storefront-boundaries").cron("* * * * *").timezone("Asia/Tehran").run();
        const { default: PagesPublishJob } = await import("#jobs/pages_publish_job");
        await PagesPublishJob.schedule({}).id("pages-publish").cron("* * * * *").timezone("Asia/Tehran").run();
        const { default: PostsPublishJob } = await import("#jobs/posts_publish_job");
        await PostsPublishJob.schedule({}).id("posts-publish").cron("* * * * *").timezone("Asia/Tehran").run();
        const { default: RecsDispatchJob } = await import("#jobs/recs_dispatch_job");
        const { default: RecsPruneJob } = await import("#jobs/recs_prune_job");
        await RecsDispatchJob.schedule({}).id("recs-dispatch").cron("30 3 * * *").timezone("Asia/Tehran").run();
        await RecsPruneJob.schedule({}).id("recs-prune").cron("45 5 * * *").timezone("Asia/Tehran").run();
        const { default: RecsRollupJob } = await import("#jobs/recs_rollup_job");
        await RecsRollupJob.schedule({}).id("recs-rollup").cron("*/15 * * * *").timezone("Asia/Tehran").run();
        const { default: RecsTrendJob } = await import("#jobs/recs_trend_job");
        await RecsTrendJob.schedule({}).id("recs-trend").cron("20 * * * *").timezone("Asia/Tehran").run();
        const { default: AiSweepJob } = await import("#jobs/ai_sweep_job");
        const { default: McpLogPruneJob } = await import("#jobs/mcp_log_prune_job");
        await AiSweepJob.schedule({}).id("ai-sweep").cron("15 * * * *").timezone("Asia/Tehran").run();
        await McpLogPruneJob.schedule({}).id("mcp-log-prune").cron("40 3 * * *").timezone("Asia/Tehran").run();
        const { default: SupportSlaSweepJob } = await import("#jobs/support_sla_sweep_job");
        const { default: SupportLifecycleJob } = await import("#jobs/support_lifecycle_job");
        const { default: SupportStatsJob } = await import("#jobs/support_stats_job");
        const { default: SupportAttachmentsPruneJob } = await import("#jobs/support_attachments_prune_job");
        await SupportSlaSweepJob.schedule({}).id("support-sla-sweep").cron("*/2 * * * *").timezone("Asia/Tehran").run();
        await SupportLifecycleJob.schedule({}).id("support-lifecycle").cron("5 * * * *").timezone("Asia/Tehran").run();
        await SupportStatsJob.schedule({}).id("support-stats").cron("0 3 * * *").timezone("Asia/Tehran").run();
        await SupportAttachmentsPruneJob.schedule({})
            .id("support-attachments-prune")
            .cron("30 4 * * *")
            .timezone("Asia/Tehran")
            .run();
        const { default: SalesInvoicesSweepJob } = await import("#jobs/sales_invoices_sweep_job");
        await SalesInvoicesSweepJob.schedule({}).id("sales-invoices-sweep").cron("*/5 * * * *").timezone("Asia/Tehran").run();
    };

    /**
     * Worker heartbeat for the console's Infrastructure section: one `worker.heartbeat` sample per
     * minute per worker container (label = hostname, i.e. the container id), so "last seen" is a
     * single indexed lookup and a silent worker shows up as a stale timestamp. Best effort.
     */
    const queuesArg = process.argv.find((arg) => arg.startsWith("--queue="))?.slice("--queue=".length) ?? "default";
    const beat = async () => {
        try {
            const { writeSamples } = await import("#services/infrastructure/samples");
            const { hostname } = await import("node:os");
            await writeSamples([
                { key: "worker.heartbeat", value: process.pid, labels: { worker: hostname(), queues: queuesArg } },
            ]);
        } catch (err) {
            logger.debug({ err }, "schedules: worker heartbeat failed");
        }
    };
    const heartbeat = setInterval(() => void beat(), 60_000);
    heartbeat.unref();
    app.terminating(() => clearInterval(heartbeat));

    /**
     * Re-assert the schedules every 15 minutes too, not only at boot: registration upserts by id,
     * so repeating it is free, and a schedules table emptied under a running worker (a database
     * reset, a restore) heals on its own instead of silently stopping every cron job until the
     * next deploy.
     */
    const reassert = setInterval(
        () => void register().catch((err) => logger.error({ err }, "schedules: re-registration failed")),
        15 * 60_000,
    );
    reassert.unref();
    app.terminating(() => clearInterval(reassert));

    app.ready(() => {
        register().catch((err) => logger.error({ err }, "schedules: registration failed"));
        void beat();
    });
}
