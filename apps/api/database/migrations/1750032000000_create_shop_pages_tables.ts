import { BaseSchema } from "@adonisjs/lucid/schema";

const PREDICATE = "tenant_id = NULLIF(current_setting('app.current_tenant', true), '')::bigint";

const TABLES = ["shop_pages", "shop_page_translations", "shop_page_slugs", "shop_page_versions"] as const;

/**
 * Pages: merchant content pages (About, Contact, FAQ, the policies, landing pages), spec
 * `apps/web/docs/pages.md` §2. Every table is tenant-scoped with the same ENABLE + FORCE RLS loop
 * and `tenant_isolation` policy as the Composer tables.
 *
 * Postgres checks foreign keys without RLS, so a bare `page_id` FK would accept another shop's page:
 * every child references its page through the composite `(tenant_id, page_id) → shop_pages
 * (tenant_id, id)` (hence `unique (tenant_id, id)` on `shop_pages`). Actor columns (`created_by`,
 * `updated_by`, `scheduled_by`, `published_by`) carry no FK, like every actor column.
 *
 * - `shop_pages` — one row per page: the current slug (decoded, normalized), `visible`, the body's
 *   private draft (a `PageDocument`) with its revision and hash, the live version pointer, a
 *   scheduled publish, soft trash.
 * - `shop_page_translations` — title + SEO per locale (`fa` always exists).
 * - `shop_page_slugs` — every slug a page has ever had, the current one included: unique per tenant,
 *   so slugs stay unique across live, trashed and old ones, and an old slug maps to its page id
 *   (the storefront 301s it).
 * - `shop_page_versions` — append-only published bodies, numbered per page.
 */
