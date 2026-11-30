import { BaseSchema } from "@adonisjs/lucid/schema";

/**
 * Storefront listing performance (docs/performance.md A6 / A7).
 *
 * **Denormalized sort keys on `products`**, kept in sync by the database itself so every writer
 * (admin, import, seeders, demo commands, orders moving deal counters) is covered:
 *
 * - `current_price` — what a shopper pays right now (live deal → live sale → regular), the same rule
 *   as `resolvePrice()` and `CURRENT_PRICE_SQL`. Recomputed by a BEFORE trigger on the price columns
 *   and by an AFTER trigger on `deals`. Time alone (a sale window or deal opening / closing) cannot
 *   fire a trigger, so the `listing-prices` schedule (every minute) re-stamps rows whose value
 *   drifted. The price sorts, `min_price` / `max_price` and `min_discount` read this column instead
 *   of a correlated subquery per row.
 * - `review_count` / `rating_average` — over APPROVED reviews only, recomputed by an AFTER trigger on
 *   `product_reviews`. The `popularity` sort and the card rating read them.
 *
 * **Composite indexes** for the listing's real access paths (tenant + published + order / filter).
 */
const PRICE_FN = `
CREATE OR REPLACE FUNCTION calibra_product_current_price(
    p_id bigint, p_regular bigint, p_sale bigint, p_sale_starts timestamptz, p_sale_ends timestamptz
) RETURNS bigint LANGUAGE sql STABLE AS $$
    SELECT COALESCE(
        (SELECT d.deal_price FROM deals d
          WHERE d.product_id = p_id AND d.is_active AND d.starts_at <= now() AND d.ends_at > now()
            AND (d.quantity_cap IS NULL OR d.quantity_sold < d.quantity_cap)
          ORDER BY (d.variation_id IS NOT NULL), d.deal_price, d.id
          LIMIT 1),
        CASE WHEN p_sale IS NOT NULL
                  AND (p_sale_starts IS NULL OR p_sale_starts <= now())
                  AND (p_sale_ends IS NULL OR p_sale_ends >= now())
             THEN p_sale ELSE p_regular END
    )
$$;`;

const PRODUCT_PRICE_TRIGGER = `
CREATE OR REPLACE FUNCTION calibra_products_stamp_current_price() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    NEW.current_price := calibra_product_current_price(NEW.id, NEW.regular_price, NEW.sale_price, NEW.sale_starts_at, NEW.sale_ends_at);
    RETURN NEW;
END $$;
CREATE TRIGGER products_current_price
    BEFORE INSERT OR UPDATE OF regular_price, sale_price, sale_starts_at, sale_ends_at ON products
    FOR EACH ROW EXECUTE FUNCTION calibra_products_stamp_current_price();`;

const DEAL_PRICE_TRIGGER = `
CREATE OR REPLACE FUNCTION calibra_deals_restamp_product_price() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE ids bigint[];
BEGIN
    IF TG_OP = 'DELETE' THEN ids := ARRAY[OLD.product_id];
    ELSIF TG_OP = 'INSERT' THEN ids := ARRAY[NEW.product_id];
    ELSE ids := ARRAY[OLD.product_id, NEW.product_id];
    END IF;
    UPDATE products p
       SET current_price = calibra_product_current_price(p.id, p.regular_price, p.sale_price, p.sale_starts_at, p.sale_ends_at)
     WHERE p.id = ANY(ids);
    RETURN NULL;
END $$;
CREATE TRIGGER deals_restamp_product_price
    AFTER INSERT OR UPDATE OR DELETE ON deals
    FOR EACH ROW EXECUTE FUNCTION calibra_deals_restamp_product_price();`;

const REVIEW_TRIGGER = `
CREATE OR REPLACE FUNCTION calibra_product_review_stats(p_id bigint) RETURNS void LANGUAGE sql AS $$
    UPDATE products p
       SET review_count = s.n, rating_average = s.avg
      FROM (SELECT count(*)::int AS n, round(avg(r.rating)::numeric, 2) AS avg
              FROM product_reviews r
             WHERE r.product_id = p_id AND r.status = 'approved') s
     WHERE p.id = p_id;
$$;
CREATE OR REPLACE FUNCTION calibra_product_reviews_restamp() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP IN ('UPDATE', 'DELETE') THEN PERFORM calibra_product_review_stats(OLD.product_id); END IF;
    IF TG_OP IN ('INSERT', 'UPDATE') AND (TG_OP = 'INSERT' OR NEW.product_id IS DISTINCT FROM OLD.product_id) THEN
        PERFORM calibra_product_review_stats(NEW.product_id);
    END IF;
    RETURN NULL;
END $$;
CREATE TRIGGER product_reviews_restamp
    AFTER INSERT OR DELETE OR UPDATE OF status, rating, product_id ON product_reviews
    FOR EACH ROW EXECUTE FUNCTION calibra_product_reviews_restamp();`;

