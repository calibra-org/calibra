import { BaseSchema } from "@adonisjs/lucid/schema";

const PREDICATE = "tenant_id = NULLIF(current_setting('app.current_tenant', true), '')::bigint";

/**
 * MCP connections (`docs/mcp.md` §3.4, §3.5): one row per OAuth consent or personal access token, for
 * exactly one shop. Tenant-scoped with FORCE RLS; the tenant-less paths (`/oauth/token`, introspection,
 * the sweep, account-wide revocation) read and write it on `postgres_admin` with explicit filters.
 *
 * - `user_id` is the membership at grant time (actor column, no foreign key); the guard re-reads the
 *   live membership on every call and requires it to equal this id.
 * - A grant has no absolute expiry: it lapses when `last_used_at` is 90 days old (`idle_expired`).
 * - One live OAuth connection per client per member per shop (`oauth_grants_one_live`); a new consent
 *   supersedes the old one.
 */
export default class extends BaseSchema {
    async up() {
        this.schema.raw(`
            CREATE TABLE oauth_grants (
                id bigserial PRIMARY KEY,
                tenant_id bigint NOT NULL DEFAULT NULLIF(current_setting('app.current_tenant', true), '')::bigint
                    REFERENCES tenants(id) ON DELETE CASCADE,
                account_id bigint NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
                user_id bigint NOT NULL,
                kind varchar(10) NOT NULL CONSTRAINT oauth_grants_kind_check CHECK (kind IN ('oauth', 'personal')),
                client_id bigint NULL REFERENCES oauth_clients(id) ON DELETE SET NULL,
                access varchar(10) NOT NULL CONSTRAINT oauth_grants_access_check CHECK (access IN ('read', 'read_write')),
                name varchar(120) NOT NULL,
                created_at timestamptz NOT NULL DEFAULT now(),
                updated_at timestamptz NOT NULL DEFAULT now(),
                last_used_at timestamptz NOT NULL DEFAULT now(),
                revoked_at timestamptz NULL,
                revoke_reason varchar(24) NULL CONSTRAINT oauth_grants_revoke_reason_check CHECK (
                    revoke_reason IN (
                        'user_revoked', 'admin_revoked', 'owner_revoked_all', 'member_removed', 'member_left',
                        'role_changed', 'account_deactivated', 'password_changed', 'idle_expired', 'token_expired',
                        'refresh_reuse', 'code_reuse', 'superseded', 'client_revoked', 'client_blocked', 'shop_closed'
                    )
                ),
                revoked_by_user_id bigint NULL
            )
        `);
        this.schema.raw(
            `CREATE UNIQUE INDEX oauth_grants_one_live ON oauth_grants (tenant_id, account_id, client_id) WHERE kind = 'oauth' AND revoked_at IS NULL`,
        );
        this.schema.raw(`CREATE INDEX oauth_grants_tenant_revoked_idx ON oauth_grants (tenant_id, revoked_at)`);
        this.schema.raw(`CREATE INDEX oauth_grants_account_live_idx ON oauth_grants (account_id) WHERE revoked_at IS NULL`);
        this.schema.raw(
            `CREATE INDEX oauth_grants_tenant_user_live_idx ON oauth_grants (tenant_id, user_id) WHERE revoked_at IS NULL`,
        );
        this.schema.raw(`ALTER TABLE oauth_grants ENABLE ROW LEVEL SECURITY`);
        this.schema.raw(`ALTER TABLE oauth_grants FORCE ROW LEVEL SECURITY`);
        this.schema.raw(`CREATE POLICY "tenant_isolation" ON oauth_grants USING (${PREDICATE}) WITH CHECK (${PREDICATE})`);
    }

    async down() {
        this.schema.raw(`DROP TABLE IF EXISTS oauth_grants`);
    }
}
