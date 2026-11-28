import { BaseSchema } from "@adonisjs/lucid/schema";

/**
 * `tenants.last_admin_activity_at` — the latest successful shop-admin request, written by the
 * request-stats flusher (`TenantRequestStats`) with `GREATEST(existing, observed)` so replicas never
 * move it backwards. Feeds the health score's activity signal ("going quiet").
 */
export default class extends BaseSchema {
    protected tableName = "tenants";

    async up() {
        this.schema.alterTable(this.tableName, (table) => {
            table.timestamp("last_admin_activity_at", { useTz: true }).nullable();
        });
        /** Seed from the last admin sign-in so existing shops don't all start as "never active". */
        this.schema.raw(
            `UPDATE tenants t SET last_admin_activity_at = u.last_login
             FROM (SELECT tenant_id, MAX(last_login_at) AS last_login FROM users
                   WHERE role = 'admin' AND deleted_at IS NULL GROUP BY tenant_id) u
             WHERE u.tenant_id = t.id AND t.last_admin_activity_at IS NULL`,
        );
    }

    async down() {
        this.schema.alterTable(this.tableName, (table) => {
            table.dropColumn("last_admin_activity_at");
        });
    }
}
