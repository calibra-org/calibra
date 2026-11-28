import { BaseCommand, flags } from "@adonisjs/core/ace";
import type { CommandOptions } from "@adonisjs/core/types/ace";

/**
 * Run the billing automation synchronously — the same services the scheduled jobs call — with an
 * injectable "today" for ops, tests and time travel.
 *
 *   node ace billing:run                      # renew, then dunning, for today (Tehran)
 *   node ace billing:run --date=2026-12-01    # pretend it's that day
 *   node ace billing:run --only=dunning
 */
export default class BillingRun extends BaseCommand {
    static commandName = "billing:run";
    static description = "Run renewals and dunning now (optionally for another date).";

    static options: CommandOptions = { startApp: true };

    @flags.string({ description: "Billing date (YYYY-MM-DD). Default: today in the billing timezone." })
    declare date?: string;

    @flags.string({ description: "Run only `renew` or `dunning`." })
    declare only?: string;

    async run() {
        if (this.date !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(this.date)) {
            this.logger.error("--date must be YYYY-MM-DD");
            this.exitCode = 1;
            return;
        }
        if (this.only !== undefined && this.only !== "renew" && this.only !== "dunning") {
            this.logger.error("--only must be renew or dunning");
            this.exitCode = 1;
            return;
        }
        if (this.only !== "dunning") {
            const { BillingRenewService } = await import("#services/platform/billing_renew_service");
            const summary = await new BillingRenewService().run(this.date);
            this.logger.success(`renew ${summary.today}: ${JSON.stringify(summary)}`);
        }
        if (this.only !== "renew") {
            const { BillingDunningService } = await import("#services/platform/billing_dunning_service");
            const summary = await new BillingDunningService().run(this.date);
            this.logger.success(`dunning ${summary.today}: ${JSON.stringify(summary)}`);
        }
    }
}
