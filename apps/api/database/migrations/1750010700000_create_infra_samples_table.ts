import { BaseSchema } from "@adonisjs/lucid/schema";

/**
 * Compact time series behind the console's Infrastructure section (global control-plane table, no
 * RLS, no surrogate key). One narrow row per metric per sampler tick: `key` names the metric
 * (`host.cpu_pct`, `queue.depth`, …), `labels` disambiguates multi-series metrics
 * (`{"queue":"imports"}`, `{"container":"calibra-api-1"}`) and stays NULL for single-series ones.
 *
 * Reads are always `key = ? AND ts >= ?` → the `(key, ts)` b-tree. The retention purge deletes by
 * `ts` alone, which the BRIN index serves for a few kilobytes because rows arrive in time order.
 * The sampler writes one batched INSERT per tick; `InfraSamplesPurgeJob` keeps 7 days.
 */
export default class extends BaseSchema {
    protected tableName = "infra_samples";

    async up() {
        this.schema.createTable(this.tableName, (table) => {
            table.timestamp("ts", { useTz: true }).notNullable();
            table.string("key", 48).notNullable();
            table.double("value").notNullable();
            table.jsonb("labels").nullable();
        });
        this.schema.raw(`CREATE INDEX infra_samples_key_ts_idx ON infra_samples (key, ts)`);
        this.schema.raw(`CREATE INDEX infra_samples_ts_brin ON infra_samples USING brin (ts)`);
    }

    async down() {
        this.schema.dropTable(this.tableName);
    }
}
