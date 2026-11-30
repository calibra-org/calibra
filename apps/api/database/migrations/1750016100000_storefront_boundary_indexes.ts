import { BaseSchema } from "@adonisjs/lucid/schema";

/**
 * Indexes for the `storefront-boundaries` sweep (`#services/storefront_revalidate/boundaries`), which
 * asks every minute, across every shop, which sale windows, deals and banners opened or closed in the
 * last minute. Partial on the nullable columns, so rows without a window cost nothing.
 */
export default class extends BaseSchema {
    async up() {
        this.schema.raw("CREATE INDEX products_sale_starts_at_idx ON products (sale_starts_at) WHERE sale_starts_at IS NOT NULL");
        this.schema.raw("CREATE INDEX products_sale_ends_at_idx ON products (sale_ends_at) WHERE sale_ends_at IS NOT NULL");
        this.schema.alterTable("deals", (table) => {
            table.index(["starts_at"], "deals_starts_at_idx");
            table.index(["ends_at"], "deals_ends_at_idx");
        });
        this.schema.raw("CREATE INDEX banners_starts_at_idx ON banners (starts_at) WHERE starts_at IS NOT NULL");
        this.schema.raw("CREATE INDEX banners_ends_at_idx ON banners (ends_at) WHERE ends_at IS NOT NULL");
    }

    async down() {
        this.schema.raw("DROP INDEX IF EXISTS banners_ends_at_idx");
        this.schema.raw("DROP INDEX IF EXISTS banners_starts_at_idx");
        this.schema.alterTable("deals", (table) => {
            table.dropIndex([], "deals_ends_at_idx");
            table.dropIndex([], "deals_starts_at_idx");
        });
        this.schema.raw("DROP INDEX IF EXISTS products_sale_ends_at_idx");
        this.schema.raw("DROP INDEX IF EXISTS products_sale_starts_at_idx");
    }
}
