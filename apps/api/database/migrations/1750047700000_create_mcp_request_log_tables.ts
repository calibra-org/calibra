import { BaseSchema } from "@adonisjs/lucid/schema";

const PREDICATE = "tenant_id = NULLIF(current_setting('app.current_tenant', true), '')::bigint";
const TENANT_ID = `tenant_id bigint NOT NULL DEFAULT NULLIF(current_setting('app.current_tenant', true), '')::bigint
                    REFERENCES tenants(id) ON DELETE CASCADE`;

/**
 * The MCP request log and the feedback inbox (`docs/mcp.md` §3.4, §4.5, §4.9.6). Tenant-scoped with
 * FORCE RLS. `grant_id`, `user_id` and `client_id` are plain columns (no foreign key): the log outlives
 * a revoked or deleted grant for its 90-day retention.
 *
 * - A request on a route whose policy declares `pii` writes its row synchronously on the request
 *   transaction; every other row is written after the response on `postgres_admin` with an explicit
 *   `tenant_id`.
 * - `pii_entity_ids` holds up to 200 customer ids; above that only `pii_entity_ids_sha256`.
 */
export default class extends BaseSchema {
    async up() {
        this.schema.raw(`
            CREATE TABLE mcp_request_log (
                id bigserial PRIMARY KEY,
                ${TENANT_ID},
                grant_id bigint NOT NULL,
                user_id bigint NOT NULL,
                client_id bigint NULL,
                tool varchar(64) NULL,
                request_id varchar(64) NULL,
                route_name varchar(96) NULL,
                method varchar(8) NOT NULL,
                status smallint NOT NULL,
                error_code varchar(48) NULL,
                duration_ms integer NOT NULL,
                plan_id bigint NULL,
                plan_op smallint NULL,
                pii_rows integer NOT NULL DEFAULT 0,
                pii_entity_ids bigint[] NULL,
                pii_entity_ids_sha256 char(64) NULL,
                ip inet NULL,
                occurred_at timestamptz NOT NULL DEFAULT now()
            )
        `);
        this.schema.raw(`CREATE INDEX mcp_request_log_tenant_time_idx ON mcp_request_log (tenant_id, occurred_at DESC)`);
        this.schema.raw(
            `CREATE INDEX mcp_request_log_tenant_grant_time_idx ON mcp_request_log (tenant_id, grant_id, occurred_at DESC)`,
        );
        this.schema.raw(
            `CREATE INDEX mcp_request_log_pii_idx ON mcp_request_log (tenant_id, occurred_at DESC) WHERE pii_rows > 0`,
        );

        this.schema.raw(`
            CREATE TABLE mcp_feedback (
                id bigserial PRIMARY KEY,
                ${TENANT_ID},
                grant_id bigint NOT NULL,
                user_id bigint NOT NULL,
                tool varchar(64) NULL,
                sentiment varchar(8) NOT NULL
                    CONSTRAINT mcp_feedback_sentiment_check CHECK (sentiment IN ('positive', 'negative', 'neutral')),
                text varchar(2000) NOT NULL,
                created_at timestamptz NOT NULL DEFAULT now()
            )
        `);
        this.schema.raw(`CREATE INDEX mcp_feedback_tenant_time_idx ON mcp_feedback (tenant_id, created_at DESC)`);

        for (const table of ["mcp_request_log", "mcp_feedback"]) {
            this.schema.raw(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`);
            this.schema.raw(`ALTER TABLE ${table} FORCE ROW LEVEL SECURITY`);
            this.schema.raw(`CREATE POLICY "tenant_isolation" ON ${table} USING (${PREDICATE}) WITH CHECK (${PREDICATE})`);
        }
    }

    async down() {
        this.schema.raw(`DROP TABLE IF EXISTS mcp_feedback`);
        this.schema.raw(`DROP TABLE IF EXISTS mcp_request_log`);
    }
}
