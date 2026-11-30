import { BaseSchema } from "@adonisjs/lucid/schema";

const PREDICATE = "tenant_id = NULLIF(current_setting('app.current_tenant', true), '')::bigint";

/**
 * First-party audience analytics (Analytics → Audience). Three tenant-scoped tables, FORCE RLS like
 * every per-shop table; the privacy model is documented in `apps/api/AGENTS.md` ("Audience
 * analytics"):
 *
 * - `analytics_sessions` — one row per visit (30 minutes of inactivity closes it). Carries only
 *   classified dimensions (device / OS / browser / screen bucket / language / traffic source), a
 *   keyed hash of the shop-domain visitor cookie (never the cookie itself, never an IP or a raw
 *   user agent), the shopper's customer id when signed in, and the order the visit placed.
 *   Sessionized at ingest, so the rollup reads whole visits.
 * - `analytics_events` — one row per pageview (path only, query string dropped). Raw, pruned after
 *   90 days by the `audience-prune` schedule; BRIN on `occurred_at` keeps that delete cheap.
 * - `analytics_daily` — the rollup reports read: per (shop, Tehran day, dimension, key) counts.
 *   Rebuilt idempotently for recent days by the `audience-rollup` schedule; kept indefinitely
 *   (aggregates only).
 */
export default class extends BaseSchema {
    async up() {
        this.schema.createTable("analytics_sessions", (table) => {
            table.bigIncrements("id").notNullable();
            table.bigInteger("tenant_id").unsigned().notNullable().references("id").inTable("tenants").onDelete("CASCADE");
            table.uuid("visitor_hash").notNullable();
            table.bigInteger("customer_id").unsigned().nullable().references("id").inTable("customers").onDelete("SET NULL");
            table.timestamp("started_at", { useTz: true }).notNullable();
            table.timestamp("last_seen_at", { useTz: true }).notNullable();
            table.integer("pageviews").notNullable().defaultTo(1);
            table.string("landing_path", 255).notNullable();
            table.string("device", 8).notNullable();
            table.string("os", 12).notNullable();
            table.string("browser", 12).notNullable();
            table.string("screen", 4).nullable();
            table.string("language", 8).nullable();
            table.string("source", 12).notNullable();
            table.string("source_name", 64).nullable();
            table.string("utm_campaign", 100).nullable();
            table.boolean("is_new_visitor").notNullable();
            table.boolean("reached_checkout").notNullable().defaultTo(false);
            table.bigInteger("order_id").unsigned().nullable().references("id").inTable("orders").onDelete("SET NULL");
            table.bigInteger("order_total").nullable();
            table.boolean("synthetic").notNullable().defaultTo(false);
            table.index(["tenant_id", "visitor_hash", "last_seen_at"], "analytics_sessions_visitor_idx");
            table.index(["tenant_id", "started_at"], "analytics_sessions_tenant_started_idx");
        });
        this.schema.raw(`CREATE INDEX "analytics_sessions_started_brin" ON "analytics_sessions" USING brin (started_at)`);
        this.schema.raw(
            `CREATE UNIQUE INDEX "analytics_sessions_order_unique" ON "analytics_sessions" (order_id) WHERE order_id IS NOT NULL`,
        );
        this.schema.raw(
            `ALTER TABLE "analytics_sessions" ADD CONSTRAINT "analytics_sessions_device_check" CHECK (device IN ('mobile', 'tablet', 'desktop'))`,
        );
        this.schema.raw(
            `ALTER TABLE "analytics_sessions" ADD CONSTRAINT "analytics_sessions_source_check" CHECK (source IN ('direct', 'search', 'social', 'marketplace', 'campaign', 'referral'))`,
        );

        this.schema.createTable("analytics_events", (table) => {
            table.bigIncrements("id").notNullable();
            table.bigInteger("tenant_id").unsigned().notNullable().references("id").inTable("tenants").onDelete("CASCADE");
            table
                .bigInteger("session_id")
                .unsigned()
                .notNullable()
                .references("id")
                .inTable("analytics_sessions")
                .onDelete("CASCADE");
            table.timestamp("occurred_at", { useTz: true }).notNullable();
            table.string("path", 255).notNullable();
            table.index(["session_id"], "analytics_events_session_idx");
            table.index(["tenant_id", "occurred_at"], "analytics_events_tenant_occurred_idx");
        });
        this.schema.raw(`CREATE INDEX "analytics_events_occurred_brin" ON "analytics_events" USING brin (occurred_at)`);

        this.schema.createTable("analytics_daily", (table) => {
            table.bigInteger("tenant_id").unsigned().notNullable().references("id").inTable("tenants").onDelete("CASCADE");
            table.date("day").notNullable();
            table.string("dimension", 24).notNullable();
            table.string("key", 255).notNullable();
            table.integer("sessions").notNullable().defaultTo(0);
            table.integer("visitors").notNullable().defaultTo(0);
            table.integer("pageviews").notNullable().defaultTo(0);
            table.integer("bounces").notNullable().defaultTo(0);
            table.integer("checkout_sessions").notNullable().defaultTo(0);
            table.integer("orders").notNullable().defaultTo(0);
            table.bigInteger("revenue").notNullable().defaultTo(0);
            table.timestamp("computed_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.primary(["tenant_id", "day", "dimension", "key"], { constraintName: "analytics_daily_pk" });
        });

        for (const table of ["analytics_sessions", "analytics_events", "analytics_daily"]) {
            this.schema.raw(
                `ALTER TABLE "${table}" ALTER COLUMN tenant_id SET DEFAULT nullif(current_setting('app.current_tenant', true), '')::bigint`,
            );
            this.schema.raw(`ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY`);
            this.schema.raw(`ALTER TABLE "${table}" FORCE ROW LEVEL SECURITY`);
            this.schema.raw(`CREATE POLICY "tenant_isolation" ON "${table}" USING (${PREDICATE}) WITH CHECK (${PREDICATE})`);
        }
    }

    async down() {
        this.schema.dropTable("analytics_daily");
        this.schema.dropTable("analytics_events");
        this.schema.dropTable("analytics_sessions");
    }
}
