import { BaseCommand, flags } from "@adonisjs/core/ace";
import type { CommandOptions } from "@adonisjs/core/types/ace";

/**
 * LOCAL DEV ONLY — backfill realistic synthetic Audience traffic for the demo shops over the last
 * `--days` (default 60), then rebuild their rollups. See `#services/dev_demo_audience/backfill` for
 * the mix. Refuses to run in production; never wired into seeders, CI, Docker, spin or deploys.
 * Re-runs replace only the synthetic rows; real collected visits stay.
 *
 *   node ace dev:audience-backfill                    # every shop
 *   node ace dev:audience-backfill --tenant=electro --days=60
 */
export default class DevAudienceBackfill extends BaseCommand {
    static commandName = "dev:audience-backfill";
    static description = "LOCAL DEV ONLY — synthetic Audience analytics traffic for the demo shops";

    static options: CommandOptions = { startApp: true };

    @flags.string({ description: "Only this shop (slug or id). Default: every shop." })
    declare tenant?: string;

    @flags.number({ description: "Days of history to generate, ending today (max 90 — the raw-data retention).", default: 60 })
    declare days: number;

    @flags.number({ description: "Average visits per day before seasonality (default: varies per shop, ~110–185)." })
    declare visits?: number;

    async run() {
        const { default: app } = await import("@adonisjs/core/services/app");
        if (app.inProduction || process.env.NODE_ENV === "production") {
            this.logger.error(`${DevAudienceBackfill.commandName} is local-development only and refuses to run in production.`);
            this.exitCode = 1;
            return;
        }
        const days = Math.min(90, Math.max(1, Math.floor(this.days)));
        const { default: db } = await import("@adonisjs/lucid/services/db");
        const { backfillShop } = await import("#services/dev_demo_audience/backfill");

        const query = db.connection("postgres_admin").from("tenants").whereNull("deleted_at").orderBy("id");
        if (this.tenant) {
            if (/^\d+$/.test(this.tenant)) query.where("id", Number(this.tenant));
            else query.where("slug", this.tenant);
        }
        const tenants = (await query.select("id", "slug")) as Array<{ id: string | number; slug: string }>;
        if (tenants.length === 0) {
            this.logger.error(this.tenant ? `No shop "${this.tenant}".` : "No shops.");
            this.exitCode = 1;
            return;
        }
        for (const tenant of tenants) {
            const result = await backfillShop(Number(tenant.id), { days, dailyVisits: this.visits });
            this.logger.success(
                `${tenant.slug}: ${result.sessions} visits, ${result.pageviews} pageviews, ${result.vitals} vitals samples, ${result.orders} orders linked over ${days} days.`,
            );
        }
    }
}
