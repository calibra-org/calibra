import { BaseSchema } from "@adonisjs/lucid/schema";

import { accountGrantsDoBlock } from "#database/sql/account_grants";

/**
 * OAuth clients of the MCP authorization server (`docs/mcp.md` §3.4, §4.1.6). Global, no RLS: a
 * client (Claude, Cursor, a DCR registration) is shared by every shop. Written on `postgres_admin`
 * only; the runtime role reads the display columns (`OAUTH_CLIENT_APP_COLUMNS`) because the consent
 * approve endpoint is a tenant request.
 *
 * - `client_id` is the CIMD document URL, or `mcl_…` for a DCR registration.
 * - `client_name` is display only, never trusted for identity; `verified` is true only for an exact
 *   `KNOWN_CLIENTS` match.
 * - `metadata` holds the raw document (≤ 16 KB); `metadata_expires_at` and `fetch_failed_until` are
 *   the positive and negative CIMD caches.
 * - `blocked_at` is the platform operator's block: no authorize, no refresh, introspection inactive.
 */
export default class extends BaseSchema {
    async up() {
        this.schema.raw(`
            CREATE TABLE oauth_clients (
                id bigserial PRIMARY KEY,
                client_id text NOT NULL,
                kind varchar(8) NOT NULL CONSTRAINT oauth_clients_kind_check CHECK (kind IN ('cimd', 'dcr')),
                client_name varchar(200) NOT NULL,
                client_uri text NULL,
                logo_uri text NULL,
                redirect_uris jsonb NOT NULL,
                application_type varchar(8) NOT NULL DEFAULT 'native'
                    CONSTRAINT oauth_clients_application_type_check CHECK (application_type IN ('native', 'web')),
                verified boolean NOT NULL DEFAULT false,
                metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
                metadata_expires_at timestamptz NULL,
                fetch_failed_until timestamptz NULL,
                registered_ip inet NULL,
                blocked_at timestamptz NULL,
                created_at timestamptz NOT NULL DEFAULT now(),
                updated_at timestamptz NOT NULL DEFAULT now(),
                last_used_at timestamptz NULL
            )
        `);
        this.schema.raw(`CREATE UNIQUE INDEX oauth_clients_client_id_unique ON oauth_clients (client_id)`);
        this.schema.raw(`CREATE INDEX oauth_clients_kind_last_used_idx ON oauth_clients (kind, last_used_at)`);
        this.schema.raw(accountGrantsDoBlock("oauth_clients"));
    }

    async down() {
        this.schema.raw(`DROP TABLE IF EXISTS oauth_clients`);
    }
}
