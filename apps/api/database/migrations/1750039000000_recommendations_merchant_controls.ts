import { BaseSchema } from "@adonisjs/lucid/schema";

const PREDICATE = "tenant_id = NULLIF(current_setting('app.current_tenant', true), '')::bigint";

/**
 * Recommendations, Phase 1 Part C: the merchant's controls (`docs/recommendations.md` §6.10, §5.2).
 *
 * - `rec_settings.excluded_brand_ids`: brands whose products no recommendation widget shows (beside
 *   the excluded products and categories Part A added). Exclusions are manual only: there is no
 *   automatic sensitive-category list (owner decision D-Q4).
 * - `rec_category_settings`: per-category settings of the personal offer cards, kept out of the core
 *   catalog tables. Today the card headline only (`headline`, `{ "fa": "…", "en": "…" }`, both
 *   optional), which titles a category's "picks for you" card instead of the default
 *   «منتخب {category} برای شما». `tenant_id` defaults from `app.current_tenant`, ENABLE + FORCE RLS
 *   with the `tenant_isolation` policy, like every recommendations table.
 */
export default class extends BaseSchema {
    async up() {
        this.schema.alterTable("rec_settings", (table) => {
            table.specificType("excluded_brand_ids", "bigint[]").notNullable().defaultTo(this.raw("'{}'::bigint[]"));
        });

        this.schema.createTable("rec_category_settings", (table) => {
            table.bigInteger("tenant_id").unsigned().notNullable().references("id").inTable("tenants").onDelete("CASCADE");
            table
                .bigInteger("category_id")
                .unsigned()
                .notNullable()
                .references("id")
                .inTable("product_categories")
                .onDelete("CASCADE");
            table.jsonb("headline").notNullable().defaultTo(this.raw("'{}'::jsonb"));
            table.timestamp("updated_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.primary(["tenant_id", "category_id"], { constraintName: "rec_category_settings_pk" });
        });
        this.schema.raw(
            `ALTER TABLE "rec_category_settings" ADD CONSTRAINT "rec_category_settings_headline_check" CHECK (jsonb_typeof(headline) = 'object')`,
        );
        this.schema.raw(
            `ALTER TABLE "rec_category_settings" ALTER COLUMN tenant_id SET DEFAULT nullif(current_setting('app.current_tenant', true), '')::bigint`,
        );
        this.schema.raw(`ALTER TABLE "rec_category_settings" ENABLE ROW LEVEL SECURITY`);
        this.schema.raw(`ALTER TABLE "rec_category_settings" FORCE ROW LEVEL SECURITY`);
        this.schema.raw(
            `CREATE POLICY "tenant_isolation" ON "rec_category_settings" USING (${PREDICATE}) WITH CHECK (${PREDICATE})`,
        );
    }

    async down() {
        this.schema.dropTable("rec_category_settings");
        this.schema.alterTable("rec_settings", (table) => {
            table.dropColumn("excluded_brand_ids");
        });
    }
}
