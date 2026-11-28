import { BaseSchema } from "@adonisjs/lucid/schema";

/**
 * Denormalized health on the tenant registry, copied from the latest `tenant_health_snapshots` row
 * by `HealthScoreService` so the fleet list can filter by band and sort by score without a join.
 * `health_band` null means "never computed" (the console reads it as `unknown`).
 */
export default class extends BaseSchema {
    protected tableName = "tenants";

    async up() {
        this.schema.alterTable(this.tableName, (table) => {
            table.smallint("health_score").nullable();
            table.string("health_band", 10).nullable();
            table.timestamp("health_computed_at", { useTz: true }).nullable();
        });
        this.schema.raw(
            `ALTER TABLE tenants ADD CONSTRAINT tenants_health_score_range CHECK (health_score IS NULL OR health_score BETWEEN 0 AND 100)`,
        );
        this.schema.raw(
            `ALTER TABLE tenants ADD CONSTRAINT tenants_health_band_check CHECK (health_band IS NULL OR health_band IN ('healthy', 'warning', 'critical', 'unknown'))`,
        );
        this.schema.raw(`CREATE INDEX tenants_health_band_idx ON tenants (health_band)`);
    }

    async down() {
        this.schema.raw(`DROP INDEX IF EXISTS tenants_health_band_idx`);
        this.schema.raw(`ALTER TABLE tenants DROP CONSTRAINT IF EXISTS tenants_health_band_check`);
        this.schema.raw(`ALTER TABLE tenants DROP CONSTRAINT IF EXISTS tenants_health_score_range`);
        this.schema.alterTable(this.tableName, (table) => {
            table.dropColumns("health_score", "health_band", "health_computed_at");
        });
    }
}
