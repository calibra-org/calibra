import { BaseSchema } from "@adonisjs/lucid/schema";

/**
 * Operator-issued invoices (global control-plane table, no RLS). Financial records: the tenant FK is
 * RESTRICT so a shop with invoices can't be hard-deleted. Money is BIGINT Rial minor units with
 * server-computed totals (`total = subtotal − discount_total + tax_total`, `amount_paid ≤ total`);
 * `amount_due` is a stored generated column. `number` is assigned on issue from the
 * `billing_settings` sequence (gapless, row-locked). `idempotency_key` makes renewal / setup issuing
 * safe to retry (`sub:{subscription_id}:{period_start}`, `setup:{tenant_id}`).
 */
export default class extends BaseSchema {
    protected tableName = "invoices";

    async up() {
        this.schema.createTable(this.tableName, (table) => {
            table.bigIncrements("id").notNullable();
            table.string("number", 32).nullable();
            table.bigInteger("tenant_id").unsigned().notNullable().references("id").inTable("tenants").onDelete("RESTRICT");
            table
                .bigInteger("subscription_id")
                .unsigned()
                .nullable()
                .references("id")
                .inTable("subscriptions")
                .onDelete("SET NULL");
            table.string("kind", 12).notNullable();
            table.string("status", 14).notNullable().defaultTo("draft");
            table.string("currency_code", 8).notNullable().defaultTo("IRR");
            table.bigInteger("subtotal").notNullable().defaultTo(0);
            table.bigInteger("discount_total").notNullable().defaultTo(0);
            table.bigInteger("tax_total").notNullable().defaultTo(0);
            table.bigInteger("total").notNullable().defaultTo(0);
            table.bigInteger("amount_paid").notNullable().defaultTo(0);
            table.date("period_start").nullable();
            table.date("period_end").nullable();
            table.timestamp("issued_at", { useTz: true }).nullable();
            table.date("due_at").nullable();
            table.timestamp("paid_at", { useTz: true }).nullable();
            table.timestamp("voided_at", { useTz: true }).nullable();
            table.text("void_reason").nullable();
            table.timestamp("flagged_at", { useTz: true }).nullable();
            table.text("notes").nullable();
            table.text("internal_note").nullable();
            table.string("idempotency_key", 96).nullable().unique();
            table
                .bigInteger("created_by_platform_user_id")
                .unsigned()
                .nullable()
                .references("id")
                .inTable("platform_users")
                .onDelete("SET NULL");
            table.timestamp("created_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.timestamp("updated_at", { useTz: true }).notNullable().defaultTo(this.now());
        });
        this.schema.raw(
            `ALTER TABLE ${this.tableName} ADD COLUMN amount_due bigint GENERATED ALWAYS AS (total - amount_paid) STORED`,
        );
        this.schema.raw(`
            ALTER TABLE ${this.tableName}
                ADD CONSTRAINT invoices_kind_check CHECK (kind IN ('subscription', 'setup', 'manual')),
                ADD CONSTRAINT invoices_status_check CHECK (status IN ('draft', 'open', 'paid', 'void', 'uncollectible')),
                ADD CONSTRAINT invoices_money_check CHECK (
                    subtotal >= 0 AND discount_total >= 0 AND tax_total >= 0 AND total >= 0 AND amount_paid >= 0
                ),
                ADD CONSTRAINT invoices_total_check CHECK (total = subtotal - discount_total + tax_total),
                ADD CONSTRAINT invoices_paid_check CHECK (amount_paid <= total),
                ADD CONSTRAINT invoices_due_check CHECK (status = 'draft' OR due_at IS NOT NULL)
        `);
        this.schema.raw(`CREATE UNIQUE INDEX invoices_number_unique ON ${this.tableName} (number) WHERE number IS NOT NULL`);
        this.schema.raw(`CREATE INDEX invoices_tenant_idx ON ${this.tableName} (tenant_id, created_at DESC)`);
        this.schema.raw(`CREATE INDEX invoices_status_due_idx ON ${this.tableName} (status, due_at)`);
        this.schema.raw(`CREATE INDEX invoices_issued_idx ON ${this.tableName} (issued_at)`);
    }

    async down() {
        this.schema.dropTable(this.tableName);
    }
}
