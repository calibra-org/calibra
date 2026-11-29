import { BaseSchema } from "@adonisjs/lucid/schema";

/**
 * Finishes the move to per-tenant numbering. Draft orders (storefront + admin) and refunds were
 * still drawing from the database-global `order_number_seq` / `refund_number_seq` while the bulk
 * seeder advanced `tenant_number_counters`, so on a freshly seeded tenant the two sources collided
 * on the `(tenant_id, number)` unique index and draft creation returned 500. Every path now goes
 * through `tenant_numbering_service`.
 *
 * `up` backfills each tenant's `order` / `refund` counter to at least `MAX(number) + 1` (never
 * lowering a counter that is already ahead, floor 1000), then drops the global sequences — nothing
 * reads them any more. Runs on `postgres_admin` (BYPASSRLS), so the aggregates see every tenant.
 *
 * `down` recreates the sequences starting past the highest number in any tenant, so a rolled-back
 * codebase that calls `nextval()` cannot collide either. The counters are left as they are.
 */
export default class extends BaseSchema {
    async up() {
        this.schema.raw(`
            INSERT INTO tenant_number_counters (tenant_id, kind, next_value)
            SELECT tenant_id, 'order', GREATEST(1000, MAX(order_number) + 1) FROM orders GROUP BY tenant_id
            ON CONFLICT (tenant_id, kind) DO UPDATE
               SET next_value = GREATEST(tenant_number_counters.next_value, EXCLUDED.next_value), updated_at = now()
        `);
        this.schema.raw(`
            INSERT INTO tenant_number_counters (tenant_id, kind, next_value)
            SELECT tenant_id, 'refund', GREATEST(1000, MAX(refund_number) + 1) FROM order_refunds GROUP BY tenant_id
            ON CONFLICT (tenant_id, kind) DO UPDATE
               SET next_value = GREATEST(tenant_number_counters.next_value, EXCLUDED.next_value), updated_at = now()
        `);
        this.schema.raw(`DROP SEQUENCE IF EXISTS order_number_seq`);
        this.schema.raw(`DROP SEQUENCE IF EXISTS refund_number_seq`);
    }

    async down() {
        this.schema.raw(`CREATE SEQUENCE IF NOT EXISTS order_number_seq START 1000`);
        this.schema.raw(`CREATE SEQUENCE IF NOT EXISTS refund_number_seq START 1000`);
        this.schema.raw(
            `SELECT setval('order_number_seq', GREATEST(1000, (SELECT COALESCE(MAX(order_number), 0) + 1 FROM orders)), false)`,
        );
        this.schema.raw(
            `SELECT setval('refund_number_seq', GREATEST(1000, (SELECT COALESCE(MAX(refund_number), 0) + 1 FROM order_refunds)), false)`,
        );
    }
}
