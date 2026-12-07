import { OauthGrantSchema } from "#database/schema";

/**
 * An MCP connection to one shop (`docs/mcp.md` §3.4): an OAuth consent or a personal access token.
 * Tenant-scoped with FORCE RLS; the tenant-less paths (token, introspection, sweep) pass
 * `postgres_admin` and filter by id or hash. Revoked only through `#services/ai/grant_revocation` or
 * with the same columns (`revoked_at`, `revoke_reason`, `revoked_by_user_id`).
 */
export default class OauthGrant extends OauthGrantSchema {
    static table = "oauth_grants";
}
