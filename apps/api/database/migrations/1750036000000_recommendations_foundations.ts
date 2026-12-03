import { BaseSchema } from "@adonisjs/lucid/schema";

const PREDICATE = "tenant_id = NULLIF(current_setting('app.current_tenant', true), '')::bigint";

/**
 * Recommendations, Phase 0 data foundations (`docs/recommendations.md` §5.2, decisions D10, D11,
 * D21–D23). Every new per-shop table follows the audience tables: `tenant_id` defaults from
 * `app.current_tenant`, `ENABLE` + `FORCE ROW LEVEL SECURITY` with the `tenant_isolation` policy.
 *
 * - `analytics_events.product_id`: the product a pageview showed (resolved at ingest), so views
 *   survive slug changes and all-digit slugs (`normalizePath` turns them into `:id`).
 * - `analytics_sessions.cart_adds / rec_variant / rec_eligible`: the per-visit outcome and the
 *   experiment arm (filled by the page-hide beacon).
 * - `orders.placed_by_staff`: an order placed from a staff device (the owner testing the shop),
 *   never counted in sales, popularity, Audience or experiments.
 * - `product_price_changes`: one row per change of a product's regular or effective price, written
 *   by a trigger on `products` so every writer is covered (admin edits, imports, the deal trigger,
 *   the `listing-prices` clock job). `cause`: 0 seed, 1 edit, 2 sale_window (a time edge), 3 deal,
 *   4 import. Seeded with one row per product at deploy.
 * - `product_stats`: the nightly per-product counters and the frozen `popularity_rank`.
 * - `rec_events` (clicks and adds, 90 days, no visitor hash), `rec_daily` (the reporting rollup).
 * - `rec_shop_state`: per-shop tier, counts, the popularity basis and the rollout bucket.
 * - `rec_rollout`: the platform's rollout stage (control plane, no tenant).
 */
const PRICE_HISTORY_TRIGGER = `
CREATE OR REPLACE FUNCTION raayti_products_record_price_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    v_cause smallint;
    v_regular bigint := COALESCE(NEW.regular_price, NEW.current_price);
    v_effective bigint := COALESCE(NEW.current_price, NEW.regular_price);
BEGIN
    IF NEW.deleted_at IS NOT NULL OR v_regular IS NULL THEN
        RETURN NULL;
    END IF;
    IF TG_OP = 'UPDATE'
       AND NEW.regular_price IS NOT DISTINCT FROM OLD.regular_price
       AND NEW.current_price IS NOT DISTINCT FROM OLD.current_price
       AND OLD.deleted_at IS NULL THEN
        RETURN NULL;
    END IF;
    v_cause := CASE
        WHEN current_setting('app.price_cause', true) = 'import' THEN 4
        WHEN TG_OP = 'INSERT' THEN 1
        WHEN pg_trigger_depth() > 1 THEN 3
        WHEN NEW.regular_price IS DISTINCT FROM OLD.regular_price
          OR NEW.sale_price IS DISTINCT FROM OLD.sale_price
          OR NEW.sale_starts_at IS DISTINCT FROM OLD.sale_starts_at
          OR NEW.sale_ends_at IS DISTINCT FROM OLD.sale_ends_at
          OR OLD.deleted_at IS NOT NULL THEN 1
        ELSE 2
    END;
    INSERT INTO product_price_changes (tenant_id, product_id, changed_at, regular_price, effective_price, cause)
    VALUES (NEW.tenant_id, NEW.id, clock_timestamp(), v_regular, v_effective, v_cause)
    ON CONFLICT (tenant_id, product_id, changed_at) DO UPDATE
        SET regular_price = EXCLUDED.regular_price, effective_price = EXCLUDED.effective_price, cause = EXCLUDED.cause;
    RETURN NULL;
END $$;
CREATE TRIGGER products_price_history
    AFTER INSERT OR UPDATE OF regular_price, sale_price, sale_starts_at, sale_ends_at, current_price, deleted_at ON products
    FOR EACH ROW EXECUTE FUNCTION raayti_products_record_price_change();`;

const TENANT_TABLES = ["product_price_changes", "product_stats", "rec_events", "rec_daily", "rec_shop_state"];

