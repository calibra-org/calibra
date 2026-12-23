import { BaseCommand, flags } from "@adonisjs/core/ace";
import type { CommandOptions } from "@adonisjs/core/types/ace";

/**
 * **LOCAL DEVELOPMENT ONLY** (plus staging's Volta). Give a demo shop a blog: Volta's categories,
 * tags and thirteen Persian posts (pinned, published, scheduled, draft, two updated) about the exact
 * models the shop sells, built from the shop's own products, with magazine article photos (imported
 * by URL into the media library, once) as covers and in-body photos, and
 * readers' comments under them. Upserts by the fixed demo slugs,
 * so a re-run changes nothing; `--replace` deletes those posts, tags and categories first. Refuses
 * production.
 *
 *   node ace dev:demo-posts --slug=electro
 *   node ace dev:demo-posts --slug=electro --replace
 */
export default class DevDemoPosts extends BaseCommand {
    static commandName = "dev:demo-posts";
    static description = "LOCAL DEV ONLY — seed demo blog posts, categories and tags for a demo shop";

    static options: CommandOptions = { startApp: true };

    @flags.string({ description: "Shop slug." })
    declare slug?: string;

    @flags.number({ description: "Shop id." })
    declare id?: number;

    @flags.boolean({ description: "Delete the demo posts, tags and categories first, then seed them again.", default: false })
    declare replace: boolean;

    async run() {
        const { default: app } = await import("@adonisjs/core/services/app");
        const guard = await import("#services/dev_demo_catalog/guard");
        try {
            guard.assertDemoCatalogAllowed(guard.demoGuardEnv(app.inProduction), DevDemoPosts.commandName);
        } catch (error) {
            this.logger.error((error as Error).message);
            this.exitCode = 1;
            return;
        }
        if (!this.slug && this.id === undefined) {
            this.logger.error("Pass --slug=<shop> or --id=<shop id>.");
            this.exitCode = 1;
            return;
        }
        const { default: db } = await import("@adonisjs/lucid/services/db");
        const query = db.connection("postgres_admin").from("tenants").whereNull("deleted_at").select("id", "slug");
        if (this.id !== undefined) query.where("id", this.id);
        else query.where("slug", this.slug!);
        const row = (await query.first()) as { id: number | string; slug: string } | undefined;
        if (!row) {
            this.logger.error(`No shop "${this.slug ?? this.id}".`);
            this.exitCode = 1;
            return;
        }
        const { forEachTenant } = await import("#services/tenant_runner");
        const { seedDemoPosts } = await import("#services/dev_demo_shop/posts");
        const { seedDemoPostComments } = await import("#services/dev_demo_shop/post_comments");
        await forEachTenant(async () => {
            const result = await seedDemoPosts({
                slug: row.slug,
                replace: this.replace,
                log: (message) => this.logger.info(`[${row.slug}] ${message}`),
            });
            this.logger.success(
                `[${row.slug}] ${result.posts} posts (${result.created} new), ${result.categories} categories, ${result.tags} tags`,
            );
            const comments = await seedDemoPostComments({ replace: this.replace });
            this.logger.success(
                `[${row.slug}] ${comments.comments} comments on ${comments.posts} posts, ${comments.votes} votes`,
            );
        }, Number(row.id));
        const { drainStorefrontRevalidation } = await import("#services/storefront_revalidate/notifier");
        await drainStorefrontRevalidation();
    }
}
