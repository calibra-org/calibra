import { BaseSchema } from "@adonisjs/lucid/schema";

/**
 * Manually recorded payments against one invoice each (partial payments allowed). Financial records:
 * tenant + invoice FKs are RESTRICT. `gateway` / `gateway_payload` are the seam for a future PSP and
 * the `gateway` method is rejected by the v1 validator. Duplicate tracking numbers are detected by
 * `PaymentService` (409 unless the operator overrides), so `(method, reference)` is indexed but not
 * unique — a hard unique index would make the documented override impossible.
 */
export default class extends BaseSchema {
    protected tableName = "payments";

    async up() {
        this.schema.createTable(this.tableName, (table) => {
            table.bigIncrements("id").notNullable();
            table.bigInteger("tenant_id").unsigned().notNullable().references("id").inTable("tenants").onDelete("RESTRICT");
            table.bigInteger("invoice_id").unsigned().notNullable().references("id").inTable("invoices").onDelete("RESTRICT");
            table.bigInteger("amount").notNullable();
            table.string("method", 16).notNullable();
            table.string("reference", 120).nullable();
            table.date("paid_on").notNullable();
            table.text("payer_name").nullable();
            table.text("receipt_note").nullable();
            table.string("status", 10).notNullable().defaultTo("recorded");
            table.timestamp("reversed_at", { useTz: true }).nullable();
            table.text("reverse_reason").nullable();
            table.string("gateway", 32).nullable();
            table.jsonb("gateway_payload").nullable();
            table
                .bigInteger("recorded_by_platform_user_id")
                .unsigned()
                .nullable()
                .references("id")
                .inTable("platform_users")
                .onDelete("SET NULL");
            table.timestamp("created_at", { useTz: true }).notNullable().defaultTo(this.now());
        });
        this.schema.raw(`
            ALTER TABLE ${this.tableName}
                ADD CONSTRAINT payments_amount_check CHECK (amount > 0),
                ADD CONSTRAINT payments_method_check CHECK (method IN ('card_to_card', 'bank_transfer', 'cash', 'other', 'gateway')),
                ADD CONSTRAINT payments_status_check CHECK (status IN ('recorded', 'reversed')),
                ADD CONSTRAINT payments_receipt_note_check CHECK (receipt_note IS NULL OR char_length(receipt_note) <= 1000)
        `);
        this.schema.raw(
            `CREATE INDEX payments_reference_idx ON ${this.tableName} (method, reference) WHERE reference IS NOT NULL AND status = 'recorded'`,
        );
        this.schema.raw(`CREATE INDEX payments_invoice_idx ON ${this.tableName} (invoice_id)`);
        this.schema.raw(`CREATE INDEX payments_tenant_idx ON ${this.tableName} (tenant_id, paid_on DESC)`);
    }

    async down() {
        this.schema.dropTable(this.tableName);
    }
}
