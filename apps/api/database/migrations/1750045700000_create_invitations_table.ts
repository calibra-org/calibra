import { BaseSchema } from "@adonisjs/lucid/schema";

const PREDICATE = "tenant_id = NULLIF(current_setting('app.current_tenant', true), '')::bigint";

/**
 * Team invitations (`docs/multi-workspace.md` §3.7). Tenant-scoped with FORCE RLS, so a shop's team
 * endpoints are isolated by construction; the two cross-tenant reads (lookup by token, "my pending
 * invitations") go through `InvitationService` on `postgres_admin` with explicit filters.
 *
 * - Only the sha256 hex of the 32-byte base64url token is stored (`token_hash`).
 * - One live invitation per email per shop (`invitations_one_live`). Expiry cannot sit in a partial
 *   index (`now()` is not immutable), so a lapsed row keeps its slot until `invite()`, accept or the
 *   hourly sweep revokes it with `revoke_reason = 'expired'`.
 * - `expires_at` = created + `INVITATION_TTL_HOURS` (168, seven days).
 * - `invited_by_user_id` is the inviting membership (FK-less actor column); an operator invite sets
 *   `invited_by_platform_user_id` instead.
 */
export default class extends BaseSchema {
    async up() {
        this.schema.raw(`
            CREATE TABLE invitations (
                id bigserial PRIMARY KEY,
                tenant_id bigint NOT NULL DEFAULT NULLIF(current_setting('app.current_tenant', true), '')::bigint
                    REFERENCES tenants(id) ON DELETE CASCADE,
                email citext NOT NULL,
                role varchar(16) NOT NULL CONSTRAINT invitations_role_check CHECK (role IN ('owner', 'admin', 'staff')),
                token_hash char(64) NOT NULL,
                invited_by_user_id bigint NULL,
                invited_by_platform_user_id bigint NULL REFERENCES platform_users(id) ON DELETE SET NULL,
                accepted_by_account_id bigint NULL REFERENCES accounts(id) ON DELETE SET NULL,
                expires_at timestamptz NOT NULL,
                accepted_at timestamptz NULL,
                revoked_at timestamptz NULL,
                revoke_reason varchar(24) NULL CONSTRAINT invitations_revoke_reason_check CHECK (
                    revoke_reason IN ('revoked', 'expired', 'declined', 'superseded', 'inviter_removed', 'inviter_demoted', 'member_exists')
                ),
                last_sent_at timestamptz NOT NULL DEFAULT now(),
                send_count smallint NOT NULL DEFAULT 1,
                created_at timestamptz NOT NULL DEFAULT now(),
                updated_at timestamptz NOT NULL DEFAULT now()
            )
        `);
        this.schema.raw(`CREATE UNIQUE INDEX invitations_token_hash_unique ON invitations (token_hash)`);
        this.schema.raw(
            `CREATE UNIQUE INDEX invitations_one_live ON invitations (tenant_id, email) WHERE accepted_at IS NULL AND revoked_at IS NULL`,
        );
        this.schema.raw(
            `CREATE INDEX invitations_pending_email ON invitations (email) WHERE accepted_at IS NULL AND revoked_at IS NULL`,
        );
        this.schema.raw(`CREATE INDEX invitations_tenant_id_idx ON invitations (tenant_id)`);
        this.schema.raw(`ALTER TABLE invitations ENABLE ROW LEVEL SECURITY`);
        this.schema.raw(`ALTER TABLE invitations FORCE ROW LEVEL SECURITY`);
        this.schema.raw(`CREATE POLICY "tenant_isolation" ON invitations USING (${PREDICATE}) WITH CHECK (${PREDICATE})`);
    }

    async down() {
        this.schema.raw(`DROP TABLE IF EXISTS invitations`);
    }
}
