import { BaseSchema } from "@adonisjs/lucid/schema";

/**
 * Phase 1 marketing leads: the "leave your number" form on raayti.com, one row per phone. Global
 * control-plane data like `platform_users` (no `tenant_id`, no RLS), read and written only on the
 * `postgres_admin` connection.
 *
 * A repeat submit of the same phone updates its live row (`shop_name`, `source_ref`, the hashes),
 * bumps `submit_count` and sets `last_submitted_at`; `created_at` is never overwritten, so "new leads
 * in the last 24 h" stays honest. The partial unique index leaves rows marked `spam` out, so a number
 * once flagged can still come back as a fresh lead. `ip_hash` / `ua_hash` are HMACs keyed by
 * `APP_KEY`: enough to spot one source behind many numbers, never the raw address.
 */
export default class extends BaseSchema {
    protected tableName = "platform_leads";

    async up() {
        this.schema.createTable(this.tableName, (table) => {
            table.bigIncrements("id").notNullable();
            table.string("phone", 16).notNullable();
            table.string("shop_name", 120).nullable();
            table.string("source_ref", 32).nullable();
            table.string("status", 16).notNullable().defaultTo("new");
            table.text("note").nullable();
            table.string("ip_hash", 64).nullable();
            table.string("ua_hash", 64).nullable();
            table.integer("submit_count").notNullable().defaultTo(1);
            table.timestamp("last_submitted_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.timestamp("created_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.timestamp("updated_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.timestamp("contacted_at", { useTz: true }).nullable();
            table
                .bigInteger("contacted_by")
                .unsigned()
                .nullable()
                .references("id")
                .inTable("platform_users")
                .onDelete("SET NULL");

            table.index(["phone"], "platform_leads_phone_idx");
        });
        this.schema.raw(
            `ALTER TABLE ${this.tableName} ADD CONSTRAINT platform_leads_status_check CHECK (status IN ('new', 'contacted', 'converted', 'spam'))`,
        );
        this.schema.raw(`CREATE INDEX platform_leads_status_created_idx ON ${this.tableName} (status, created_at DESC)`);
        this.schema.raw(`CREATE UNIQUE INDEX platform_leads_phone_live_uq ON ${this.tableName} (phone) WHERE status <> 'spam'`);
    }

    async down() {
        this.schema.dropTable(this.tableName);
    }
}
