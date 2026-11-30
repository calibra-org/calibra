import { BaseSchema } from "@adonisjs/lucid/schema";

const PREDICATE = "tenant_id = NULLIF(current_setting('app.current_tenant', true), '')::bigint";

/**
 * Real-user Web Vitals for the Audience report's Speed card and the console's Speed tab. Two
 * tenant-scoped tables, FORCE RLS like the rest of the Audience schema (see `apps/api/AGENTS.md`,
 * "Audience analytics → Web Vitals"):
 *
 * - `analytics_vitals` — one row per metric per page view (LCP, INP, CLS, FCP, TTFB), as measured
 *   in the shopper's browser by `web-vitals` and forwarded by the storefront BFF. `metric_id` is the
 *   library's per-page-view id: a metric re-reported for the same view (CLS / INP grow until the
 *   page is hidden) updates its row instead of adding one. The rating is re-derived here from the
 *   value. Raw rows are kept 30 days.
 * - `analytics_vitals_daily` — the rollup: per (shop, Tehran day, metric, dimension, key) the p75,
 *   the sample count and the good / needs-improvement / poor counts. Rebuilt with the Audience
 *   rollup every 15 minutes; kept 13 months.
 */
export default class extends BaseSchema {
    async up() {
        this.schema.createTable("analytics_vitals", (table) => {
            table.bigIncrements("id").notNullable();
            table.bigInteger("tenant_id").unsigned().notNullable().references("id").inTable("tenants").onDelete("CASCADE");
            table
                .bigInteger("session_id")
                .unsigned()
                .nullable()
                .references("id")
                .inTable("analytics_sessions")
                .onDelete("SET NULL");
            table.string("metric_id", 64).notNullable();
            table.timestamp("occurred_at", { useTz: true }).notNullable();
            table.string("path", 255).notNullable();
            table.string("page_type", 12).notNullable();
            table.string("metric", 4).notNullable();
            table.double("value").notNullable();
            table.string("rating", 4).notNullable();
            table.string("nav_type", 24).nullable();
            table.string("device", 8).notNullable();
            table.string("connection", 8).nullable();
            table.string("target", 160).nullable();
            table.unique(["tenant_id", "metric_id"], { indexName: "analytics_vitals_metric_unique" });
            table.index(["tenant_id", "occurred_at"], "analytics_vitals_tenant_occurred_idx");
        });
        this.schema.raw(`CREATE INDEX "analytics_vitals_occurred_brin" ON "analytics_vitals" USING brin (occurred_at)`);
        this.schema.raw(
            `ALTER TABLE "analytics_vitals" ADD CONSTRAINT "analytics_vitals_metric_check" CHECK (metric IN ('LCP', 'INP', 'CLS', 'FCP', 'TTFB'))`,
        );
        this.schema.raw(
            `ALTER TABLE "analytics_vitals" ADD CONSTRAINT "analytics_vitals_rating_check" CHECK (rating IN ('good', 'ni', 'poor'))`,
        );
        this.schema.raw(
            `ALTER TABLE "analytics_vitals" ADD CONSTRAINT "analytics_vitals_device_check" CHECK (device IN ('mobile', 'tablet', 'desktop'))`,
        );
        this.schema.raw(`ALTER TABLE "analytics_vitals" ADD CONSTRAINT "analytics_vitals_value_check" CHECK (value >= 0)`);

        this.schema.createTable("analytics_vitals_daily", (table) => {
            table.bigInteger("tenant_id").unsigned().notNullable().references("id").inTable("tenants").onDelete("CASCADE");
            table.date("day").notNullable();
            table.string("metric", 4).notNullable();
            table.string("dimension", 24).notNullable();
            table.string("key", 255).notNullable();
            table.integer("samples").notNullable().defaultTo(0);
            table.double("p75").notNullable();
            table.integer("good").notNullable().defaultTo(0);
            table.integer("ni").notNullable().defaultTo(0);
            table.integer("poor").notNullable().defaultTo(0);
            table.timestamp("computed_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.primary(["tenant_id", "day", "metric", "dimension", "key"], { constraintName: "analytics_vitals_daily_pk" });
        });
        this.schema.raw(`CREATE INDEX "analytics_vitals_daily_day_idx" ON "analytics_vitals_daily" (day, dimension)`);

        for (const table of ["analytics_vitals", "analytics_vitals_daily"]) {
            this.schema.raw(
                `ALTER TABLE "${table}" ALTER COLUMN tenant_id SET DEFAULT nullif(current_setting('app.current_tenant', true), '')::bigint`,
            );
            this.schema.raw(`ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY`);
            this.schema.raw(`ALTER TABLE "${table}" FORCE ROW LEVEL SECURITY`);
            this.schema.raw(`CREATE POLICY "tenant_isolation" ON "${table}" USING (${PREDICATE}) WITH CHECK (${PREDICATE})`);
        }
    }

    async down() {
        this.schema.dropTable("analytics_vitals_daily");
        this.schema.dropTable("analytics_vitals");
    }
}
