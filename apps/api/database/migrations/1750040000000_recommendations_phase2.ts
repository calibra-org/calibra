import { BaseSchema } from "@adonisjs/lucid/schema";

const PREDICATE = "tenant_id = NULLIF(current_setting('app.current_tenant', true), '')::bigint";

/**
 * Recommendations, Phase 2: the data-gated widgets (`docs/recommendations.md` §3.4 W7 / W14, §5.2, §5.5).
 *
 * - `search_terms_daily`: the shop's searches aggregated per Tehran day and folded term (≤ 64
 *   characters), with how many found nothing. No visitor, session or customer link: it feeds the
 *   "most searched" suggestion chips on the no-results page (a term needs 5 searches in 30 days) and
 *   the merchant's most-searched view. Terms with 7+ digits or an `@` are dropped at ingest (phone
 *   numbers, emails, ids). Kept 13 months. `tenant_id` defaults from `app.current_tenant`, ENABLE +
 *   FORCE RLS with the `tenant_isolation` policy, like every recommendations table.
 * - `rec_category_settings.price_band_threshold` (Rial minor units, optional) and
 *   `price_band_enabled` (default on): the merchant's "{category} under {price}" card threshold and
 *   switch per category (W7). Without a threshold the card uses the category's median price, rounded
 *   up; the shopper's own price level is never an input.
 */
export default class extends BaseSchema {
    async up() {
        this.schema.createTable("search_terms_daily", (table) => {
            table.bigInteger("tenant_id").unsigned().notNullable().references("id").inTable("tenants").onDelete("CASCADE");
            table.date("day").notNullable();
            table.string("term", 64).notNullable();
            table.integer("searches").notNullable().defaultTo(0);
            table.integer("zero_results").notNullable().defaultTo(0);
            table.primary(["tenant_id", "day", "term"], { constraintName: "search_terms_daily_pk" });
        });
        this.schema.raw(
            `ALTER TABLE "search_terms_daily" ADD CONSTRAINT "search_terms_daily_counts_check" CHECK (searches >= 0 AND zero_results >= 0 AND zero_results <= searches)`,
        );
        this.schema.raw(`CREATE INDEX "search_terms_daily_day_idx" ON "search_terms_daily" (tenant_id, day)`);
        this.schema.raw(
            `ALTER TABLE "search_terms_daily" ALTER COLUMN tenant_id SET DEFAULT nullif(current_setting('app.current_tenant', true), '')::bigint`,
        );
        this.schema.raw(`ALTER TABLE "search_terms_daily" ENABLE ROW LEVEL SECURITY`);
        this.schema.raw(`ALTER TABLE "search_terms_daily" FORCE ROW LEVEL SECURITY`);
        this.schema.raw(
            `CREATE POLICY "tenant_isolation" ON "search_terms_daily" USING (${PREDICATE}) WITH CHECK (${PREDICATE})`,
        );

        this.schema.alterTable("rec_category_settings", (table) => {
            table.bigInteger("price_band_threshold").nullable();
            table.boolean("price_band_enabled").notNullable().defaultTo(true);
        });
        this.schema.raw(
            `ALTER TABLE "rec_category_settings" ADD CONSTRAINT "rec_category_settings_price_band_check" CHECK (price_band_threshold IS NULL OR price_band_threshold > 0)`,
        );
    }

    async down() {
        this.schema.alterTable("rec_category_settings", (table) => {
            table.dropColumn("price_band_threshold");
            table.dropColumn("price_band_enabled");
        });
        this.schema.dropTable("search_terms_daily");
    }
}
