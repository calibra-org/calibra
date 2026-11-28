import { BaseSchema } from "@adonisjs/lucid/schema";

/**
 * Operator audit trail for every control-plane mutation (plan edits, provisioning, domain changes,
 * impersonation, lifecycle, billing). The tenant-side `admin_audit_log` can't serve here — its actor
 * FK points at tenant `users`. Global table: no `tenant_id` RLS; `tenant_id` is a plain nullable
 * column for per-shop filtering, and it carries no FK so audit rows outlive a hard-deleted tenant.
 * `payload` holds the inputs or diff and must never contain secrets.
 */
export default class extends BaseSchema {
    protected tableName = "platform_audit_log";

    async up() {
        this.schema.createTable(this.tableName, (table) => {
            table.bigIncrements("id").notNullable();
            table
                .bigInteger("actor_platform_user_id")
                .unsigned()
                .nullable()
                .references("id")
                .inTable("platform_users")
                .onDelete("SET NULL");
            table.string("action", 64).notNullable();
            table.string("entity_kind", 32).notNullable();
            table.bigInteger("entity_id").nullable();
            table.bigInteger("tenant_id").nullable();
            table.jsonb("payload").notNullable().defaultTo(this.raw("'{}'::jsonb"));
            table.string("ip_address", 45).nullable();
            table.timestamp("occurred_at", { useTz: true }).notNullable().defaultTo(this.now());

            table.index(["entity_kind", "entity_id"], "platform_audit_log_entity_idx");
        });
        this.schema.raw(
            `CREATE INDEX platform_audit_log_tenant_idx ON ${this.tableName} (tenant_id, occurred_at DESC) WHERE tenant_id IS NOT NULL`,
        );
    }

    async down() {
        this.schema.dropTable(this.tableName);
    }
}
