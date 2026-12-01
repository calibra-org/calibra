import { BaseSchema } from "@adonisjs/lucid/schema";

/**
 * One definition of stock availability, kept by the database so every writer (stock editor, the
 * inventory ledger, imports, seeders, demo commands, raw SQL) agrees with it.
 *
 * **Row level — `inventory_items.stock_status`.** When a row tracks stock (`manage_stock`), its
 * status is derived, never stored state: quantity above zero → `instock`; otherwise backorders
 * allowed (`notify` / `yes`) → `onbackorder`; otherwise `outofstock`. An untracked row keeps the
 * status the owner picked (WooCommerce semantics). A BEFORE trigger stamps it on every insert and
 * update, and a CHECK constraint states the invariant, so no writer can leave a managed row drifted.
 * A generated column cannot express this: the untracked case must stay writable.
 *
 * **Product level — `products.stock_status`.** The `summarizeStockStatus` rule: any `instock` row →
 * `instock`; else any `onbackorder` row → `onbackorder`; else `outofstock`; a product without rows
 * is unmanaged and `instock`. Denormalized like `current_price` / `review_count` and re-stamped by
 * AFTER triggers whenever a row's status, product or existence changes, so the admin filter, its
 * facet counts, the export, the storefront filter and the search index read one column and every
 * product sits in exactly one bucket.
 */
const ROW_STATUS_FN = `
CREATE OR REPLACE FUNCTION calibra_inventory_stock_status(
    p_manage boolean, p_quantity integer, p_backorders text, p_status text
) RETURNS text LANGUAGE sql IMMUTABLE AS $$
    SELECT CASE
        WHEN NOT p_manage THEN p_status
        WHEN p_quantity > 0 THEN 'instock'
        WHEN p_backorders IN ('notify', 'yes') THEN 'onbackorder'
        ELSE 'outofstock'
    END
$$;`;

const ROW_STATUS_TRIGGER = `
CREATE OR REPLACE FUNCTION calibra_inventory_items_derive_status() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    NEW.stock_status := calibra_inventory_stock_status(NEW.manage_stock, NEW.stock_quantity, NEW.backorders, NEW.stock_status);
    RETURN NEW;
END $$;
CREATE TRIGGER inventory_items_derive_status
    BEFORE INSERT OR UPDATE ON inventory_items
    FOR EACH ROW EXECUTE FUNCTION calibra_inventory_items_derive_status();`;

const PRODUCT_STATUS_FN = `
CREATE OR REPLACE FUNCTION calibra_product_stock_status(p_id bigint) RETURNS text LANGUAGE sql STABLE AS $$
    SELECT CASE
        WHEN bool_or(i.stock_status = 'instock') IS NOT FALSE THEN 'instock'
        WHEN bool_or(i.stock_status = 'onbackorder') THEN 'onbackorder'
        ELSE 'outofstock'
    END
      FROM inventory_items i
     WHERE i.product_id = p_id
$$;
CREATE OR REPLACE FUNCTION calibra_product_restamp_stock_status(p_id bigint) RETURNS void LANGUAGE sql AS $$
    UPDATE products p
       SET stock_status = calibra_product_stock_status(p.id)
     WHERE p.id = p_id
       AND p.stock_status IS DISTINCT FROM calibra_product_stock_status(p.id);
$$;`;

/**
 * `UPDATE OF stock_status` would miss a status the BEFORE trigger changed (it only sees the SET
 * list), so the update trigger compares OLD and NEW instead.
 */
