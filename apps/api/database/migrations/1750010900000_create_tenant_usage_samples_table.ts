import { BaseSchema } from "@adonisjs/lucid/schema";

/**
 * Per-shop resource attribution behind the console's "Shops by resource usage" table and the shop
 * detail Usage tab (global control-plane table like `infra_samples`: no RLS, no surrogate key, no
 * FK so the retention purge and a deleted tenant never fight). One WIDE row per (ts, tenant) keeps
 * it compact — a narrow key/value row per metric would be ~12× the rows. Two kinds of row share it:
 *
 *  - **traffic** (`requests` … `slow`): written by every api replica every 5 minutes from its own
 *    in-process counters, ts = the 5-minute window start. Additive, so readers `sum()` replicas.
 *    `tenant_id = 0` is the overflow bucket once a window has more than the per-flush cap.
 *  - **usage** (`db_bytes` … `payment_amount`): written by the single sampler once an hour (the
 *    expensive grouped counts), the other columns NULL.
 *
 * Reads are `tenant_id = ? AND ts >= ?` (→ the `(tenant_id, ts)` b-tree) or a fleet-wide `ts >= ?`
 * (→ BRIN). `InfraSamplesPurgeJob` keeps 7 days, the same retention as `infra_samples`.
 */
export default class extends BaseSchema {
    protected tableName = "tenant_usage_samples";

    async up() {
        this.schema.createTable(this.tableName, (table) => {
            table.timestamp("ts", { useTz: true }).notNullable();
            table.bigInteger("tenant_id").notNullable();
            table.integer("requests").nullable();
            table.integer("errors").nullable();
            table.double("latency_ms_sum").nullable();
            table.integer("slow").nullable();
            table.bigInteger("db_bytes").nullable();
            table.bigInteger("media_bytes").nullable();
            table.integer("media_objects").nullable();
            table.integer("orders").nullable();
            table.integer("products").nullable();
            table.integer("customers").nullable();
            table.integer("jobs").nullable();
            table.integer("sms").nullable();
            table.integer("emails").nullable();
            table.integer("payments").nullable();
            table.bigInteger("payment_amount").nullable();
        });
        this.schema.raw(`CREATE INDEX tenant_usage_samples_tenant_ts_idx ON tenant_usage_samples (tenant_id, ts)`);
        this.schema.raw(`CREATE INDEX tenant_usage_samples_ts_brin ON tenant_usage_samples USING brin (ts)`);
    }

    async down() {
        this.schema.dropTable(this.tableName);
    }
}
