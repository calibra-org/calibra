import { BaseSchema } from "@adonisjs/lucid/schema";

const PREDICATE = "tenant_id = NULLIF(current_setting('app.current_tenant', true), '')::bigint";

/**
 * Personal access tokens for MCP (`raayti_mpt_…`, `docs/mcp.md` §3.2, §4.3): one row per token, tied to
 * its own `personal` grant (name and access live on the grant). Only the sha256 hex and the last four
 * characters are stored. Tenant-scoped with FORCE RLS; introspection reads it on `postgres_admin` by
 * hash. At most 10 live per member per shop (enforced by the service).
 */
export default class extends BaseSchema {
    async up() {
        this.schema.raw(`
            CREATE TABLE mcp_personal_tokens (
                id bigserial PRIMARY KEY,
                tenant_id bigint NOT NULL DEFAULT NULLIF(current_setting('app.current_tenant', true), '')::bigint
                    REFERENCES tenants(id) ON DELETE CASCADE,
                grant_id bigint NOT NULL REFERENCES oauth_grants(id) ON DELETE CASCADE,
                token_hash char(64) NOT NULL,
                last_four char(4) NOT NULL,
                expires_at timestamptz NULL,
                created_at timestamptz NOT NULL DEFAULT now()
            )
        `);
        this.schema.raw(`CREATE UNIQUE INDEX mcp_personal_tokens_grant_unique ON mcp_personal_tokens (grant_id)`);
        this.schema.raw(`CREATE UNIQUE INDEX mcp_personal_tokens_hash_unique ON mcp_personal_tokens (token_hash)`);
        this.schema.raw(`CREATE INDEX mcp_personal_tokens_tenant_id_idx ON mcp_personal_tokens (tenant_id)`);
        this.schema.raw(`ALTER TABLE mcp_personal_tokens ENABLE ROW LEVEL SECURITY`);
        this.schema.raw(`ALTER TABLE mcp_personal_tokens FORCE ROW LEVEL SECURITY`);
        this.schema.raw(`CREATE POLICY "tenant_isolation" ON mcp_personal_tokens USING (${PREDICATE}) WITH CHECK (${PREDICATE})`);
    }

    async down() {
        this.schema.raw(`DROP TABLE IF EXISTS mcp_personal_tokens`);
    }
}
