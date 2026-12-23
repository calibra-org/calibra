import { BaseCommand, flags } from "@adonisjs/core/ace";
import type { CommandOptions } from "@adonisjs/core/types/ace";

/**
 * **LOCAL DEVELOPMENT ONLY.** Curated deals and collections for a demo shop, so the bazaar deals
 * rail, `/deals`, deal product pages and collection pages can be looked at end to end: capped deals
 * at different sold levels (one nearly sold out), an uncapped one, one scheduled for tomorrow,
 * per-order limits, and three collections (hand-picked + two rules, two on the home). Replaces what a
 * previous run made (every deal of the shop and the demo collection slugs). Refuses production.
 *
 *   node ace dev:demo-merchandising --tenant=electro
 */
export default class DevDemoMerchandising extends BaseCommand {
    static commandName = "dev:demo-merchandising";
    static description = "LOCAL DEV ONLY — seed curated deals and collections for a demo shop";

    static options: CommandOptions = {
        startApp: true,
    };

    @flags.string({ description: "Tenant slug or id.", required: true })
    declare tenant: string;

    async run() {
        const { default: app } = await import("@adonisjs/core/services/app");
        const guard = await import("#services/dev_demo_catalog/guard");
        try {
            guard.assertDemoCatalogAllowed(guard.demoGuardEnv(app.inProduction), "dev:demo-merchandising");
        } catch (error) {
            this.logger.error((error as Error).message);
            this.exitCode = 1;
            return;
        }
        const { default: db } = await import("@adonisjs/lucid/services/db");
        const { forEachTenant } = await import("#services/tenant_runner");
        const { seedDemoMerchandising } = await import("#services/dev_demo_shop/merchandising");
        const { DEMO_SHOPS } = await import("#services/dev_demo_shop/shops");
        const { seedDemoCoupons } = await import("#services/dev_demo_shop/demo_coupons");
        const { seedDemoPages } = await import("#services/dev_demo_shop/demo_pages");
        const { CacheInvalidation } = await import("#services/cache_invalidation");

        const row = await db
            .connection("postgres_admin")
            .from("tenants")
            .where((q) => {
                if (/^\d+$/.test(this.tenant)) q.where("id", Number(this.tenant));
                else q.where("slug", this.tenant);
            })
            .first();
        if (!row) {
            this.logger.error(`Tenant ${this.tenant} not found`);
            this.exitCode = 1;
            return;
        }
        await forEachTenant(async (tenantId) => {
            const result = await seedDemoMerchandising({
                slug: row.slug,
                name: DEMO_SHOPS[row.slug]?.name ?? { fa: row.name, en: row.name },
            });
            this.logger.success(`${row.slug}: ${result.deals} deals, ${result.collections} collections`);
            const coupons = await seedDemoCoupons();
            this.logger.success(`${row.slug}: ${coupons} coupons`);
            const preset = DEMO_SHOPS[row.slug];
            if (preset) {
                const shop = { slug: preset.slug, name: preset.name.fa, tagline: preset.tagline.fa, about: preset.about.fa };
                this.logger.success(`${row.slug}: ${await seedDemoPages(shop, row.template_key)} pages`);
            }
            await CacheInvalidation.dealsChanged(tenantId, []);
            await CacheInvalidation.collectionsChanged(tenantId);
        }, Number(row.id));
        const { drainStorefrontRevalidation } = await import("#services/storefront_revalidate/notifier");
        await drainStorefrontRevalidation();
    }
}
