import { BaseSchema } from "@adonisjs/lucid/schema";

import { accountGrantsDoBlock } from "#database/sql/account_grants";

/**
 * Security events of the MCP authorization server and the grant guard (`docs/mcp.md` §3.4, §4.9.6):
 * rejected assertions, token reuse, consent denials, client fetch failures, new DCR clients and
 * personal tokens, revocations. Global and written on `postgres_admin` only: the runtime role has no
 * access at all. Grant lifecycle events with a known shop also write an `ai_grant` audit row so they
 * show on the shop's activity page. Retention 180 days.
 */
export default class extends BaseSchema {
    async up() {
        this.schema.raw(`
            CREATE TABLE oauth_security_events (
                id bigserial PRIMARY KEY,
                occurred_at timestamptz NOT NULL DEFAULT now(),
                event varchar(40) NOT NULL CONSTRAINT oauth_security_events_event_check CHECK (
                    event IN (
                        'assertion_rejected', 'introspection_rejected', 'code_reuse', 'refresh_reuse',
                        'refresh_grace_reuse', 'consent_denied', 'client_fetch_failed', 'client_blocked',
                        'dcr_registered', 'personal_token_created', 'grant_revoked'
                    )
                ),
                reason varchar(48) NULL,
                tenant_id bigint NULL,
                grant_id bigint NULL,
                client_id bigint NULL,
                account_id bigint NULL,
                ip inet NULL,
                detail jsonb NOT NULL DEFAULT '{}'::jsonb
            )
        `);
        this.schema.raw(`CREATE INDEX oauth_security_events_time_idx ON oauth_security_events (occurred_at DESC)`);
        this.schema.raw(
            `CREATE INDEX oauth_security_events_tenant_time_idx ON oauth_security_events (tenant_id, occurred_at DESC)`,
        );
        this.schema.raw(accountGrantsDoBlock("oauth_security_events"));
    }

    async down() {
        this.schema.raw(`DROP TABLE IF EXISTS oauth_security_events`);
    }
}
