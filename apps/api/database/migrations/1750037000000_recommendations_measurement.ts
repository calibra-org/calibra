import { BaseSchema } from "@adonisjs/lucid/schema";

/**
 * Recommendations, Phase 0 measurement (`docs/recommendations-reference.md`, D15, D20).
 *
 * - `rec_platform_reads`: the pooled, visitor-level read of an experiment across every shop (the
 *   "measured gain across all shops" the admin's Recommendations card shows), recomputed by the
 *   `recs-rollup` schedule. Control plane: no tenant column and no per-shop data, only aggregates.
 * - A partial index on `analytics_sessions` for the visits that carry an experiment arm, so the
 *   pooled read and a shop's own estimate scan only those.
 */
export default class extends BaseSchema {
    async up() {
        this.schema.createTable("rec_platform_reads", (table) => {
            table.string("key", 64).notNullable().primary();
            table.jsonb("read").notNullable();
            table.timestamp("computed_at", { useTz: true }).notNullable().defaultTo(this.now());
        });
        this.schema.raw(
            `CREATE INDEX "analytics_sessions_rec_arm_idx" ON "analytics_sessions" (tenant_id, started_at) WHERE rec_variant IS NOT NULL`,
        );
    }

    async down() {
        this.schema.raw("DROP INDEX IF EXISTS analytics_sessions_rec_arm_idx");
        this.schema.dropTable("rec_platform_reads");
    }
}