export default class extends BaseSchema {
    async up() {
        this.schema.alterTable("products", (table) => {
            table.bigInteger("current_price").nullable();
            table.integer("review_count").notNullable().defaultTo(0);
            table.decimal("rating_average", 3, 2).nullable();
        });

        this.defer(async (db) => {
            await db.rawQuery(PRICE_FN);
            await db.rawQuery(PRODUCT_PRICE_TRIGGER);
            await db.rawQuery(DEAL_PRICE_TRIGGER);
            await db.rawQuery(REVIEW_TRIGGER);

            /** Backfill: one pass each, before the indexes so they build once on final values. */
            await db.rawQuery(
                "UPDATE products SET current_price = calibra_product_current_price(id, regular_price, sale_price, sale_starts_at, sale_ends_at)",
            );
            await db.rawQuery(`
                UPDATE products p
                   SET review_count = s.n, rating_average = s.avg
                  FROM (SELECT product_id, count(*)::int AS n, round(avg(rating)::numeric, 2) AS avg
                          FROM product_reviews WHERE status = 'approved' GROUP BY product_id) s
                 WHERE p.id = s.product_id`);
        });

        this.schema.alterTable("products", (table) => {
            table.index(["tenant_id", "status", "deleted_at", "menu_order"], "products_listing_menu_order_idx");
            table.index(["tenant_id", "status", "created_at"], "products_listing_created_idx");
            table.index(["tenant_id", "current_price"], "products_listing_price_idx");
            table.index(["tenant_id", "review_count"], "products_listing_reviews_idx");
        });
        this.schema.raw(
            "CREATE INDEX products_listing_featured_idx ON products (tenant_id, featured) WHERE status = 'publish' AND deleted_at IS NULL",
        );
        this.schema.alterTable("inventory_items", (table) => {
            table.index(["product_id", "stock_status"], "inventory_items_product_status_idx");
        });
        this.schema.alterTable("deals", (table) => {
            table.index(["product_id", "is_active", "ends_at"], "deals_product_live_idx");
        });
        this.schema.alterTable("product_reviews", (table) => {
            table.index(["product_id", "status", "created_at"], "product_reviews_product_status_idx");
        });
    }

    async down() {
        this.schema.raw("DROP TRIGGER IF EXISTS product_reviews_restamp ON product_reviews");
        this.schema.raw("DROP TRIGGER IF EXISTS deals_restamp_product_price ON deals");
        this.schema.raw("DROP TRIGGER IF EXISTS products_current_price ON products");
        this.schema.raw("DROP FUNCTION IF EXISTS calibra_product_reviews_restamp()");
        this.schema.raw("DROP FUNCTION IF EXISTS calibra_product_review_stats(bigint)");
        this.schema.raw("DROP FUNCTION IF EXISTS calibra_deals_restamp_product_price()");
        this.schema.raw("DROP FUNCTION IF EXISTS calibra_products_stamp_current_price()");
        this.schema.raw(
            "DROP FUNCTION IF EXISTS calibra_product_current_price(bigint, bigint, bigint, timestamptz, timestamptz)",
        );
        this.schema.alterTable("product_reviews", (table) => table.dropIndex([], "product_reviews_product_status_idx"));
        this.schema.alterTable("deals", (table) => table.dropIndex([], "deals_product_live_idx"));
        this.schema.alterTable("inventory_items", (table) => table.dropIndex([], "inventory_items_product_status_idx"));
        this.schema.raw("DROP INDEX IF EXISTS products_listing_featured_idx");
        this.schema.alterTable("products", (table) => {
            table.dropIndex([], "products_listing_menu_order_idx");
            table.dropIndex([], "products_listing_created_idx");
            table.dropIndex([], "products_listing_price_idx");
            table.dropIndex([], "products_listing_reviews_idx");
            table.dropColumn("current_price");
            table.dropColumn("review_count");
            table.dropColumn("rating_average");
        });
    }
}
