import { BaseCommand, flags } from "@adonisjs/core/ace";
import type { CommandOptions } from "@adonisjs/core/types/ace";

/**
 * **LOCAL DEVELOPMENT ONLY.** Give an existing demo shop's top-level categories the lucide icons
 * its preset assigns (`DemoShopRoot.icon` in `#services/dev_demo_shop/shops`) — for shops imported
 * before categories had icons. New imports get them from `dev:demo-shop` directly. Categories are
 * matched by the `attributes.dev_demo_shop.code` the importer stamps; an icon already picked in the
 * admin is kept unless `--force`.
 *
 *   node ace dev:demo-shop-icons                 # every preset shop that exists
 *   node ace dev:demo-shop-icons --slug=electro --force
 */
export default class DevDemoShopIcons extends BaseCommand {
    static commandName = "dev:demo-shop-icons";
    static description = "LOCAL DEV ONLY — set the preset lucide icons on demo shops' top-level categories";

    static options: CommandOptions = {
        startApp: true,
    };

    @flags.string({ description: "Only this preset shop (electro, aurora, mehr, kasra)." })
    declare slug?: string;

    @flags.boolean({ description: "Overwrite icons already set (e.g. picked in the admin).", default: false })
    declare force: boolean;

    async run() {
        const { default: app } = await import("@adonisjs/core/services/app");
        const guard = await import("#services/dev_demo_catalog/guard");
        try {
            guard.assertDemoCatalogAllowed(
                { inProduction: app.inProduction, nodeEnv: process.env.NODE_ENV },
                DevDemoShopIcons.commandName,
            );
        } catch (error) {
            return this.fail((error as Error).message);
        }
        const { DEMO_SHOPS, demoShopCategoryIcons } = await import("#services/dev_demo_shop/shops");
        const { isLucideIconName } = await import("#validators/catalog/lucide_icon_rule");
        const { CacheInvalidation } = await import("#services/cache_invalidation");
        const { default: db } = await import("@adonisjs/lucid/services/db");
        const admin = db.connection("postgres_admin");

        const presets = this.slug ? [DEMO_SHOPS[this.slug]].filter((p) => p !== undefined) : Object.values(DEMO_SHOPS);
        if (presets.length === 0) return this.fail(`Unknown preset "${this.slug}".`);

        for (const preset of presets) {
            const tenant = await admin.from("tenants").where("slug", preset.slug).select("id").first();
            if (!tenant) {
                this.logger.info(`[${preset.slug}] no such tenant — skipped`);
                continue;
            }
            const tenantId = Number(tenant.id);
            let updated = 0;
            for (const [code, icon] of demoShopCategoryIcons(preset)) {
                if (!isLucideIconName(icon)) return this.fail(`[${preset.slug}] "${icon}" is not a lucide icon name.`);
                const query = admin
                    .from("product_categories")
                    .where("tenant_id", tenantId)
                    .whereRaw("attributes->'dev_demo_shop'->>'code' = ?", [code]);
                if (!this.force) query.whereNull("icon");
                const result: unknown = await query.update({ icon, updated_at: new Date() });
                updated += Array.isArray(result) ? result.length : Number(result);
            }
            await CacheInvalidation.taxonomyChanged(tenantId);
            this.logger.success(`[${preset.slug}] tenant #${tenantId}: ${updated} categories got an icon`);
        }
    }

    private fail(message: string) {
        this.logger.error(message);
        this.exitCode = 1;
    }
}
