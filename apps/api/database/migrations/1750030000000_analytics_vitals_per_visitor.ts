import { BaseSchema } from "@adonisjs/lucid/schema";

/**
 * Web Vitals rows belong to a visitor (security review finding 5): `analytics_vitals.visitor_hash` (the
 * same keyed hash pageviews use) joins the upsert key, so a beacon can only re-report ITS OWN metric
 * ids (`(tenant_id, visitor_hash, metric_id)`; before, any caller naming another visitor's id
 * overwrote that sample), and the per-visitor daily cap is one indexed count. Rows written before
 * this migration keep `''`.
 */
export default class extends BaseSchema {
    async up() {
        this.schema.alterTable("analytics_vitals", (table) => {
            table.string("visitor_hash", 64).notNullable().defaultTo("");
        });
        this.schema.raw(`ALTER TABLE "analytics_vitals" DROP CONSTRAINT IF EXISTS "analytics_vitals_metric_unique"`);
        this.schema.raw(
            `ALTER TABLE "analytics_vitals" ADD CONSTRAINT "analytics_vitals_visitor_metric_unique" UNIQUE (tenant_id, visitor_hash, metric_id)`,
        );
        this.schema.raw(
            `CREATE INDEX "analytics_vitals_visitor_occurred_idx" ON "analytics_vitals" (tenant_id, visitor_hash, occurred_at)`,
        );
    }

    async down() {
        this.schema.raw(`DROP INDEX IF EXISTS "analytics_vitals_visitor_occurred_idx"`);
        this.schema.raw(`ALTER TABLE "analytics_vitals" DROP CONSTRAINT IF EXISTS "analytics_vitals_visitor_metric_unique"`);
        this.schema.raw(
            `DELETE FROM "analytics_vitals" a USING "analytics_vitals" b WHERE a.tenant_id = b.tenant_id AND a.metric_id = b.metric_id AND a.id < b.id`,
        );
        this.schema.raw(
            `ALTER TABLE "analytics_vitals" ADD CONSTRAINT "analytics_vitals_metric_unique" UNIQUE (tenant_id, metric_id)`,
        );
        this.schema.alterTable("analytics_vitals", (table) => {
            table.dropColumn("visitor_hash");
        });
    }
}
