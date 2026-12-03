import { BaseCommand, flags } from "@adonisjs/core/ace";
import type { CommandOptions } from "@adonisjs/core/types/ace";

/**
 * Run the recommendation jobs now, in this process, instead of waiting for the night: the manual
 * twin of `recs-dispatch` / `recs-stats` / `recs-prune` (`start/schedules.ts`). Every shop body runs
 * under its own RLS context on the `raayti_app` role. Also the restore step: after a backup restore
 * (`product_stats` and `rec_shop_state` are left out of the dump), `node ace recs:run` rebuilds them.
 *
 *   node ace recs:run                       # stats for every active shop
 *   node ace recs:run --tenant=electro      # one shop
 *   node ace recs:run --prune               # retention first, then stats
 *   node ace recs:run --prune --no-stats    # retention only
 */
export default class RecsRun extends BaseCommand {
    static commandName = "recs:run";
    static description = "Run the recommendations nightly jobs now (product stats, popularity ranks, retention)";

    static options: CommandOptions = { startApp: true };

    @flags.string({ description: "Only this shop (slug or id)." })
    declare tenant?: string;

    @flags.boolean({ description: "Recompute product stats and popularity ranks.", default: true })
    declare stats: boolean;

    @flags.boolean({ description: "Apply retention (rec events, price history) first.", default: false })
    declare prune: boolean;

    async run() {
        const { default: db } = await import("@adonisjs/lucid/services/db");
        const { activeTenantIds } = await import("#services/recs/jobs");
        const { pruneAllShops, runShopStats } = await import("#services/recs/runner");

        let tenants: bigint[];
        if (this.tenant) {
            const row = await db
                .connection("postgres_admin")
                .from("tenants")
                .where((q) => (/^\d+$/.test(this.tenant!) ? q.where("id", Number(this.tenant)) : q.where("slug", this.tenant!)))
                .first();
            if (!row) {
                this.logger.error(`No shop "${this.tenant}".`);
                this.exitCode = 1;
                return;
            }
            tenants = [BigInt(row.id)];
        } else {
            tenants = await activeTenantIds();
        }

        if (this.prune) {
            let total = { recEvents: 0, priceChanges: 0, productStats: 0 };
            for (const tenantId of tenants) {
                const pruned = await pruneAllShops(new Date(), Number(tenantId));
                total = {
                    recEvents: total.recEvents + pruned.recEvents,
                    priceChanges: total.priceChanges + pruned.priceChanges,
                    productStats: total.productStats + pruned.productStats,
                };
            }
            this.logger.info(
                `Pruned ${total.recEvents} rec event(s), ${total.priceChanges} price change(s), ${total.productStats} stale stat row(s).`,
            );
        }

        if (this.stats) {
            for (const tenantId of tenants) {
                const started = Date.now();
                const result = await runShopStats(tenantId);
                this.logger.success(
                    `Shop ${tenantId}: ${result.products} product(s) ranked by ${result.rankedBy}, tier T${result.tier}` +
                        `${result.ranksChanged ? ", ranks changed" : ""} (${Date.now() - started} ms).`,
                );
            }
        }
    }
}
