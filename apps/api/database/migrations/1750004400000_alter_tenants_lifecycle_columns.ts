import { BaseSchema } from "@adonisjs/lucid/schema";

/**
 * Lifecycle bookkeeping on the tenant registry (global, no RLS). `status` and its CHECK are
 * unchanged — these columns only denormalize the latest transition (reason + timestamps) for list
 * tooltips, and add maintenance mode, an orthogonal flag valid only while `active`.
 * `maintenance_until` is informational (drives `Retry-After`); it is never auto-cleared.
 */
export default class extends BaseSchema {
    protected tableName = "tenants";

    async up() {
        this.schema.alterTable(this.tableName, (table) => {
            table.text("status_reason").nullable();
            table.timestamp("suspended_at", { useTz: true }).nullable();
            table.timestamp("archived_at", { useTz: true }).nullable();
            table.boolean("maintenance_mode").notNullable().defaultTo(false);
            table.text("maintenance_message").nullable();
            table.timestamp("maintenance_until", { useTz: true }).nullable();
        });
        this.schema.raw(
            `ALTER TABLE tenants ADD CONSTRAINT tenants_maintenance_message_length CHECK (maintenance_message IS NULL OR char_length(maintenance_message) <= 500)`,
        );
        this.schema.raw(`CREATE INDEX tenants_maintenance_mode_idx ON tenants (maintenance_mode) WHERE maintenance_mode`);
        /** Backfill the timestamps for shops already off the active path. */
        this.schema.raw(`UPDATE tenants SET suspended_at = updated_at WHERE status = 'suspended' AND suspended_at IS NULL`);
        this.schema.raw(`UPDATE tenants SET archived_at = updated_at WHERE status = 'archived' AND archived_at IS NULL`);
    }

    async down() {
        this.schema.raw(`DROP INDEX IF EXISTS tenants_maintenance_mode_idx`);
        this.schema.raw(`ALTER TABLE tenants DROP CONSTRAINT IF EXISTS tenants_maintenance_message_length`);
        this.schema.alterTable(this.tableName, (table) => {
            table.dropColumns(
                "status_reason",
                "suspended_at",
                "archived_at",
                "maintenance_mode",
                "maintenance_message",
                "maintenance_until",
            );
        });
    }
}
