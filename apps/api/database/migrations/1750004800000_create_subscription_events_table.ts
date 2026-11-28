import { BaseSchema } from "@adonisjs/lucid/schema";

const KINDS = [
    "created",
    "plan_changed",
    "plan_change_scheduled",
    "cycle_changed",
    "price_changed",
    "trial_extended",
    "trial_converted",
    "canceled",
    "reactivated",
    "status_changed",
    "period_renewed",
];

/**
 * Append-only history of a subscription (global, no RLS). `actor_platform_user_id` null means the
 * system (renewal / dunning jobs, backfill). `from` / `to` carry the changed fields only.
 */
export default class extends BaseSchema {
    protected tableName = "subscription_events";

    async up() {
        this.schema.createTable(this.tableName, (table) => {
            table.bigIncrements("id").notNullable();
            table
                .bigInteger("subscription_id")
                .unsigned()
                .notNullable()
                .references("id")
                .inTable("subscriptions")
                .onDelete("CASCADE");
            table.bigInteger("tenant_id").unsigned().notNullable();
            table.string("kind", 24).notNullable();
            table.jsonb("from").nullable();
            table.jsonb("to").nullable();
            table
                .bigInteger("actor_platform_user_id")
                .unsigned()
                .nullable()
                .references("id")
                .inTable("platform_users")
                .onDelete("SET NULL");
            table.text("note").nullable();
            table.timestamp("occurred_at", { useTz: true }).notNullable().defaultTo(this.now());
        });
        this.schema.raw(
            `ALTER TABLE ${this.tableName} ADD CONSTRAINT subscription_events_kind_check CHECK (kind IN (${KINDS.map((k) => `'${k}'`).join(", ")}))`,
        );
        this.schema.raw(`CREATE INDEX subscription_events_tenant_idx ON ${this.tableName} (tenant_id, occurred_at DESC)`);
    }

    async down() {
        this.schema.dropTable(this.tableName);
    }
}
