import { BaseCommand, flags } from "@adonisjs/core/ace";
import type { CommandOptions } from "@adonisjs/core/types/ace";

/**
 * **LOCAL DEVELOPMENT ONLY.** Give the demo shops realistic shipping: electro keeps its scheduled
 * own courier (Tehran & Karaj) and gains Tipax + Iran Post; aurora / kasra / mehr ship with carriers
 * only. Idempotent — see `#services/dev_demo_shop/shipping_demo`.
 *
 *   node ace dev:demo-shipping                # every demo shop that exists
 *   node ace dev:demo-shipping --slug=electro
 */
export default class DevDemoShipping extends BaseCommand {
    static commandName = "dev:demo-shipping";
    static description = "LOCAL DEV ONLY — realistic carriers, zones, prices and delivery estimates for the demo shops";

    static options: CommandOptions = {
        startApp: true,
    };

    @flags.string({ description: "One demo shop (electro, aurora, kasra, mehr). Default: all." })
    declare slug?: string;

    async run() {
        const { default: app } = await import("@adonisjs/core/services/app");
        const guard = await import("#services/dev_demo_catalog/guard");
        try {
            guard.assertDemoCatalogAllowed(
                { inProduction: app.inProduction, nodeEnv: process.env.NODE_ENV },
                DevDemoShipping.commandName,
            );
        } catch (error) {
            return this.fail((error as Error).message);
        }
        const { applyDemoShipping, DEMO_SHIPPING_SLUGS } = await import("#services/dev_demo_shop/shipping_demo");
        const { CacheInvalidation } = await import("#services/cache_invalidation");
        const { CacheKeys } = await import("#services/cache_keys");
        const { default: cache } = await import("@adonisjs/cache/services/main");

        const slugs = this.slug ? [this.slug] : DEMO_SHIPPING_SLUGS;
        for (const slug of slugs) {
            const result = await applyDemoShipping(slug);
            if (!result) {
                this.logger.warning(`${slug}: shop not found, skipped`);
                continue;
            }
            await CacheInvalidation.shippingZonesChanged(result.tenantId);
            await cache.delete({ key: CacheKeys.settings.group("shipping", result.tenantId) });
            this.logger.success(`${slug}: ${result.methods.join(", ")}`);
        }
    }

    private fail(message: string) {
        this.logger.error(message);
        this.exitCode = 1;
    }
}
