import { BaseSchema } from "@adonisjs/lucid/schema";

const PREDICATE = "tenant_id = NULLIF(current_setting('app.current_tenant', true), '')::bigint";
const TENANT_DEFAULT = "NULLIF(current_setting('app.current_tenant', true), '')::bigint";

/** Closed set, mirrored from `#services/samples/sample_kinds`. */
const RECORD_KINDS = "'product', 'category', 'customer', 'order', 'media'";

/** `orders.created_via` before and after this migration (`1750050000000_create_sales_invoices.ts`). */
const ORDER_SOURCES_BEFORE = "'checkout','admin','api','import','sales_invoice'";
const ORDER_SOURCES_AFTER = "'checkout','admin','api','import','sales_invoice','sample'";

/**
 * Sample data of a new shop (`docs/samples.md`).
 *
 * - `sample_records` marks the rows the seeder made: one row per product, category, customer, order
 *   and media item. A side table rather than a column on five tables, because a marker also carries
 *   the `fingerprint` of the row as it was seeded: once the merchant edits it, the marker is dropped
 *   and the item is theirs. `entity_id` has no foreign key (five targets), so readers join it to live
 *   rows.
 * - `orders.created_via` accepts `sample`.
 */
export default class extends BaseSchema {
    async up() {
        this.schema.raw(`
            CREATE TABLE "sample_records" (
                id bigserial PRIMARY KEY,
                tenant_id bigint NOT NULL DEFAULT ${TENANT_DEFAULT} REFERENCES tenants(id) ON DELETE CASCADE,
                entity_kind varchar(16) NOT NULL,
                entity_id bigint NOT NULL,
                fingerprint char(64) NULL,
                created_at timestamptz NOT NULL DEFAULT now(),
                CONSTRAINT "sample_records_entity_unique" UNIQUE (tenant_id, entity_kind, entity_id),
                CONSTRAINT "sample_records_kind_check" CHECK (entity_kind IN (${RECORD_KINDS}))
            )
        `);
        this.schema.raw(`ALTER TABLE "sample_records" ENABLE ROW LEVEL SECURITY`);
        this.schema.raw(`ALTER TABLE "sample_records" FORCE ROW LEVEL SECURITY`);
        this.schema.raw(`CREATE POLICY "tenant_isolation" ON "sample_records" USING (${PREDICATE}) WITH CHECK (${PREDICATE})`);
        this.schema.raw(`ALTER TABLE "orders" DROP CONSTRAINT "orders_created_via_check"`);
        this.schema.raw(
            `ALTER TABLE "orders" ADD CONSTRAINT "orders_created_via_check" CHECK (created_via IN (${ORDER_SOURCES_AFTER}))`,
        );
    }

    async down() {
        this.schema.raw(`DELETE FROM "orders" WHERE created_via = 'sample'`);
        this.schema.raw(`ALTER TABLE "orders" DROP CONSTRAINT "orders_created_via_check"`);
        this.schema.raw(
            `ALTER TABLE "orders" ADD CONSTRAINT "orders_created_via_check" CHECK (created_via IN (${ORDER_SOURCES_BEFORE}))`,
        );
        this.schema.raw(`DROP TABLE IF EXISTS "sample_records"`);
    }
}
