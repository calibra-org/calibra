import { BaseSchema } from "@adonisjs/lucid/schema";

const PREDICATE = "tenant_id = NULLIF(current_setting('app.current_tenant', true), '')::bigint";
const TENANT_ID = `tenant_id bigint NOT NULL DEFAULT NULLIF(current_setting('app.current_tenant', true), '')::bigint
                    REFERENCES tenants(id) ON DELETE CASCADE`;

/**
 * MCP plans (`docs/mcp.md` §3.4, §4.6): one table for tier-2 previews and tier-3 approvals, and one
 * row per operation. Tenant-scoped with FORCE RLS. The binding contract (statuses, kinds, deadlines,
 * hashing) is `#services/ai/plan_types`; the CHECKs below mirror it.
 *
 * - `tier` and `rendered` are computed by the API, never taken from `apps/mcp`.
 * - `export_*` columns serve `customer_export`: the canonical filter, the approved fields, the count,
 *   and the server-side keyset cursor (`export_cursor`, the last customer id served).
 * - Each operation is consumed once by index (`consumed_at`) inside the request transaction that
 *   applies it; `req_sha256` binds it to the exact request.
 */
export default class extends BaseSchema {
    async up() {
        this.schema.raw(`
            CREATE TABLE mcp_plans (
                id bigserial PRIMARY KEY,
                public_id varchar(40) NOT NULL,
                ${TENANT_ID},
                grant_id bigint NOT NULL REFERENCES oauth_grants(id) ON DELETE CASCADE,
                account_id bigint NOT NULL,
                user_id bigint NOT NULL,
                tool varchar(64) NOT NULL,
                kind varchar(20) NOT NULL CONSTRAINT mcp_plans_kind_check CHECK (
                    kind IN ('products_bulk', 'variations_bulk', 'destructive', 'over_budget', 'customer_export')
                ),
                tier smallint NOT NULL CONSTRAINT mcp_plans_tier_check CHECK (tier IN (2, 3)),
                approval_reason varchar(24) NULL
                    CONSTRAINT mcp_plans_approval_reason_check CHECK (approval_reason IN ('customer_export', 'over_budget')),
                status varchar(18) NOT NULL CONSTRAINT mcp_plans_status_check CHECK (
                    status IN (
                        'previewed', 'awaiting_approval', 'approved', 'denied', 'applying', 'applied',
                        'partially_applied', 'failed', 'expired', 'cancelled'
                    )
                ),
                rendered jsonb NOT NULL,
                ai_note varchar(500) NULL,
                export_query jsonb NULL,
                export_query_sha256 char(64) NULL,
                export_fields jsonb NULL,
                export_count integer NULL,
                export_cursor bigint NULL,
                rows_served integer NOT NULL DEFAULT 0,
                expires_at timestamptz NOT NULL,
                applying_expires_at timestamptz NULL,
                decided_at timestamptz NULL,
                decided_by_user_id bigint NULL,
                applied_at timestamptz NULL,
                result jsonb NULL,
                created_at timestamptz NOT NULL DEFAULT now(),
                updated_at timestamptz NOT NULL DEFAULT now()
            )
        `);
        this.schema.raw(`CREATE UNIQUE INDEX mcp_plans_public_id_unique ON mcp_plans (public_id)`);
        this.schema.raw(`CREATE INDEX mcp_plans_tenant_status_idx ON mcp_plans (tenant_id, status, created_at)`);
        this.schema.raw(`CREATE INDEX mcp_plans_tenant_user_status_idx ON mcp_plans (tenant_id, user_id, status)`);
        this.schema.raw(
            `CREATE INDEX mcp_plans_open_idx ON mcp_plans (tenant_id, grant_id) WHERE status IN ('previewed', 'awaiting_approval', 'approved', 'applying')`,
        );

        this.schema.raw(`
            CREATE TABLE mcp_plan_operations (
                id bigserial PRIMARY KEY,
                ${TENANT_ID},
                plan_id bigint NOT NULL REFERENCES mcp_plans(id) ON DELETE CASCADE,
                idx smallint NOT NULL,
                route varchar(96) NOT NULL,
                method varchar(8) NOT NULL,
                path text NOT NULL,
                body jsonb NULL,
                req_sha256 char(64) NOT NULL,
                item_count integer NOT NULL,
                consumed_at timestamptz NULL,
                response_status smallint NULL,
                error_code varchar(48) NULL,
                outcome jsonb NULL
            )
        `);
        this.schema.raw(`CREATE UNIQUE INDEX mcp_plan_operations_plan_idx_unique ON mcp_plan_operations (plan_id, idx)`);
        this.schema.raw(`CREATE INDEX mcp_plan_operations_tenant_id_idx ON mcp_plan_operations (tenant_id)`);

        for (const table of ["mcp_plans", "mcp_plan_operations"]) {
            this.schema.raw(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`);
            this.schema.raw(`ALTER TABLE ${table} FORCE ROW LEVEL SECURITY`);
            this.schema.raw(`CREATE POLICY "tenant_isolation" ON ${table} USING (${PREDICATE}) WITH CHECK (${PREDICATE})`);
        }
    }

    async down() {
        this.schema.raw(`DROP TABLE IF EXISTS mcp_plan_operations`);
        this.schema.raw(`DROP TABLE IF EXISTS mcp_plans`);
    }
}
