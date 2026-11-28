import { BaseSchema } from "@adonisjs/lucid/schema";

/**
 * One health computation per tenant per Tehran day (global control-plane table, no RLS). The latest
 * computation of the day overwrites (`UNIQUE (tenant_id, day)`); `HealthComputeJob` prunes rows
 * older than 180 days. `signals` is versioned (`{ version, signals: [...], flags: [...] }`) so the
 * weights can evolve without rewriting history.
 */
export default class extends BaseSchema {
    protected tableName = "tenant_health_snapshots";

    async up() {
        this.schema.createTable(this.tableName, (table) => {
            table.bigIncrements("id").notNullable();
            table.bigInteger("tenant_id").unsigned().notNullable().references("id").inTable("tenants").onDelete("CASCADE");
            table.date("day").notNullable();
            table.smallint("score").nullable();
            table.string("band", 10).nullable();
            table.jsonb("signals").notNullable();
            table.timestamp("computed_at", { useTz: true }).notNullable().defaultTo(this.now());

            table.unique(["tenant_id", "day"], { indexName: "tenant_health_snapshots_tenant_day_unique" });
        });
        this.schema.raw(
            `ALTER TABLE tenant_health_snapshots ADD CONSTRAINT tenant_health_snapshots_band_check CHECK (band IS NULL OR band IN ('healthy', 'warning', 'critical', 'unknown'))`,
        );
        this.schema.raw(`CREATE INDEX tenant_health_snapshots_day_idx ON tenant_health_snapshots (day)`);
    }

    async down() {
        this.schema.dropTable(this.tableName);
    }
}
