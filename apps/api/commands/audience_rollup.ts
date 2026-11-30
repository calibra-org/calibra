import { BaseCommand, flags } from "@adonisjs/core/ace";
import type { CommandOptions } from "@adonisjs/core/types/ace";

/**
 * Rebuild the Audience rollup (`analytics_daily`) for a range of Tehran days, every shop or one —
 * the manual twin of the `audience-rollup` schedule (which rebuilds yesterday + today every 15
 * minutes). Idempotent. Days older than the 90-day raw-pageview retention are skipped (their raw
 * data is gone; their rollup rows are kept as they are). `--prune` also applies retention first.
 *
 *   node ace audience:rollup                       # yesterday + today
 *   node ace audience:rollup --days=60             # the last 60 days
 *   node ace audience:rollup --from=2026-11-01 --to=2026-11-30 --tenant=electro
 */
export default class AudienceRollup extends BaseCommand {
    static commandName = "audience:rollup";
    static description = "Rebuild the Audience analytics daily rollup for a range of days (all shops or one)";

    static options: CommandOptions = { startApp: true };

    @flags.number({ description: "Rebuild the last N days including today (default 2).", default: 2 })
    declare days: number;

    @flags.string({ description: "First day (YYYY-MM-DD, Tehran). Overrides --days." })
    declare from?: string;

    @flags.string({ description: "Last day (YYYY-MM-DD, Tehran). Defaults to today." })
    declare to?: string;

    @flags.string({ description: "Only this shop (slug or id)." })
    declare tenant?: string;

    @flags.boolean({ description: "Apply retention (prune old pageviews / sessions) before rolling up.", default: false })
    declare prune: boolean;

    async run() {
        const { DateTime } = await import("luxon");
        const { AUDIENCE_TZ, pruneAudience, rollupAudience } = await import("#services/audience/rollup");
        const { default: db } = await import("@adonisjs/lucid/services/db");

        let tenantId: number | undefined;
        if (this.tenant) {
            const row = await db
                .connection("postgres_admin")
                .from("tenants")
                .where((q) => (/^\d+$/.test(this.tenant!) ? q.where("id", Number(this.tenant)) : q.where("slug", this.tenant!)))
                .first();
            if (!row) return this.fail(`No shop "${this.tenant}".`);
            tenantId = Number(row.id);
        }

        if (this.prune) {
            const pruned = await pruneAudience();
            this.logger.info(
                `Pruned ${pruned.events} pageview(s), ${pruned.sessions} session(s), ${pruned.vitals} vitals sample(s) and ${pruned.vitalsDaily} vitals rollup row(s).`,
            );
        }

        const today = DateTime.now().setZone(AUDIENCE_TZ).startOf("day");
        const to = this.to ?? today.toISODate()!;
        const from = this.from ?? today.minus({ days: Math.max(1, this.days) - 1 }).toISODate()!;
        const result = await rollupAudience(from, to, { tenantId });
        this.logger.success(
            `Rolled up ${result.from} → ${result.to}: ${result.rows} row(s) across ${result.tenants.length} shop(s).`,
        );
    }

    private fail(message: string) {
        this.logger.error(message);
        this.exitCode = 1;
    }
}
