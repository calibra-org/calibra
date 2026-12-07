import { BaseSchema } from "@adonisjs/lucid/schema";

const PREDICATE = "tenant_id = NULLIF(current_setting('app.current_tenant', true), '')::bigint";

/**
 * Idempotency keys of admin writes made over MCP (`docs/mcp.md` §3.4, §4.9.4 step 7). Tenant-scoped
 * with FORCE RLS. The row is inserted on the request transaction before the handler runs and gets the
 * response (2xx only) before commit, so a rolled-back request leaves no row and a retry runs again; a
 * row without a response is an in-flight duplicate. Swept after 24 h.
 */
export default class extends BaseSchema {
    async up() {
        this.schema.raw(`
            CREATE TABLE admin_idempotency_keys (
                tenant_id bigint NOT NULL DEFAULT NULLIF(current_setting('app.current_tenant', true), '')::bigint
                    REFERENCES tenants(id) ON DELETE CASCADE,
                key varchar(160) NOT NULL,
                route_name varchar(96) NOT NULL,
                request_sha256 char(64) NOT NULL,
                response_status smallint NULL,
                response_body jsonb NULL,
                created_at timestamptz NOT NULL DEFAULT now(),
                PRIMARY KEY (tenant_id, key)
            )
        `);
        this.schema.raw(`CREATE INDEX admin_idempotency_keys_created_idx ON admin_idempotency_keys (created_at)`);
        this.schema.raw(`ALTER TABLE admin_idempotency_keys ENABLE ROW LEVEL SECURITY`);
        this.schema.raw(`ALTER TABLE admin_idempotency_keys FORCE ROW LEVEL SECURITY`);
        this.schema.raw(
            `CREATE POLICY "tenant_isolation" ON admin_idempotency_keys USING (${PREDICATE}) WITH CHECK (${PREDICATE})`,
        );
    }

    async down() {
        this.schema.raw(`DROP TABLE IF EXISTS admin_idempotency_keys`);
    }
}
