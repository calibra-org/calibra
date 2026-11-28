import { BaseSchema } from "@adonisjs/lucid/schema";

/**
 * Plan pricing + catalog hygiene for the operators console. Global control-plane table (no RLS).
 * Prices are BIGINT Rial minor units; `yearly_price` is stored explicitly (not derived) so a founder
 * can price the yearly cycle freely — the console shows the implied discount. `archived_at` hides a
 * plan from pickers without breaking the tenants that still reference it (FK RESTRICT stays).
 */
export default class extends BaseSchema {
    protected tableName = "plans";

    async up() {
        this.schema.alterTable(this.tableName, (table) => {
            table.text("description").nullable();
            table.bigInteger("monthly_price").notNullable().defaultTo(0);
            table.bigInteger("yearly_price").notNullable().defaultTo(0);
            table.bigInteger("setup_fee").notNullable().defaultTo(0);
            table.smallint("trial_days").notNullable().defaultTo(0);
            table.integer("sort_order").notNullable().defaultTo(0);
            table.timestamp("archived_at", { useTz: true }).nullable();
        });
        this.schema.raw(`
            ALTER TABLE plans
                ADD CONSTRAINT plans_monthly_price_check CHECK (monthly_price >= 0),
                ADD CONSTRAINT plans_yearly_price_check CHECK (yearly_price >= 0),
                ADD CONSTRAINT plans_setup_fee_check CHECK (setup_fee >= 0),
                ADD CONSTRAINT plans_trial_days_check CHECK (trial_days BETWEEN 0 AND 90),
                ADD CONSTRAINT plans_archived_not_default_check CHECK (archived_at IS NULL OR is_default = false)
        `);
        /** Keep the historical key ordering as the initial sort order. */
        this.schema.raw(`
            UPDATE plans SET sort_order = ranked.rn * 10
            FROM (SELECT id, ROW_NUMBER() OVER (ORDER BY key) AS rn FROM plans) AS ranked
            WHERE plans.id = ranked.id
        `);
    }

    async down() {
        this.schema.raw(`
            ALTER TABLE plans
                DROP CONSTRAINT IF EXISTS plans_monthly_price_check,
                DROP CONSTRAINT IF EXISTS plans_yearly_price_check,
                DROP CONSTRAINT IF EXISTS plans_setup_fee_check,
                DROP CONSTRAINT IF EXISTS plans_trial_days_check,
                DROP CONSTRAINT IF EXISTS plans_archived_not_default_check
        `);
        this.schema.alterTable(this.tableName, (table) => {
            table.dropColumns(
                "description",
                "monthly_price",
                "yearly_price",
                "setup_fee",
                "trial_days",
                "sort_order",
                "archived_at",
            );
        });
    }
}
