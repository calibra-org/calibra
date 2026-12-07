import { BaseSchema } from "@adonisjs/lucid/schema";

const PREDICATE = "tenant_id = NULLIF(current_setting('app.current_tenant', true), '')::bigint";
const TENANT_ID = `tenant_id bigint NOT NULL DEFAULT NULLIF(current_setting('app.current_tenant', true), '')::bigint
                    REFERENCES tenants(id) ON DELETE CASCADE`;

/**
 * The owner's AI policy and the AI budget ledgers (`docs/mcp.md` §3.4, §7.4). Tenant-scoped with FORCE
 * RLS.
 *
 * - `ai_policies`: one row per shop, created on the first PATCH. A missing row means every default,
 *   and the code defaults (`#services/ai/policy_defaults`) MUST equal these column defaults (staff
 *   default to `read`).
 * - `ai_budget_usage`: per member, per Asia/Tehran day, per metric counters (`entity_key` is empty for
 *   counters and `product:<id>` for the distinct-products metric). Incremented with an upsert on the
 *   request transaction, so a rolled-back write never counts. Purged after 35 days.
 * - `ai_price_baselines`: the first effective selling price an AI write saw for an entity that day,
 *   shared by every member and grant of the shop. Purged after 35 days.
 */
export default class extends BaseSchema {
    async up() {
        this.schema.raw(`
            CREATE TABLE ai_policies (
                tenant_id bigint PRIMARY KEY DEFAULT NULLIF(current_setting('app.current_tenant', true), '')::bigint
                    REFERENCES tenants(id) ON DELETE CASCADE,
                enabled boolean NOT NULL DEFAULT true,
                staff_mode varchar(10) NOT NULL DEFAULT 'read'
                    CONSTRAINT ai_policies_staff_mode_check CHECK (staff_mode IN ('off', 'read', 'read_write')),
                self_approve boolean NOT NULL DEFAULT false,
                unverified_clients varchar(16) NOT NULL DEFAULT 'owners_admins'
                    CONSTRAINT ai_policies_unverified_clients_check CHECK (unverified_clients IN ('off', 'owners_admins', 'all')),
                media_import_hosts jsonb NOT NULL DEFAULT '[]'::jsonb,
                budgets jsonb NULL,
                updated_by_user_id bigint NULL,
                updated_at timestamptz NOT NULL DEFAULT now()
            )
        `);

        this.schema.raw(`
            CREATE TABLE ai_budget_usage (
                ${TENANT_ID},
                user_id bigint NOT NULL,
                day date NOT NULL,
                metric varchar(32) NOT NULL,
                entity_key varchar(64) NOT NULL DEFAULT '',
                amount bigint NOT NULL DEFAULT 0,
                PRIMARY KEY (tenant_id, user_id, day, metric, entity_key)
            )
        `);
        this.schema.raw(`CREATE INDEX ai_budget_usage_day_idx ON ai_budget_usage (day)`);

        this.schema.raw(`
            CREATE TABLE ai_price_baselines (
                ${TENANT_ID},
                day date NOT NULL,
                entity_kind varchar(12) NOT NULL
                    CONSTRAINT ai_price_baselines_entity_kind_check CHECK (entity_kind IN ('product', 'variation')),
                entity_id bigint NOT NULL,
                baseline_rial bigint NOT NULL,
                created_at timestamptz NOT NULL DEFAULT now(),
                PRIMARY KEY (tenant_id, day, entity_kind, entity_id)
            )
        `);
        this.schema.raw(`CREATE INDEX ai_price_baselines_day_idx ON ai_price_baselines (day)`);

        for (const table of ["ai_policies", "ai_budget_usage", "ai_price_baselines"]) {
            this.schema.raw(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`);
            this.schema.raw(`ALTER TABLE ${table} FORCE ROW LEVEL SECURITY`);
            this.schema.raw(`CREATE POLICY "tenant_isolation" ON ${table} USING (${PREDICATE}) WITH CHECK (${PREDICATE})`);
        }
    }

    async down() {
        this.schema.raw(`DROP TABLE IF EXISTS ai_price_baselines`);
        this.schema.raw(`DROP TABLE IF EXISTS ai_budget_usage`);
        this.schema.raw(`DROP TABLE IF EXISTS ai_policies`);
    }
}
