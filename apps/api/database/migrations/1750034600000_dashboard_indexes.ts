import { BaseSchema } from "@adonisjs/lucid/schema";

/**
 * Indexes for the admin dashboard summary (`#services/reports/dashboard_service`), which reads one
 * shop's orders and customers by creation time and its fulfilment queue by status. The existing
 * single-column `tenant_id`, `created_at` and `status` indexes made every one of those reads a
 * bitmap AND across the whole table; these serve them from one live-rows index each.
 */
export default class extends BaseSchema {
    async up() {
        this.schema.raw(
            `CREATE INDEX IF NOT EXISTS "orders_tenant_created_live_idx" ON "orders" ("tenant_id", "created_at") WHERE deleted_at IS NULL`,
        );
        this.schema.raw(
            `CREATE INDEX IF NOT EXISTS "orders_tenant_status_live_idx" ON "orders" ("tenant_id", "status") WHERE deleted_at IS NULL`,
        );
        this.schema.raw(
            `CREATE INDEX IF NOT EXISTS "customers_tenant_created_live_idx" ON "customers" ("tenant_id", "created_at") WHERE deleted_at IS NULL`,
        );
    }

    async down() {
        this.schema.raw(`DROP INDEX IF EXISTS "customers_tenant_created_live_idx"`);
        this.schema.raw(`DROP INDEX IF EXISTS "orders_tenant_status_live_idx"`);
        this.schema.raw(`DROP INDEX IF EXISTS "orders_tenant_created_live_idx"`);
    }
}
