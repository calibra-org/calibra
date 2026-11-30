import { BaseSchema } from "@adonisjs/lucid/schema";

const PREDICATE = "tenant_id = NULLIF(current_setting('app.current_tenant', true), '')::bigint";

/**
 * Collections: saved, reusable, linkable product sets (`/collections/<slug>`), the equivalent of a
 * curated "product list". Every table is tenant-scoped with FORCE RLS like every per-shop table.
 *
 * - `collections` — `slug` (unique per shop), `type` `manual` (owner-picked items) or `rule` (a
 *   whitelisted filter set in `rules`, evaluated by the same SQL the product listing uses), an
 *   optional image from the media library, `is_public` (a public page + link target), `show_on_home`
 *   (rendered as a home rail) and the drag-and-drop `position` of the collections list.
 * - `collection_translations` — fa/en title + description.
 * - `collection_products` — a manual collection's items in their drag-and-drop order.
 */
export default class extends BaseSchema {
    async up() {
        this.schema.createTable("collections", (table) => {
            table.bigIncrements("id").notNullable();
            table.bigInteger("tenant_id").unsigned().notNullable().references("id").inTable("tenants").onDelete("CASCADE");
            table.string("slug", 120).notNullable();
            table.string("type", 16).notNullable().defaultTo("manual");
            table.jsonb("rules").notNullable().defaultTo("{}");
            table.bigInteger("image_media_id").unsigned().nullable().references("id").inTable("media").onDelete("SET NULL");
            table.boolean("is_public").notNullable().defaultTo(true);
            table.boolean("show_on_home").notNullable().defaultTo(false);
            table.integer("position").notNullable().defaultTo(0);
            table.timestamp("created_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.timestamp("updated_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.unique(["tenant_id", "slug"], { indexName: "collections_tenant_slug_unique" });
        });
        this.schema.raw(`ALTER TABLE "collections" ADD CONSTRAINT "collections_type_check" CHECK (type IN ('manual', 'rule'))`);

        this.schema.createTable("collection_translations", (table) => {
            table.bigIncrements("id").notNullable();
            table.bigInteger("tenant_id").unsigned().notNullable().references("id").inTable("tenants").onDelete("CASCADE");
            table
                .bigInteger("collection_id")
                .unsigned()
                .notNullable()
                .references("id")
                .inTable("collections")
                .onDelete("CASCADE");
            table.string("locale", 8).notNullable();
            table.string("title", 160).notNullable();
            table.text("description").nullable();
            table.unique(["collection_id", "locale"], { indexName: "collection_translations_locale_unique" });
        });

        this.schema.createTable("collection_products", (table) => {
            table.bigIncrements("id").notNullable();
            table.bigInteger("tenant_id").unsigned().notNullable().references("id").inTable("tenants").onDelete("CASCADE");
            table
                .bigInteger("collection_id")
                .unsigned()
                .notNullable()
                .references("id")
                .inTable("collections")
                .onDelete("CASCADE");
            table.bigInteger("product_id").unsigned().notNullable().references("id").inTable("products").onDelete("CASCADE");
            table.integer("position").notNullable().defaultTo(0);
            table.unique(["collection_id", "product_id"], { indexName: "collection_products_unique" });
            table.index(["product_id"], "collection_products_product_id_idx");
        });

        for (const table of ["collections", "collection_translations", "collection_products"]) {
            this.schema.raw(
                `ALTER TABLE "${table}" ALTER COLUMN tenant_id SET DEFAULT nullif(current_setting('app.current_tenant', true), '')::bigint`,
            );
            this.schema.raw(`ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY`);
            this.schema.raw(`ALTER TABLE "${table}" FORCE ROW LEVEL SECURITY`);
            this.schema.raw(`CREATE POLICY "tenant_isolation" ON "${table}" USING (${PREDICATE}) WITH CHECK (${PREDICATE})`);
        }
    }

    async down() {
        this.schema.dropTable("collection_products");
        this.schema.dropTable("collection_translations");
        this.schema.dropTable("collections");
    }
}
