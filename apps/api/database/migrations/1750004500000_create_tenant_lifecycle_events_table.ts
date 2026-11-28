import { BaseSchema } from "@adonisjs/lucid/schema";

const KINDS = [
    "provisioned",
    "suspended",
    "restored",
    "archived",
    "unarchived",
    "maintenance_on",
    "maintenance_off",
    "flagged_for_suspension",
    "flag_cleared",
];
const REASON_CODES = ["non_payment", "client_request", "abuse", "migration", "technical", "other"];

/**
 * Append-only lifecycle timeline per shop (global control-plane table, no RLS). Every status /
 * maintenance transition writes one row through `TenantLifecycleService`; `actor_platform_user_id`
 * null means the system (dunning flags, backfill). Backfills a `provisioned` event per existing shop
 * and a matching `suspended` / `archived` event for shops already in that state.
 */
export default class extends BaseSchema {
    protected tableName = "tenant_lifecycle_events";

    async up() {
        this.schema.createTable(this.tableName, (table) => {
            table.bigIncrements("id").notNullable();
            table.bigInteger("tenant_id").unsigned().notNullable().references("id").inTable("tenants").onDelete("CASCADE");
            table.string("kind", 24).notNullable();
            table.string("from_status", 16).nullable();
            table.string("to_status", 16).nullable();
            table.string("reason_code", 16).nullable();
            table.text("reason").nullable();
            table
                .bigInteger("actor_platform_user_id")
                .unsigned()
                .nullable()
                .references("id")
                .inTable("platform_users")
                .onDelete("SET NULL");
            table.jsonb("metadata").notNullable().defaultTo(this.raw("'{}'::jsonb"));
            table.timestamp("occurred_at", { useTz: true }).notNullable().defaultTo(this.now());
        });
        this.schema.raw(`
            ALTER TABLE ${this.tableName}
                ADD CONSTRAINT tenant_lifecycle_events_kind_check CHECK (kind IN (${KINDS.map((k) => `'${k}'`).join(", ")})),
                ADD CONSTRAINT tenant_lifecycle_events_reason_code_check
                    CHECK (reason_code IS NULL OR reason_code IN (${REASON_CODES.map((k) => `'${k}'`).join(", ")}))
        `);
        this.schema.raw(`CREATE INDEX tenant_lifecycle_events_tenant_idx ON ${this.tableName} (tenant_id, occurred_at DESC)`);

        this.schema.raw(`
            INSERT INTO ${this.tableName} (tenant_id, kind, to_status, occurred_at)
            SELECT id, 'provisioned', 'active', created_at FROM tenants
        `);
        this.schema.raw(`
            INSERT INTO ${this.tableName} (tenant_id, kind, from_status, to_status, reason_code, reason, occurred_at)
            SELECT id, status, 'active', status, 'other', 'Backfilled — status predates lifecycle tracking', updated_at
            FROM tenants WHERE status IN ('suspended', 'archived')
        `);
    }

    async down() {
        this.schema.dropTable(this.tableName);
    }
}
