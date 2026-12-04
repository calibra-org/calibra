import { BaseSchema } from "@adonisjs/lucid/schema";

const PREDICATE = "tenant_id = NULLIF(current_setting('app.current_tenant', true), '')::bigint";

/**
 * Recommendations, Phase 1 Part A: the related-items engine (`docs/recommendations.md` §4.4–§4.6,
 * §5.2, §6.4–§6.5; decisions D5–D7). Both tables follow the audience tables: `tenant_id` defaults from
 * `app.current_tenant`, `ENABLE` + `FORCE ROW LEVEL SECURITY` with the `tenant_isolation` policy.
 *
 * - `product_neighbors`: the nightly precomputed lists, one row per product and kind (1 similar,
 *   2 also_viewed, 3 goes_with), at most 30 neighbours each, with a parallel score and source per
 *   neighbour (1 picked, 2 co_view, 3 co_cart, 4 co_buy, 5 content) and the product's co-view support
 *   s_i (distinct visitors). Derived data: rebuilt by `node ace recs:run`, left out of the backup.
 * - `rec_settings`: the merchant's recommendation controls (the re-ranking layer's exclusions hook):
 *   excluded products, excluded categories (and everything under them), and products whose own lists
 *   show only the merchant's picks.
 */
export default class extends BaseSchema {
    async up() {
        this.schema.createTable("product_neighbors", (table) => {
            table.bigInteger("tenant_id").unsigned().notNullable().references("id").inTable("tenants").onDelete("CASCADE");
            table.bigInteger("product_id").unsigned().notNullable().references("id").inTable("products").onDelete("CASCADE");
            table.smallint("kind").notNullable();
            table.specificType("neighbor_ids", "bigint[]").notNullable();
            table.specificType("scores", "real[]").notNullable();
            table.specificType("sources", "smallint[]").notNullable();
            table.integer("support").notNullable().defaultTo(0);
            table.timestamp("computed_at", { useTz: true }).notNullable();
            table.primary(["tenant_id", "product_id", "kind"], { constraintName: "product_neighbors_pk" });
        });
        this.schema.raw(
            `ALTER TABLE "product_neighbors" ADD CONSTRAINT "product_neighbors_kind_check" CHECK (kind IN (1, 2, 3))`,
        );
        this.schema.raw(
            `ALTER TABLE "product_neighbors" ADD CONSTRAINT "product_neighbors_shape_check" CHECK (
                cardinality(neighbor_ids) <= 30
                AND cardinality(scores) = cardinality(neighbor_ids)
                AND cardinality(sources) = cardinality(neighbor_ids))`,
        );

        this.schema.createTable("rec_settings", (table) => {
            table
                .bigInteger("tenant_id")
                .unsigned()
                .notNullable()
                .primary()
                .references("id")
                .inTable("tenants")
                .onDelete("CASCADE");
            table.specificType("excluded_product_ids", "bigint[]").notNullable().defaultTo(this.raw("'{}'::bigint[]"));
            table.specificType("excluded_category_ids", "bigint[]").notNullable().defaultTo(this.raw("'{}'::bigint[]"));
            table.specificType("automatic_off_product_ids", "bigint[]").notNullable().defaultTo(this.raw("'{}'::bigint[]"));
            table.timestamp("updated_at", { useTz: true }).notNullable().defaultTo(this.now());
        });

        for (const table of ["product_neighbors", "rec_settings"]) {
            this.schema.raw(
                `ALTER TABLE "${table}" ALTER COLUMN tenant_id SET DEFAULT nullif(current_setting('app.current_tenant', true), '')::bigint`,
            );
            this.schema.raw(`ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY`);
            this.schema.raw(`ALTER TABLE "${table}" FORCE ROW LEVEL SECURITY`);
            this.schema.raw(`CREATE POLICY "tenant_isolation" ON "${table}" USING (${PREDICATE}) WITH CHECK (${PREDICATE})`);
        }
    }

    async down() {
        this.schema.dropTable("rec_settings");
        this.schema.dropTable("product_neighbors");
    }
}
