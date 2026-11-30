import { BaseSchema } from "@adonisjs/lucid/schema";

const PREDICATE = "tenant_id = NULLIF(current_setting('app.current_tenant', true), '')::bigint";

/**
 * Curated deals («پیشنهاد شگفت‌انگیز»): a promotion price layer on top of the evergreen sale price.
 *
 * - `deals` — one row per (product, optional variation) offer with its own `deal_price` (Rial minor
 *   units), a required `[starts_at, ends_at)` window, an optional `quantity_cap` with the
 *   `quantity_sold` counter (reserved when an order is placed, released when it is cancelled or its
 *   payment fails), an optional `per_order_limit`, the drag-and-drop `position` and an `is_active`
 *   switch. `variation_id` null means the deal covers every variation that has no deal of its own.
 *   The CHECKs are the backstop for the service rules: the counter never goes below zero or past
 *   the cap, so two concurrent orders can never oversell the allocation.
 * - `order_line_items.deal_id` — the deal a placed line was priced (and counted) against, so a
 *   cancel or failed payment releases exactly what the order reserved.
 */
export default class extends BaseSchema {
    async up() {
        this.schema.createTable("deals", (table) => {
            table.bigIncrements("id").notNullable();
            table.bigInteger("tenant_id").unsigned().notNullable().references("id").inTable("tenants").onDelete("CASCADE");
            table.bigInteger("product_id").unsigned().notNullable().references("id").inTable("products").onDelete("CASCADE");
            table
                .bigInteger("variation_id")
                .unsigned()
                .nullable()
                .references("id")
                .inTable("product_variations")
                .onDelete("CASCADE");
            table.bigInteger("deal_price").notNullable();
            table.timestamp("starts_at", { useTz: true }).notNullable();
            table.timestamp("ends_at", { useTz: true }).notNullable();
            table.integer("quantity_cap").nullable();
            table.integer("quantity_sold").notNullable().defaultTo(0);
            table.integer("per_order_limit").nullable();
            table.integer("position").notNullable().defaultTo(0);
            table.boolean("is_active").notNullable().defaultTo(true);
            table.timestamp("created_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.timestamp("updated_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.index(["product_id"], "deals_product_id_idx");
            table.index(["tenant_id", "ends_at"], "deals_tenant_ends_at_idx");
        });
        this.schema.raw(`ALTER TABLE "deals" ADD CONSTRAINT "deals_price_check" CHECK (deal_price > 0)`);
        this.schema.raw(`ALTER TABLE "deals" ADD CONSTRAINT "deals_window_check" CHECK (ends_at > starts_at)`);
        this.schema.raw(`ALTER TABLE "deals" ADD CONSTRAINT "deals_cap_check" CHECK (quantity_cap IS NULL OR quantity_cap > 0)`);
        this.schema.raw(
            `ALTER TABLE "deals" ADD CONSTRAINT "deals_sold_check" CHECK (quantity_sold >= 0 AND (quantity_cap IS NULL OR quantity_sold <= quantity_cap))`,
        );
        this.schema.raw(
            `ALTER TABLE "deals" ADD CONSTRAINT "deals_per_order_limit_check" CHECK (per_order_limit IS NULL OR per_order_limit > 0)`,
        );
        this.schema.raw(
            `ALTER TABLE "deals" ALTER COLUMN tenant_id SET DEFAULT nullif(current_setting('app.current_tenant', true), '')::bigint`,
        );
        this.schema.raw(`ALTER TABLE "deals" ENABLE ROW LEVEL SECURITY`);
        this.schema.raw(`ALTER TABLE "deals" FORCE ROW LEVEL SECURITY`);
        this.schema.raw(`CREATE POLICY "tenant_isolation" ON "deals" USING (${PREDICATE}) WITH CHECK (${PREDICATE})`);

        this.schema.alterTable("order_line_items", (table) => {
            table.bigInteger("deal_id").unsigned().nullable().references("id").inTable("deals").onDelete("SET NULL");
            table.index(["deal_id"], "order_line_items_deal_id_idx");
        });
    }

    async down() {
        this.schema.alterTable("order_line_items", (table) => {
            table.dropIndex(["deal_id"], "order_line_items_deal_id_idx");
            table.dropColumn("deal_id");
        });
        this.schema.dropTable("deals");
    }
}
