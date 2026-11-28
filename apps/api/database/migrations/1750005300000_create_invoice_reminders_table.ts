import { BaseSchema } from "@adonisjs/lucid/schema";

/**
 * Reminder log per invoice. `offset_days` is the cadence day relative to `due_at` (null = a manual
 * reminder); the partial unique index on `(invoice_id, offset_days)` is what makes the automatic
 * cadence idempotent — a second dunning run inserts nothing and therefore sends nothing.
 */
export default class extends BaseSchema {
    protected tableName = "invoice_reminders";

    async up() {
        this.schema.createTable(this.tableName, (table) => {
            table.bigIncrements("id").notNullable();
            table.bigInteger("invoice_id").unsigned().notNullable().references("id").inTable("invoices").onDelete("CASCADE");
            table.smallint("offset_days").nullable();
            table.string("channel", 8).notNullable().defaultTo("email");
            table.specificType("recipient", "citext").nullable();
            table.string("status", 8).notNullable();
            table.text("skip_reason").nullable();
            table.timestamp("sent_at", { useTz: true }).notNullable().defaultTo(this.now());
        });
        this.schema.raw(`
            ALTER TABLE ${this.tableName}
                ADD CONSTRAINT invoice_reminders_channel_check CHECK (channel IN ('email')),
                ADD CONSTRAINT invoice_reminders_status_check CHECK (status IN ('queued', 'skipped', 'failed'))
        `);
        this.schema.raw(
            `CREATE UNIQUE INDEX invoice_reminders_offset_unique ON ${this.tableName} (invoice_id, offset_days) WHERE offset_days IS NOT NULL`,
        );
    }

    async down() {
        this.schema.dropTable(this.tableName);
    }
}
