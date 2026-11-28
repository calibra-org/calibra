import { BaseSchema } from "@adonisjs/lucid/schema";

/**
 * Global billing configuration for the operators console — a singleton row (`id = 1`, enforced by a
 * CHECK). Holds the dunning timings, invoice numbering, the (unused in v1) tax-rate seam and the
 * seller / bank details printed on invoices and reminder mail. Control-plane table: no RLS, read and
 * written only on `postgres_admin`. Billing dates elsewhere are calendar dates in `timezone`.
 *
 * `display_currency` is the console's display unit (toman); storage stays Rial minor units. It is not
 * a foreign key to `currencies` because that reference table is seeded after migrations run.
 */
export default class extends BaseSchema {
    protected tableName = "billing_settings";

    async up() {
        this.schema.createTable(this.tableName, (table) => {
            table.smallint("id").primary().notNullable().defaultTo(1);
            table.string("timezone", 64).notNullable().defaultTo("Asia/Tehran");
            table.string("display_currency", 8).notNullable().defaultTo("IRT");
            table.string("invoice_prefix", 12).notNullable().defaultTo("CAL");
            table.bigInteger("next_invoice_seq").notNullable().defaultTo(1001);
            table.smallint("invoice_due_days").notNullable().defaultTo(7);
            table.smallint("renewal_lead_days").notNullable().defaultTo(7);
            table.smallint("grace_days").notNullable().defaultTo(7);
            table.smallint("suspension_threshold_days").notNullable().defaultTo(14);
            table.specificType("reminder_offsets", "smallint[]").notNullable().defaultTo(this.raw("'{-3,0,3,7,14}'"));
            table.boolean("reminders_enabled").notNullable().defaultTo(true);
            table.integer("tax_rate_bp").notNullable().defaultTo(0);
            table.text("seller_legal_name").nullable();
            table.text("seller_national_id").nullable();
            table.text("seller_economic_code").nullable();
            table.text("seller_address").nullable();
            table.text("seller_phone").nullable();
            table.string("bank_card_number", 19).nullable();
            table.string("bank_iban", 26).nullable();
            table.text("bank_account_holder").nullable();
            table.text("bank_name").nullable();
            table.specificType("reply_to_email", "citext").nullable();
            table.timestamp("updated_at", { useTz: true }).notNullable().defaultTo(this.now());
        });
        this.schema.raw(`
            ALTER TABLE ${this.tableName}
                ADD CONSTRAINT billing_settings_singleton_check CHECK (id = 1),
                ADD CONSTRAINT billing_settings_prefix_check CHECK (invoice_prefix ~ '^[A-Z0-9]{1,12}$'),
                ADD CONSTRAINT billing_settings_seq_check CHECK (next_invoice_seq >= 1),
                ADD CONSTRAINT billing_settings_tax_check CHECK (tax_rate_bp BETWEEN 0 AND 3000),
                ADD CONSTRAINT billing_settings_threshold_check CHECK (suspension_threshold_days >= grace_days)
        `);
        this.schema.raw(`INSERT INTO ${this.tableName} (id) VALUES (1) ON CONFLICT (id) DO NOTHING`);
    }

    async down() {
        this.schema.dropTable(this.tableName);
    }
}
