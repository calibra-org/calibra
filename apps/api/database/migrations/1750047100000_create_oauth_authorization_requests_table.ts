import { BaseSchema } from "@adonisjs/lucid/schema";

import { accountGrantsDoBlock } from "#database/sql/account_grants";

/**
 * Pending OAuth authorization requests (`docs/mcp.md` §3.4, §4.1.2): `GET /oauth/authorize` inserts
 * one and sends the browser to the dashboard consent page with its `mar_…` handle. Global, no RLS
 * (the shop is chosen on the consent page); written on `postgres_admin`. The approve endpoint is a
 * tenant request, so the runtime role may read the rows and set the decision columns only.
 *
 * - `public_id` is a handle, not a credential, and is stored plain.
 * - `requested_access` is the ceiling of the consent choice (`shop:write` in `scope` → `read_write`).
 * - `tenant_id` is set at approval and is not an RLS key.
 * - Swept 24 h after expiry or use; the partial index serves the per-IP open-request cap (§7.5).
 */
export default class extends BaseSchema {
    async up() {
        this.schema.raw(`
            CREATE TABLE oauth_authorization_requests (
                id bigserial PRIMARY KEY,
                public_id varchar(40) NOT NULL,
                client_id bigint NOT NULL REFERENCES oauth_clients(id) ON DELETE CASCADE,
                redirect_uri text NOT NULL,
                state varchar(1024) NULL,
                code_challenge varchar(128) NOT NULL,
                requested_access varchar(10) NOT NULL
                    CONSTRAINT oauth_authorization_requests_access_check CHECK (requested_access IN ('read', 'read_write')),
                resource text NOT NULL,
                ip inet NULL,
                created_at timestamptz NOT NULL DEFAULT now(),
                expires_at timestamptz NOT NULL,
                consumed_at timestamptz NULL,
                decision varchar(10) NULL
                    CONSTRAINT oauth_authorization_requests_decision_check CHECK (decision IN ('approved', 'denied')),
                account_id bigint NULL REFERENCES accounts(id) ON DELETE SET NULL,
                tenant_id bigint NULL REFERENCES tenants(id) ON DELETE CASCADE
            )
        `);
        this.schema.raw(
            `CREATE UNIQUE INDEX oauth_authorization_requests_public_id_unique ON oauth_authorization_requests (public_id)`,
        );
        this.schema.raw(
            `CREATE INDEX oauth_authorization_requests_open_ip_idx ON oauth_authorization_requests (ip, expires_at) WHERE consumed_at IS NULL`,
        );
        this.schema.raw(`CREATE INDEX oauth_authorization_requests_expires_idx ON oauth_authorization_requests (expires_at)`);
        this.schema.raw(accountGrantsDoBlock("oauth_authorization_requests"));
    }

    async down() {
        this.schema.raw(`DROP TABLE IF EXISTS oauth_authorization_requests`);
    }
}