const PRODUCT_STATUS_TRIGGERS = `
CREATE OR REPLACE FUNCTION calibra_inventory_items_restamp_product() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP IN ('UPDATE', 'DELETE') THEN PERFORM calibra_product_restamp_stock_status(OLD.product_id); END IF;
    IF TG_OP = 'INSERT' OR (TG_OP = 'UPDATE' AND NEW.product_id IS DISTINCT FROM OLD.product_id) THEN
        PERFORM calibra_product_restamp_stock_status(NEW.product_id);
    END IF;
    RETURN NULL;
END $$;
CREATE TRIGGER inventory_items_restamp_product_on_write
    AFTER INSERT OR DELETE ON inventory_items
    FOR EACH ROW EXECUTE FUNCTION calibra_inventory_items_restamp_product();
CREATE TRIGGER inventory_items_restamp_product_on_change
    AFTER UPDATE ON inventory_items
    FOR EACH ROW
    WHEN (OLD.stock_status IS DISTINCT FROM NEW.stock_status OR OLD.product_id IS DISTINCT FROM NEW.product_id)
    EXECUTE FUNCTION calibra_inventory_items_restamp_product();`;

export default class extends BaseSchema {
    async up() {
        this.schema.alterTable("products", (table) => {
            table.string("stock_status", 16).notNullable().defaultTo("instock");
        });

        this.defer(async (db) => {
            await db.rawQuery(ROW_STATUS_FN);
            await db.rawQuery(ROW_STATUS_TRIGGER);
            await db.rawQuery(PRODUCT_STATUS_FN);

            /** Backfill: repair drifted managed rows, then stamp every product once, before the triggers and index. */
            await db.rawQuery(`
                UPDATE inventory_items
                   SET stock_status = calibra_inventory_stock_status(manage_stock, stock_quantity, backorders, stock_status)
                 WHERE stock_status IS DISTINCT FROM calibra_inventory_stock_status(manage_stock, stock_quantity, backorders, stock_status)`);
            await db.rawQuery(`
                UPDATE products p
                   SET stock_status = s.status
                  FROM (SELECT product_id,
                               CASE WHEN bool_or(stock_status = 'instock') THEN 'instock'
                                    WHEN bool_or(stock_status = 'onbackorder') THEN 'onbackorder'
                                    ELSE 'outofstock' END AS status
                          FROM inventory_items GROUP BY product_id) s
                 WHERE p.id = s.product_id AND p.stock_status IS DISTINCT FROM s.status`);

            await db.rawQuery(PRODUCT_STATUS_TRIGGERS);
            await db.rawQuery(`
                ALTER TABLE inventory_items ADD CONSTRAINT inventory_items_stock_status_derived
                CHECK (stock_status = calibra_inventory_stock_status(manage_stock, stock_quantity, backorders, stock_status))`);
            await db.rawQuery(`
                ALTER TABLE products ADD CONSTRAINT products_stock_status_check
                CHECK (stock_status IN ('instock', 'outofstock', 'onbackorder'))`);
            await db.rawQuery("CREATE INDEX products_stock_status_idx ON products (tenant_id, stock_status)");
        });
    }

    async down() {
        this.schema.raw("DROP TRIGGER IF EXISTS inventory_items_restamp_product_on_change ON inventory_items");
        this.schema.raw("DROP TRIGGER IF EXISTS inventory_items_restamp_product_on_write ON inventory_items");
        this.schema.raw("DROP TRIGGER IF EXISTS inventory_items_derive_status ON inventory_items");
        this.schema.raw("ALTER TABLE inventory_items DROP CONSTRAINT IF EXISTS inventory_items_stock_status_derived");
        this.schema.raw("DROP FUNCTION IF EXISTS calibra_inventory_items_restamp_product()");
        this.schema.raw("DROP FUNCTION IF EXISTS calibra_inventory_items_derive_status()");
        this.schema.raw("DROP FUNCTION IF EXISTS calibra_product_restamp_stock_status(bigint)");
        this.schema.raw("DROP FUNCTION IF EXISTS calibra_product_stock_status(bigint)");
        this.schema.raw("DROP FUNCTION IF EXISTS calibra_inventory_stock_status(boolean, integer, text, text)");
        this.schema.raw("DROP INDEX IF EXISTS products_stock_status_idx");
        this.schema.alterTable("products", (table) => {
            table.dropColumn("stock_status");
        });
    }
}
