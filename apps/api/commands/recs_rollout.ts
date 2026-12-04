import { BaseCommand, flags } from "@adonisjs/core/ace";
import type { CommandOptions } from "@adonisjs/core/types/ace";

/**
 * The platform's rollout stage of personal recommendations (`docs/recommendations-reference.md`, D-Q3):
 * a random 20% of shops first, then every shop. Without `--percent` it prints the current stage and
 * how many active shops it reaches; with it, it sets the stage (raising it only ever adds shops).
 * A shop owner can still switch personalization off in the shop's settings.
 *
 *   node ace recs:rollout                 # show
 *   node ace recs:rollout --percent=100   # every shop
 */
export default class RecsRollout extends BaseCommand {
    static commandName = "recs:rollout";
    static description = "Show or set the rollout percent of personal recommendations across shops";

    static options: CommandOptions = { startApp: true };

    @flags.number({ description: "Set the rollout to this percent of shops (0–100)." })
    declare percent?: number;

    async run() {
        const { activeTenantIds } = await import("#services/recs/jobs");
        const { readRolloutPercent, setRolloutPercent, shopInRollout } = await import("#services/recs/rollout");

        const tenants = await activeTenantIds();
        if (this.percent !== undefined) {
            if (!Number.isInteger(this.percent) || this.percent < 0 || this.percent > 100) {
                this.logger.error("--percent must be an integer between 0 and 100.");
                this.exitCode = 1;
                return;
            }
            const before = await readRolloutPercent();
            await setRolloutPercent(this.percent);
            /** Shops that moved in or out: their public profile's `recs_active` changed. */
            const { CacheInvalidation } = await import("#services/cache_invalidation");
            for (const id of tenants) {
                if (shopInRollout(id, before) !== shopInRollout(id, this.percent)) {
                    await CacheInvalidation.recsActivationChanged(id);
                }
            }
        }
        const percent = await readRolloutPercent();
        const reached = tenants.filter((id) => shopInRollout(id, percent)).length;
        this.logger.info(`Personal recommendations: ${percent}% rollout, ${reached} of ${tenants.length} active shop(s).`);
    }
}
