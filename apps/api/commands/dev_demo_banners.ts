import { BaseCommand, flags } from "@adonisjs/core/ace";
import type { CommandOptions } from "@adonisjs/core/types/ace";

/**
 * **LOCAL DEVELOPMENT ONLY.** Give demo shops a curated home: slides for the hero carousel (one
 * scheduled for next month, one using overlay copy) and four promo tiles, with artwork generated
 * from each shop's own product photos, brand colour and Persian headlines, ingested through the
 * media pipeline and written into the shop's storefront design (draft and a published version).
 * A shop whose home already has banner slides is skipped unless `--replace`.
 *
 *   node ace dev:demo-banners --slug=electro
 *   node ace dev:demo-banners --all --replace
 */
export default class DevDemoBanners extends BaseCommand {
    static commandName = "dev:demo-banners";
    static description = "LOCAL DEV ONLY — generate home banners for the demo shops from their own products";

    static options: CommandOptions = { startApp: true };

    @flags.string({ description: "Shop slug." })
    declare slug?: string;

    @flags.boolean({ description: "Every shop.", default: false })
    declare all: boolean;

    @flags.boolean({ description: "Replace the home's banner slides (and delete earlier generated artwork).", default: false })
    declare replace: boolean;

    async run() {
        const { default: app } = await import("@adonisjs/core/services/app");
        const guard = await import("#services/dev_demo_catalog/guard");
        try {
            guard.assertDemoCatalogAllowed(guard.demoGuardEnv(app.inProduction), DevDemoBanners.commandName);
        } catch (error) {
            this.logger.error((error as Error).message);
            this.exitCode = 1;
            return;
        }
        if (!this.slug && !this.all) {
            this.logger.error("Pass --slug=<shop> or --all.");
            this.exitCode = 1;
            return;
        }
        const { default: db } = await import("@adonisjs/lucid/services/db");
        const query = db.connection("postgres_admin").from("tenants").whereNull("deleted_at").orderBy("id").select("id", "slug");
        if (this.slug) query.where("slug", this.slug);
        const tenants = (await query) as Array<{ id: number; slug: string }>;
        if (tenants.length === 0) {
            this.logger.error(`No shop "${this.slug}".`);
            this.exitCode = 1;
            return;
        }
        const { seedDemoBanners } = await import("#services/dev_demo_shop/demo_banners");
        for (const tenant of tenants) {
            this.logger.info(`[${tenant.slug}] generating banners…`);
            const result = await seedDemoBanners(Number(tenant.id), {
                replace: this.replace,
                log: (message) => this.logger.info(message),
            });
            if (result.skipped) this.logger.info(`[${tenant.slug}] skipped (${result.reason ?? "nothing to do"}).`);
            else this.logger.success(`[${tenant.slug}] ${result.created} banners.`);
        }
    }
}
