import { BaseSchema } from "@adonisjs/lucid/schema";

/**
 * One mutable subscription row per shop (global control-plane table, no RLS). `plan_id` always
 * equals `tenants.plan_id` — `SubscriptionService` writes both in one transaction. Periods are
 * calendar dates in the billing timezone with an exclusive `current_period_end`. `auto_invoice`
 * gates the renewal job; backfilled rows start with it off so nothing bills until a founder reviews
 * the shop. History lives in `subscription_events`.
 */
export default class extends BaseSchema {
    protected tableName = "subscriptions";

    async up() {
        this.schema.createTable(this.tableName, (table) => {
            table.bigIncrements("id").notNullable();
            table
                .bigInteger("tenant_id")
                .unsigned()
                .notNullable()
                .unique()
                .references("id")
                .inTable("tenants")
                .onDelete("CASCADE");
            table.bigInteger("plan_id").unsigned().notNullable().references("id").inTable("plans").onDelete("RESTRICT");
            table.string("status", 12).notNullable().defaultTo("active");
            table.string("billing_cycle", 8).notNullable().defaultTo("monthly");
            table.bigInteger("price_override").nullable();
            table.date("trial_ends_at").nullable();
            table.date("current_period_start").notNullable();
            table.date("current_period_end").notNullable();
            table.boolean("cancel_at_period_end").notNullable().defaultTo(false);
            table.timestamp("canceled_at", { useTz: true }).nullable();
            table.boolean("auto_invoice").notNullable().defaultTo(true);
            table.bigInteger("pending_plan_id").unsigned().nullable().references("id").inTable("plans").onDelete("RESTRICT");
            table.string("pending_billing_cycle", 8).nullable();
            table.text("billing_name").nullable();
            table.text("billing_phone").nullable();
            table.specificType("billing_email", "citext").nullable();
            table.text("notes").nullable();
            table.timestamp("created_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.timestamp("updated_at", { useTz: true }).notNullable().defaultTo(this.now());
        });
        this.schema.raw(`
            ALTER TABLE ${this.tableName}
                ADD CONSTRAINT subscriptions_status_check CHECK (status IN ('trialing', 'active', 'past_due', 'canceled')),
                ADD CONSTRAINT subscriptions_cycle_check CHECK (billing_cycle IN ('monthly', 'yearly')),
                ADD CONSTRAINT subscriptions_pending_cycle_check
                    CHECK (pending_billing_cycle IS NULL OR pending_billing_cycle IN ('monthly', 'yearly')),
                ADD CONSTRAINT subscriptions_price_override_check CHECK (price_override IS NULL OR price_override >= 0),
                ADD CONSTRAINT subscriptions_period_check CHECK (current_period_end > current_period_start)
        `);
        this.schema.raw(`CREATE INDEX subscriptions_status_idx ON ${this.tableName} (status)`);
        this.schema.raw(`CREATE INDEX subscriptions_period_end_idx ON ${this.tableName} (current_period_end)`);
        this.schema.raw(
            `CREATE INDEX subscriptions_trial_ends_idx ON ${this.tableName} (trial_ends_at) WHERE status = 'trialing'`,
        );
    }

    async down() {
        this.schema.dropTable(this.tableName);
    }
}
