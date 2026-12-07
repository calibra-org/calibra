import { BaseSchema } from "@adonisjs/lucid/schema";

const PREDICATE = "tenant_id = NULLIF(current_setting('app.current_tenant', true), '')::bigint";
const TENANT_ID = `tenant_id bigint NOT NULL DEFAULT NULLIF(current_setting('app.current_tenant', true), '')::bigint
                    REFERENCES tenants(id) ON DELETE CASCADE`;

/**
 * The short-lived OAuth secrets of a grant (`docs/mcp.md` §3.2, §3.4, §4.1.3), each stored only as the
 * sha256 hex of the raw token. Tenant-scoped with FORCE RLS; `/oauth/token`, `/oauth/revoke` and
 * introspection run tenant-less and use `postgres_admin` with a hash or `tenant_id` filter.
 *
 * - `oauth_authorization_codes` (`mac_…`, 60 s, single use): consumed atomically by
 *   `UPDATE … WHERE consumed_at IS NULL AND expires_at > now()`; a second use revokes the grant.
 * - `oauth_access_tokens` (`mat_…`, 1 h): no `last_used_at`, the grant carries the idle clock. Purged
 *   7 days after expiry.
 * - `oauth_refresh_tokens` (`mrt_…`): rotated on every refresh (`parent_id` chains them); a rotated row
 *   stays 30 days for reuse detection, with the rotating request's IP and user-agent hash for the
 *   grace-window alert.
 */
export default class extends BaseSchema {
    async up() {
        this.schema.raw(`
            CREATE TABLE oauth_authorization_codes (
                id bigserial PRIMARY KEY,
                ${TENANT_ID},
                grant_id bigint NOT NULL REFERENCES oauth_grants(id) ON DELETE CASCADE,
                request_id bigint NULL REFERENCES oauth_authorization_requests(id) ON DELETE SET NULL,
                code_hash char(64) NOT NULL,
                redirect_uri text NOT NULL,
                code_challenge varchar(128) NOT NULL,
                client_id bigint NOT NULL,
                resource text NOT NULL,
                created_at timestamptz NOT NULL DEFAULT now(),
                expires_at timestamptz NOT NULL,
                consumed_at timestamptz NULL
            )
        `);
        this.schema.raw(`CREATE UNIQUE INDEX oauth_authorization_codes_hash_unique ON oauth_authorization_codes (code_hash)`);
        this.schema.raw(`CREATE INDEX oauth_authorization_codes_grant_idx ON oauth_authorization_codes (grant_id)`);
        this.schema.raw(`CREATE INDEX oauth_authorization_codes_expires_idx ON oauth_authorization_codes (expires_at)`);

        this.schema.raw(`
            CREATE TABLE oauth_refresh_tokens (
                id bigserial PRIMARY KEY,
                ${TENANT_ID},
                grant_id bigint NOT NULL REFERENCES oauth_grants(id) ON DELETE CASCADE,
                token_hash char(64) NOT NULL,
                parent_id bigint NULL REFERENCES oauth_refresh_tokens(id) ON DELETE SET NULL,
                created_at timestamptz NOT NULL DEFAULT now(),
                rotated_at timestamptz NULL,
                revoked_at timestamptz NULL,
                rotated_ip inet NULL,
                rotated_user_agent_sha256 char(64) NULL
            )
        `);
        this.schema.raw(`CREATE UNIQUE INDEX oauth_refresh_tokens_hash_unique ON oauth_refresh_tokens (token_hash)`);
        this.schema.raw(`CREATE INDEX oauth_refresh_tokens_grant_idx ON oauth_refresh_tokens (grant_id)`);
        this.schema.raw(
            `CREATE INDEX oauth_refresh_tokens_rotated_idx ON oauth_refresh_tokens (rotated_at) WHERE rotated_at IS NOT NULL`,
        );

        this.schema.raw(`
            CREATE TABLE oauth_access_tokens (
                id bigserial PRIMARY KEY,
                ${TENANT_ID},
                grant_id bigint NOT NULL REFERENCES oauth_grants(id) ON DELETE CASCADE,
                refresh_token_id bigint NULL REFERENCES oauth_refresh_tokens(id) ON DELETE SET NULL,
                token_hash char(64) NOT NULL,
                created_at timestamptz NOT NULL DEFAULT now(),
                expires_at timestamptz NOT NULL,
                revoked_at timestamptz NULL
            )
        `);
        this.schema.raw(`CREATE UNIQUE INDEX oauth_access_tokens_hash_unique ON oauth_access_tokens (token_hash)`);
        this.schema.raw(`CREATE INDEX oauth_access_tokens_grant_idx ON oauth_access_tokens (grant_id)`);
        this.schema.raw(`CREATE INDEX oauth_access_tokens_refresh_idx ON oauth_access_tokens (refresh_token_id)`);
        this.schema.raw(`CREATE INDEX oauth_access_tokens_expires_idx ON oauth_access_tokens (expires_at)`);

        for (const table of ["oauth_authorization_codes", "oauth_refresh_tokens", "oauth_access_tokens"]) {
            this.schema.raw(`CREATE INDEX ${table}_tenant_id_idx ON ${table} (tenant_id)`);
            this.schema.raw(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`);
            this.schema.raw(`ALTER TABLE ${table} FORCE ROW LEVEL SECURITY`);
            this.schema.raw(`CREATE POLICY "tenant_isolation" ON ${table} USING (${PREDICATE}) WITH CHECK (${PREDICATE})`);
        }
    }

    async down() {
        this.schema.raw(`DROP TABLE IF EXISTS oauth_access_tokens`);
        this.schema.raw(`DROP TABLE IF EXISTS oauth_refresh_tokens`);
        this.schema.raw(`DROP TABLE IF EXISTS oauth_authorization_codes`);
    }
}
