import { OauthAccessTokenSchema } from "#database/schema";

/**
 * An access token (`mat_…`, 1 h, `docs/mcp.md` §3.4). Only the sha256 is stored; the grant carries
 * the idle clock. Tenant-scoped with FORCE RLS; introspection reads it on `postgres_admin` by hash.
 */
export default class OauthAccessToken extends OauthAccessTokenSchema {
    static table = "oauth_access_tokens";
}
