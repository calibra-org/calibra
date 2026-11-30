import { BaseCommand, flags } from "@adonisjs/core/ace";
import type { CommandOptions } from "@adonisjs/core/types/ace";

/**
 * Backfill / rebuild the storefront search indexes (one Meilisearch index pair per shop: products +
 * categories / brands). Run once after enabling Meilisearch, after restoring a database, or whenever
 * a shop's search looks wrong. Inline (no worker needed); a shop's searches keep their previous
 * answers (or Postgres, before the first build) until its rebuild completes.
 *
 * ```sh
 * node ace search:reindex                  # every shop
 * node ace search:reindex --tenant=electro # one shop (slug or id)
 * node ace search:reindex --drop           # delete the shop's indexes first (settings changed shape)
 * ```
 */
export default class SearchReindex extends BaseCommand {
    static commandName = "search:reindex";
    static description = "Rebuild the storefront Meilisearch indexes (all shops, or --tenant=<slug|id>)";

    static options: CommandOptions = {
        startApp: true,
    };

    @flags.string({ description: "Only this shop (slug or numeric id)" })
    declare tenant?: string;

    @flags.boolean({ description: "Drop the shop's indexes before rebuilding" })
    declare drop?: boolean;

    async run() {
        const { searchEngine } = await import("#services/search/engine");
        const { reindexTenant } = await import("#services/search/indexer");
        const { markNotReady } = await import("#services/search/state");
        const { forEachTenant } = await import("#services/tenant_runner");
        const { default: db } = await import("@adonisjs/lucid/services/db");

        const engine = searchEngine();
        if (engine === null) {
            this.logger.error("Meilisearch is not configured (MEILISEARCH_HOST / MEILISEARCH_API_KEY).");
            this.exitCode = 1;
            return;
        }

        let only: number | undefined;
        if (this.tenant) {
            const row = (await db
                .connection("postgres_admin")
                .from("tenants")
                .whereNull("deleted_at")
                .where((query) => {
                    query.where("slug", this.tenant!);
                    if (/^\d+$/.test(this.tenant!)) query.orWhere("id", Number(this.tenant));
                })
                .select("id")
                .first()) as { id: string | number } | undefined;
            if (!row) {
                this.logger.error(`No shop "${this.tenant}".`);
                this.exitCode = 1;
                return;
            }
            only = Number(row.id);
        }

        let failed = 0;
        await forEachTenant(async (tenantId) => {
            const started = Date.now();
            try {
                if (this.drop) {
                    await markNotReady(tenantId);
                    await engine.dropTenant(tenantId);
                }
                const { products } = await reindexTenant(engine, tenantId);
                this.logger.info(`tenant ${tenantId}: ${products} product(s) indexed in ${Date.now() - started} ms`);
            } catch (error) {
                failed += 1;
                this.logger.error(`tenant ${tenantId}: reindex failed: ${(error as Error).message}`);
            }
        }, only);
        if (failed > 0) this.exitCode = 1;
    }
}