export default class extends BaseSchema {
    async up() {
        this.schema.alterTable("analytics_events", (table) => {
            table.bigInteger("product_id").nullable();
        });
        this.schema.raw(
            `CREATE INDEX "analytics_events_product_idx" ON "analytics_events" (tenant_id, product_id, occurred_at) WHERE product_id IS NOT NULL`,
        );
        this.schema.alterTable("analytics_sessions", (table) => {
            table.smallint("cart_adds").notNullable().defaultTo(0);
            table.smallint("rec_variant").nullable();
            table.boolean("rec_eligible").nullable();
        });
        this.schema.alterTable("orders", (table) => {
            table.boolean("placed_by_staff").notNullable().defaultTo(false);
        });

        this.schema.createTable("product_price_changes", (table) => {
            table.bigInteger("tenant_id").unsigned().notNullable().references("id").inTable("tenants").onDelete("CASCADE");
            table.bigInteger("product_id").unsigned().notNullable().references("id").inTable("products").onDelete("CASCADE");
            table.timestamp("changed_at", { useTz: true }).notNullable();
            table.bigInteger("regular_price").notNullable();
            table.bigInteger("effective_price").notNullable();
            table.smallint("cause").notNullable();
            table.primary(["tenant_id", "product_id", "changed_at"], { constraintName: "product_price_changes_pk" });
        });
        this.schema.raw(`CREATE INDEX "product_price_changes_changed_brin" ON "product_price_changes" USING brin (changed_at)`);

        this.schema.createTable("product_stats", (table) => {
            table.bigInteger("tenant_id").unsigned().notNullable().references("id").inTable("tenants").onDelete("CASCADE");
            table.bigInteger("product_id").unsigned().notNullable().references("id").inTable("products").onDelete("CASCADE");
            table.specificType("pop", "real").notNullable().defaultTo(0);
            table.specificType("sold", "real").notNullable().defaultTo(0);
            table.specificType("trend", "real").notNullable().defaultTo(0);
            table.integer("buyers_90d").notNullable().defaultTo(0);
            table.integer("visitors_7d").notNullable().defaultTo(0);
            table.integer("views_30d").notNullable().defaultTo(0);
            table.integer("units_30d").notNullable().defaultTo(0);
            table.integer("popularity_rank").notNullable();
            table.bigInteger("ref_price").nullable();
            table.timestamp("computed_at", { useTz: true }).notNullable();
            table.primary(["tenant_id", "product_id"], { constraintName: "product_stats_pk" });
            table.index(["tenant_id", "popularity_rank"], "product_stats_rank_idx");
        });

        this.schema.createTable("rec_events", (table) => {
            table.bigIncrements("id").notNullable();
            table.bigInteger("tenant_id").unsigned().notNullable().references("id").inTable("tenants").onDelete("CASCADE");
            table.timestamp("occurred_at", { useTz: true }).notNullable();
            table.smallint("kind").notNullable();
            table.smallint("widget").notNullable();
            table.smallint("source").notNullable();
            table.smallint("variant").notNullable();
            table.smallint("position").nullable();
            table.bigInteger("product_id").notNullable();
            table.bigInteger("anchor_id").nullable();
            table.specificType("propensity", "real").nullable();
            table.uuid("request_id").nullable();
            table.bigInteger("session_id").nullable();
            table.bigInteger("customer_id").unsigned().nullable().references("id").inTable("customers").onDelete("CASCADE");
            table.boolean("flagged").notNullable().defaultTo(false);
            table.index(["tenant_id", "session_id"], "rec_events_session_idx");
        });
        this.schema.raw(`CREATE INDEX "rec_events_occurred_brin" ON "rec_events" USING brin (occurred_at)`);

        this.schema.createTable("rec_daily", (table) => {
            table.bigInteger("tenant_id").unsigned().notNullable().references("id").inTable("tenants").onDelete("CASCADE");
            table.date("day").notNullable();
            table.smallint("widget").notNullable();
            table.smallint("source").notNullable();
            table.smallint("variant").notNullable();
            table.integer("impressions").notNullable().defaultTo(0);
            table.integer("viewable").notNullable().defaultTo(0);
            table.integer("clicks").notNullable().defaultTo(0);
            table.integer("adds").notNullable().defaultTo(0);
            table.integer("orders_direct").notNullable().defaultTo(0);
            table.integer("orders_assisted").notNullable().defaultTo(0);
            table.bigInteger("revenue_direct").notNullable().defaultTo(0);
            table.bigInteger("revenue_assisted").notNullable().defaultTo(0);
            table.primary(["tenant_id", "day", "widget", "source", "variant"], { constraintName: "rec_daily_pk" });
        });

        this.schema.createTable("rec_shop_state", (table) => {
            table
                .bigInteger("tenant_id")
                .unsigned()
                .notNullable()
                .primary()
                .references("id")
                .inTable("tenants")
                .onDelete("CASCADE");
            table.smallint("tier").notNullable().defaultTo(0);
            table.jsonb("counts").notNullable().defaultTo(this.raw("'{}'::jsonb"));
            table.string("ranked_by", 12).notNullable().defaultTo("engagement");
            table.timestamp("last_run_at", { useTz: true }).nullable();
            table.binary("inputs_hash").nullable();
        });
        this.schema.raw(
            `ALTER TABLE "rec_shop_state" ADD CONSTRAINT "rec_shop_state_ranked_by_check" CHECK (ranked_by IN ('sales', 'engagement'))`,
        );

        this.schema.createTable("rec_rollout", (table) => {
            table.string("key", 32).notNullable().primary();
            table.smallint("percent").notNullable();
            table.timestamp("updated_at", { useTz: true }).notNullable().defaultTo(this.now());
        });
        this.schema.raw(`ALTER TABLE "rec_rollout" ADD CONSTRAINT "rec_rollout_percent_check" CHECK (percent BETWEEN 0 AND 100)`);

        for (const table of TENANT_TABLES) {
            this.schema.raw(
                `ALTER TABLE "${table}" ALTER COLUMN tenant_id SET DEFAULT nullif(current_setting('app.current_tenant', true), '')::bigint`,
            );
            this.schema.raw(`ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY`);
            this.schema.raw(`ALTER TABLE "${table}" FORCE ROW LEVEL SECURITY`);
            this.schema.raw(`CREATE POLICY "tenant_isolation" ON "${table}" USING (${PREDICATE}) WITH CHECK (${PREDICATE})`);
        }

        this.defer(async (db) => {
            await db.rawQuery(PRICE_HISTORY_TRIGGER);
            /**
             * Start the history: one `seed` row per live product with its current prices. A discount
             * already running at deploy is measured against this row's regular price (§5.2).
             */
            await db.rawQuery(`
                INSERT INTO product_price_changes (tenant_id, product_id, changed_at, regular_price, effective_price, cause)
                SELECT tenant_id, id, now(), COALESCE(regular_price, current_price), COALESCE(current_price, regular_price), 0
                  FROM products
                 WHERE deleted_at IS NULL AND COALESCE(regular_price, current_price) IS NOT NULL
                ON CONFLICT DO NOTHING`);
            /**
             * Partial backfill of `analytics_events.product_id` from the stored (normalized) path:
             * slugs that are not all digits survive normalization, so `/product/<slug>` still names
             * its product. All-digit slugs and id URLs became `/product/:id` and stay unknown.
             */
            await db.rawQuery(`
                UPDATE analytics_events e
                   SET product_id = t.product_id
                  FROM product_translations t
                  JOIN products p ON p.id = t.product_id AND p.deleted_at IS NULL
                 WHERE e.product_id IS NULL
                   AND e.path LIKE '/product/%'
                   AND e.path <> '/product/:id'
                   AND t.slug = substring(e.path FROM 10)
                   AND p.tenant_id = e.tenant_id`);
        });
    }

    async down() {
        this.schema.raw("DROP TRIGGER IF EXISTS products_price_history ON products");
        this.schema.raw("DROP FUNCTION IF EXISTS raayti_products_record_price_change()");
        this.schema.dropTable("rec_rollout");
        this.schema.dropTable("rec_shop_state");
        this.schema.dropTable("rec_daily");
        this.schema.dropTable("rec_events");
        this.schema.dropTable("product_stats");
        this.schema.dropTable("product_price_changes");
        this.schema.alterTable("orders", (table) => table.dropColumn("placed_by_staff"));
        this.schema.alterTable("analytics_sessions", (table) => {
            table.dropColumn("cart_adds");
            table.dropColumn("rec_variant");
            table.dropColumn("rec_eligible");
        });
        this.schema.raw("DROP INDEX IF EXISTS analytics_events_product_idx");
        this.schema.alterTable("analytics_events", (table) => table.dropColumn("product_id"));
    }
}
