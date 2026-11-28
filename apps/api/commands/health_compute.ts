import { BaseCommand, flags } from "@adonisjs/core/ace";
import type { CommandOptions } from "@adonisjs/core/types/ace";

/**
 * Score shop health now — the same sweep the hourly `health-compute` schedule runs (every
 * non-archived shop, today's snapshot overwritten, 180-day pruning), or one shop with `--tenant`.
 * Run once after deploying the health migrations (after `usage:backfill`).
 *
 *   node ace health:compute
 *   node ace health:compute --tenant=12
 */
export default class HealthCompute extends BaseCommand {
    static commandName = "health:compute";
    static description = "Compute shop health scores now (all live shops, or one with --tenant).";

    static options: CommandOptions = { startApp: true };

    @flags.number({ description: "Only this tenant id." })
    declare tenant?: number;

    async run() {
        const { HealthScoreService } = await import("#services/platform/health_score_service");
        const service = new HealthScoreService();
        if (this.tenant !== undefined) {
            const result = await service.recompute(this.tenant);
            if (!result) {
                this.logger.error(`tenant ${this.tenant} not found`);
                this.exitCode = 1;
                return;
            }
            this.logger.success(`tenant ${this.tenant}: ${result.score ?? "—"} (${result.band})`);
            return;
        }
        const summary = await service.runAll();
        this.logger.success(`health:compute scored ${summary.computed} shop(s), pruned ${summary.pruned} snapshot(s)`);
    }
}
