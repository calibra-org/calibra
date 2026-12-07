import { OauthAuthorizationRequestSchema } from "#database/schema";

/**
 * A pending authorization request (`mar_…`, `docs/mcp.md` §3.4, §4.1.2). Global, no RLS: pass
 * `{ client: db.connection("postgres_admin") }` on the tenant-less paths. `tenantId` is the shop chosen
 * at approval, not an RLS key.
 */
export default class OauthAuthorizationRequest extends OauthAuthorizationRequestSchema {
    static table = "oauth_authorization_requests";
}
