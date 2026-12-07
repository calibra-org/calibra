import { BaseSchema } from "@adonisjs/lucid/schema";

/**
 * Attribution of admin audit rows written over MCP (`docs/mcp.md` §3.4, §4.9.6): `recordAudit` stamps
 * `via = 'mcp'`, the grant, the OAuth client and the tool whenever the request is a grant request, and
 * `payload.mcp` carries `{ request_id, plan_id, plan_op, client_name, args_sha256 }`. No backfill;
 * dashboard rows keep `via` NULL.
 */
export default class extends BaseSchema {
    async up() {
        this.schema.raw(`
            ALTER TABLE admin_audit_log
                ADD COLUMN via varchar(8) NULL CONSTRAINT admin_audit_log_via_check CHECK (via IN ('mcp')),
                ADD COLUMN oauth_grant_id bigint NULL,
                ADD COLUMN oauth_client_id bigint NULL,
                ADD COLUMN mcp_tool varchar(64) NULL
        `);
        this.schema.raw(
            `CREATE INDEX admin_audit_log_mcp_idx ON admin_audit_log (tenant_id, occurred_at DESC) WHERE via IS NOT NULL`,
        );
    }

    async down() {
        this.schema.raw(`DROP INDEX IF EXISTS admin_audit_log_mcp_idx`);
        this.schema.raw(`
            ALTER TABLE admin_audit_log
                DROP COLUMN IF EXISTS mcp_tool,
                DROP COLUMN IF EXISTS oauth_client_id,
                DROP COLUMN IF EXISTS oauth_grant_id,
                DROP COLUMN IF EXISTS via
        `);
    }
}
