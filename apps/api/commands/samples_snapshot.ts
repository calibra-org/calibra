import { BaseCommand, flags } from "@adonisjs/core/ace";
import type { CommandOptions } from "@adonisjs/core/types/ace";

/**
 * Takes the full sample shop new shops of a kind are copied from (`docs/samples.md`, "The sample shops")
 * out of a finished local shop: `node ace samples:snapshot --shop=rozha --kind=beauty`. The snapshot and
 * its pictures go to the media bucket this process uses. `--own-reviews` replaces the shop's reviews with
 * ones we wrote; it is a must for a shop whose reviews came with its products. Refuses production.
 */
export default class SamplesSnapshot extends BaseCommand {
    static commandName = "samples:snapshot";
    static description = "Take the sample shop of a kind from a finished local shop";
    static options: CommandOptions = { startApp: true };

    @flags.string({ description: "Slug of the finished shop.", required: true })
    declare shop: string;

    @flags.string({ description: "The kind of shop it stands for.", required: true })
    declare kind: string;

    @flags.boolean({ description: "Replace its reviews with our own." })
    declare ownReviews: boolean;

    async run() {
        const { default: app } = await import("@adonisjs/core/services/app");
        const { isShopKind } = await import("#services/samples/sample_kinds");
        if (app.inProduction || !isShopKind(this.kind)) {
            this.logger.error(app.inProduction ? "samples:snapshot is for local shops only" : `unknown shop kind ${this.kind}`);
            this.exitCode = 1;
            return;
        }
        const { default: db } = await import("@adonisjs/lucid/services/db");
        const { takeSampleShop } = await import("#services/samples/shop/take");
        const row = await db.connection("postgres_admin").from("tenants").where("slug", this.shop).select("id").first();
        if (!row) {
            this.logger.error(`no shop ${this.shop}`);
            this.exitCode = 1;
            return;
        }
        const own = this.ownReviews ? await import("#services/dev_demo_shop/own_reviews") : null;
        const now = new Date();
        const result = await takeSampleShop({
            tenantId: Number(row.id),
            kind: this.kind,
            writeReviews: own ? (productId) => own.ownReviews(productId, "electronics", now) : undefined,
            log: (line) => this.logger.info(line),
        });
        this.logger.success(
            `${this.kind}: ${result.products} products, ${result.rows} rows, ${result.banners} banners, ${result.files} files copied, ${Math.round(result.bytes / 1024)} KB (${result.digest})`,
        );
    }
}
