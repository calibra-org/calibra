import { BaseCommand, flags } from "@adonisjs/core/ace";
import type { CommandOptions } from "@adonisjs/core/types/ace";
import { DateTime } from "luxon";

/**
 * Populate `tenant_usage_daily` history: `orders` + `gmv` for each of the last N Tehran days, and
 * the point-in-time gauges (products, owners, storage) for today only. Idempotent (overwrites), so
 * it is safe to re-run after a deploy or a data fix.
 *
 *   node ace usage:backfill            # 90 days
 *   node ace usage:backfill --days=30
 */
export default class UsageBackfill extends BaseCommand {
    static commandName = "usage:backfill";
    static description = "Roll up per-tenant daily usage (orders, GMV) for the last N days.";

    static options: CommandOptions = { startApp: true };

    @flags.number({ description: "How many days back to roll up (default 90, max 730)." })
    declare days?: number;

    async run() {
        const days = this.days ?? 90;
        if (!Number.isInteger(days) || days < 1 || days > 730) {
            this.logger.error("--days must be an integer between 1 and 730");
            this.exitCode = 1;
            return;
        }
        const { UsageRollupService } = await import("#services/platform/usage_rollup_service");
        const service = new UsageRollupService();
        const today = DateTime.now().setZone("Asia/Tehran").startOf("day");
        for (let offset = days - 1; offset >= 0; offset -= 1) {
            const day = today.minus({ days: offset }).toISODate()!;
            await service.rollupDay(day, { gauges: offset === 0 });
        }
        this.logger.success(`usage:backfill rolled up ${days} day(s) ending ${today.toISODate()}`);
    }
}
