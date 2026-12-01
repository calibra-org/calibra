import { BaseSchema } from "@adonisjs/lucid/schema";
import { hasScheduledSlides, type PageDocument, pageHasLocaleContent } from "@calibra/composer";

/**
 * Pages hardening (security review of the Pages branch).
 *
 * - **Tenant- and page-composite version pointers.** `shop_pages.published_version_id` and
 *   `shop_page_versions.restored_from_id` referenced `shop_page_versions(id)` alone, and Postgres
 *   checks foreign keys without RLS, so a row could point at another shop's (or another page's)
 *   version. Both now reference `(tenant_id, page_id, id)` and null only their own column when the
 *   version goes (`ON DELETE SET NULL (col)`, Postgres 15+).
 * - **`scheduled_show`**: "Publish later" on a hidden page can also show it when it goes live.
 * - **`has_en` / `has_slide_windows` on each version**, computed when it is published: whether its
 *   body carries English copy (only then does a page with an English title get an English URL,
 *   canonical and sitemap entry) and whether a slide in it has a schedule window (the minute
 *   boundaries sweep reads only those versions instead of every live document). Existing rows are
 *   backfilled with the same `@calibra/composer` rules the publish path uses.
 */
export default class extends BaseSchema {
    async up() {
        this.schema.alterTable("shop_pages", (table) => {
            table.boolean("scheduled_show").notNullable().defaultTo(false);
        });
        this.schema.alterTable("shop_page_versions", (table) => {
            table.boolean("has_en").notNullable().defaultTo(false);
            table.boolean("has_slide_windows").notNullable().defaultTo(false);
        });

        this.defer(async (db) => {
            const rows = (await db.from("shop_page_versions").select("id", "document")) as Array<{
                id: number | string;
                document: PageDocument;
            }>;
            for (const row of rows) {
                await db
                    .from("shop_page_versions")
                    .where("id", row.id)
                    .update({
                        has_en: pageHasLocaleContent(row.document, "en"),
                        has_slide_windows: hasScheduledSlides(row.document),
                    });
            }
        });

        this.schema.raw(
            `ALTER TABLE "shop_page_versions" ADD CONSTRAINT "shop_page_versions_tenant_page_id_unique" UNIQUE ("tenant_id", "page_id", "id")`,
        );
        this.schema.raw(`ALTER TABLE "shop_pages" DROP CONSTRAINT "shop_pages_published_version_fk"`);
        this.schema.raw(`
            ALTER TABLE "shop_pages" ADD CONSTRAINT "shop_pages_published_version_fk"
            FOREIGN KEY ("tenant_id", "id", "published_version_id")
            REFERENCES "shop_page_versions" ("tenant_id", "page_id", "id")
            ON DELETE SET NULL ("published_version_id")
        `);
        this.schema.raw(`ALTER TABLE "shop_page_versions" DROP CONSTRAINT "shop_page_versions_restored_from_id_foreign"`);
        this.schema.raw(`
            ALTER TABLE "shop_page_versions" ADD CONSTRAINT "shop_page_versions_restored_from_fk"
            FOREIGN KEY ("tenant_id", "page_id", "restored_from_id")
            REFERENCES "shop_page_versions" ("tenant_id", "page_id", "id")
            ON DELETE SET NULL ("restored_from_id")
        `);
    }

    async down() {
        this.schema.raw(`ALTER TABLE "shop_page_versions" DROP CONSTRAINT "shop_page_versions_restored_from_fk"`);
        this.schema.raw(`
            ALTER TABLE "shop_page_versions" ADD CONSTRAINT "shop_page_versions_restored_from_id_foreign"
            FOREIGN KEY ("restored_from_id") REFERENCES "shop_page_versions" ("id") ON DELETE SET NULL
        `);
        this.schema.raw(`ALTER TABLE "shop_pages" DROP CONSTRAINT "shop_pages_published_version_fk"`);
        this.schema.raw(`
            ALTER TABLE "shop_pages" ADD CONSTRAINT "shop_pages_published_version_fk"
            FOREIGN KEY ("published_version_id") REFERENCES "shop_page_versions" ("id") ON DELETE SET NULL
        `);
        this.schema.raw(`ALTER TABLE "shop_page_versions" DROP CONSTRAINT "shop_page_versions_tenant_page_id_unique"`);
        this.schema.alterTable("shop_page_versions", (table) => {
            table.dropColumn("has_slide_windows");
            table.dropColumn("has_en");
        });
        this.schema.alterTable("shop_pages", (table) => {
            table.dropColumn("scheduled_show");
        });
    }
}