export default class extends BaseSchema {
    async up() {
        this.schema.createTable("shop_pages", (table) => {
            table.bigIncrements("id").notNullable();
            table.bigInteger("tenant_id").unsigned().notNullable().references("id").inTable("tenants").onDelete("CASCADE");
            table.string("slug", 160).notNullable();
            table.boolean("visible").notNullable().defaultTo(false);
            table.string("template_key", 32).notNullable();
            table.string("preset", 32).nullable();
            table.boolean("noindex").notNullable().defaultTo(false);
            table.bigInteger("og_image_id").unsigned().nullable().references("id").inTable("media").onDelete("SET NULL");
            table.jsonb("draft").notNullable();
            table.integer("draft_revision").notNullable().defaultTo(1);
            table.specificType("draft_hash", "char(64)").notNullable();
            table.bigInteger("published_version_id").unsigned().nullable();
            table.timestamp("published_at", { useTz: true }).nullable();
            table.timestamp("scheduled_publish_at", { useTz: true }).nullable();
            table.jsonb("scheduled_document").nullable();
            table.bigInteger("scheduled_by").unsigned().nullable();
            table.timestamp("deleted_at", { useTz: true }).nullable();
            table.bigInteger("created_by").unsigned().nullable();
            table.bigInteger("updated_by").unsigned().nullable();
            table.timestamp("created_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.timestamp("updated_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.unique(["tenant_id", "slug"], { indexName: "shop_pages_tenant_slug_unique" });
            table.unique(["tenant_id", "id"], { indexName: "shop_pages_tenant_id_unique" });
            table.index(["tenant_id", "deleted_at", "updated_at"], "shop_pages_tenant_list_idx");
        });
        this.schema.raw(
            `CREATE INDEX "shop_pages_scheduled_idx" ON "shop_pages" ("scheduled_publish_at") WHERE "scheduled_publish_at" IS NOT NULL`,
        );

        this.schema.createTable("shop_page_translations", (table) => {
            table.bigIncrements("id").notNullable();
            table.bigInteger("tenant_id").unsigned().notNullable().references("id").inTable("tenants").onDelete("CASCADE");
            table.bigInteger("page_id").unsigned().notNullable();
            table.string("locale", 5).notNullable();
            table.string("title", 120).notNullable();
            table.string("seo_title", 120).nullable();
            table.string("seo_description", 320).nullable();
            table.timestamp("created_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.timestamp("updated_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.unique(["page_id", "locale"], { indexName: "shop_page_translations_page_locale_unique" });
            table
                .foreign(["tenant_id", "page_id"], "shop_page_translations_page_fk")
                .references(["tenant_id", "id"])
                .inTable("shop_pages")
                .onDelete("CASCADE");
        });
        this.schema.raw(
            `ALTER TABLE "shop_page_translations" ADD CONSTRAINT "shop_page_translations_locale_check" CHECK (locale IN ('fa', 'en'))`,
        );

        this.schema.createTable("shop_page_slugs", (table) => {
            table.bigIncrements("id").notNullable();
            table.bigInteger("tenant_id").unsigned().notNullable().references("id").inTable("tenants").onDelete("CASCADE");
            table.bigInteger("page_id").unsigned().notNullable();
            table.string("slug", 160).notNullable();
            table.timestamp("created_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.unique(["tenant_id", "slug"], { indexName: "shop_page_slugs_tenant_slug_unique" });
            table.index(["page_id"], "shop_page_slugs_page_idx");
            table
                .foreign(["tenant_id", "page_id"], "shop_page_slugs_page_fk")
                .references(["tenant_id", "id"])
                .inTable("shop_pages")
                .onDelete("CASCADE");
        });

        this.schema.createTable("shop_page_versions", (table) => {
            table.bigIncrements("id").notNullable();
            table.bigInteger("tenant_id").unsigned().notNullable().references("id").inTable("tenants").onDelete("CASCADE");
            table.bigInteger("page_id").unsigned().notNullable();
            table.integer("number").notNullable();
            table.jsonb("document").notNullable();
            table.specificType("document_hash", "char(64)").notNullable();
            table.string("source", 16).notNullable().defaultTo("publish");
            table
                .bigInteger("restored_from_id")
                .unsigned()
                .nullable()
                .references("id")
                .inTable("shop_page_versions")
                .onDelete("SET NULL");
            table.string("note", 200).nullable();
            table.bigInteger("published_by").unsigned().nullable();
            table.timestamp("created_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.unique(["page_id", "number"], { indexName: "shop_page_versions_page_number_unique" });
            table
                .foreign(["tenant_id", "page_id"], "shop_page_versions_page_fk")
                .references(["tenant_id", "id"])
                .inTable("shop_pages")
                .onDelete("CASCADE");
        });
        this.schema.raw(
            `ALTER TABLE "shop_page_versions" ADD CONSTRAINT "shop_page_versions_source_check" CHECK (source IN ('publish', 'restore', 'schedule'))`,
        );

        this.schema.alterTable("shop_pages", (table) => {
            table
                .foreign("published_version_id", "shop_pages_published_version_fk")
                .references("id")
                .inTable("shop_page_versions")
                .onDelete("SET NULL");
        });

        for (const table of TABLES) {
            this.schema.raw(
                `ALTER TABLE "${table}" ALTER COLUMN tenant_id SET DEFAULT nullif(current_setting('app.current_tenant', true), '')::bigint`,
            );
            this.schema.raw(`ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY`);
            this.schema.raw(`ALTER TABLE "${table}" FORCE ROW LEVEL SECURITY`);
            this.schema.raw(`CREATE POLICY "tenant_isolation" ON "${table}" USING (${PREDICATE}) WITH CHECK (${PREDICATE})`);
        }
    }

    async down() {
        this.schema.alterTable("shop_pages", (table) => {
            table.dropForeign(["published_version_id"], "shop_pages_published_version_fk");
        });
        this.schema.dropTable("shop_page_versions");
        this.schema.dropTable("shop_page_slugs");
        this.schema.dropTable("shop_page_translations");
        this.schema.dropTable("shop_pages");
    }
}
