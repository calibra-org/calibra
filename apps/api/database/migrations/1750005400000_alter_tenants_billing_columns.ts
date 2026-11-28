import { BaseSchema } from "@adonisjs/lucid/schema";

/**
 * Denormalized billing state on the tenant registry, written only by `BillingStateService`:
 * `billing_balance_due` (Σ `amount_due` of open invoices), `billing_overdue_since` (oldest overdue
 * `due_at`) and `billing_flagged_at` (when the shop became "due for suspension"). They let the fleet
 * list filter and sort by balance without aggregating invoices per row.
 */
export default class extends BaseSchema {
    protected tableName = "tenants";

    async up() {
        this.schema.alterTable(this.tableName, (table) => {
            table.bigInteger("billing_balance_due").notNullable().defaultTo(0);
            table.date("billing_overdue_since").nullable();
            table.timestamp("billing_flagged_at", { useTz: true }).nullable();
        });
        this.schema.raw(`CREATE INDEX tenants_billing_overdue_idx ON tenants (billing_overdue_since)`);
    }

    async down() {
        this.schema.raw(`DROP INDEX IF EXISTS tenants_billing_overdue_idx`);
        this.schema.alterTable(this.tableName, (table) => {
            table.dropColumns("billing_balance_due", "billing_overdue_since", "billing_flagged_at");
        });
    }
}
