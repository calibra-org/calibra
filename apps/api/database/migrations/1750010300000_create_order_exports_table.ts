import { BaseSchema } from "@adonisjs/lucid/schema";

/**
 * `order_exports` — one row per queued (large) orders CSV export. Small exports stream straight
 * from `GET /admin/orders/export` and never touch this table; above the synchronous ceiling the
 * panel queues one of these instead, and the background job walks the same TableView query.
 *
 * `query` holds the validated TableView payload (filters, sort as an ordered array, the `q` /
 * `trashed` / `country` extras) so the worker replays exactly what the operator was looking at.
 * `fingerprint` is `sha256(query + locale)`: the partial unique index on `(user_id, fingerprint)`
 * while a row is in flight is what makes a double-clicked "Export" return the running job instead
 * of queuing a duplicate. Download bookkeeping mirrors `product_exports` (only the token hash is
 * stored). Tenant-scoped with FORCE RLS like every per-shop table.
 */
export default class extends BaseSchema {
    protected tableName = "order_exports";

    async up() {
        this.schema.createTable(this.tableName, (table) => {
            table.bigIncrements("id").notNullable();
            table.bigInteger("tenant_id").unsigned().notNullable().references("id").inTable("tenants").onDelete("CASCADE");
            table.bigInteger("user_id").unsigned().notNullable().references("id").inTable("users").onDelete("CASCADE");
            table.string("status", 16).notNullable().defaultTo("queued");
            table.jsonb("query").notNullable().defaultTo(this.raw("'{}'::jsonb"));
            table.string("locale", 8).notNullable().defaultTo("fa");
            table.string("fingerprint", 64).notNullable();

            table.string("original_filename", 255).notNullable().defaultTo("");
            table.string("file_path", 1024).nullable();
            table.bigInteger("file_size_bytes").notNullable().defaultTo(0);
            table.string("download_token_hash", 128).nullable();
            table.timestamp("download_expires_at", { useTz: true }).nullable();

            table.integer("total_rows").notNullable().defaultTo(0);
            table.integer("processed_rows").notNullable().defaultTo(0);
            table.timestamp("started_at", { useTz: true }).nullable();
            table.timestamp("finished_at", { useTz: true }).nullable();
            table.text("exception").nullable();

            table.timestamp("created_at", { useTz: true }).notNullable().defaultTo(this.now());
            table.timestamp("updated_at", { useTz: true }).notNullable().defaultTo(this.now());

            table.index(["tenant_id"], "order_exports_tenant_id_idx");
            table.index(["user_id", "created_at"], "order_exports_user_created_idx");
        });

        this.schema.raw(
            `ALTER TABLE "${this.tableName}" ADD CONSTRAINT "order_exports_status_check" CHECK (status IN ('queued', 'running', 'completed', 'failed'))`,
        );
        this.schema.raw(
            `CREATE UNIQUE INDEX "order_exports_user_fingerprint_inflight_unique" ON "${this.tableName}" (user_id, fingerprint) WHERE status IN ('queued', 'running')`,
        );
        this.schema.raw(
            `ALTER TABLE "${this.tableName}" ALTER COLUMN tenant_id SET DEFAULT nullif(current_setting('app.current_tenant', true), '')::bigint`,
        );
        this.schema.raw(`ALTER TABLE "${this.tableName}" ENABLE ROW LEVEL SECURITY`);
        this.schema.raw(`ALTER TABLE "${this.tableName}" FORCE ROW LEVEL SECURITY`);
        const predicate = "tenant_id = NULLIF(current_setting('app.current_tenant', true), '')::bigint";
        this.schema.raw(`CREATE POLICY "tenant_isolation" ON "${this.tableName}" USING (${predicate}) WITH CHECK (${predicate})`);
    }

    async down() {
        this.schema.dropTable(this.tableName);
    }
}
