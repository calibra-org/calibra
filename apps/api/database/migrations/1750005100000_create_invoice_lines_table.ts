import { BaseSchema } from "@adonisjs/lucid/schema";

/**
 * Invoice line items. `line_total = quantity × unit_amount`, negated for `discount` lines; the
 * invoice totals are derived from these server-side only.
 */
export default class extends BaseSchema {
    protected tableName = "invoice_lines";

    async up() {
        this.schema.createTable(this.tableName, (table) => {
            table.bigIncrements("id").notNullable();
            table.bigInteger("invoice_id").unsigned().notNullable().references("id").inTable("invoices").onDelete("CASCADE");
            table.smallint("position").notNullable().defaultTo(0);
            table.string("kind", 12).notNullable();
            table.text("description").notNullable();
            table.integer("quantity").notNullable().defaultTo(1);
            table.bigInteger("unit_amount").notNullable();
            table.bigInteger("line_total").notNullable();
            table.bigInteger("plan_id").unsigned().nullable().references("id").inTable("plans").onDelete("SET NULL");
            table.date("period_start").nullable();
            table.date("period_end").nullable();
        });
        this.schema.raw(`
            ALTER TABLE ${this.tableName}
                ADD CONSTRAINT invoice_lines_kind_check CHECK (kind IN ('plan', 'setup', 'discount', 'adjustment', 'custom')),
                ADD CONSTRAINT invoice_lines_quantity_check CHECK (quantity >= 1),
                ADD CONSTRAINT invoice_lines_unit_check CHECK (unit_amount >= 0),
                ADD CONSTRAINT invoice_lines_description_check CHECK (char_length(description) BETWEEN 1 AND 300),
                ADD CONSTRAINT invoice_lines_total_check CHECK (
                    line_total = CASE WHEN kind = 'discount' THEN -(quantity * unit_amount) ELSE quantity * unit_amount END
                )
        `);
        this.schema.raw(`CREATE INDEX invoice_lines_invoice_idx ON ${this.tableName} (invoice_id, position)`);
    }

    async down() {
        this.schema.dropTable(this.tableName);
    }
}
