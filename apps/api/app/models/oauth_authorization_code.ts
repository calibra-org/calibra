import { OauthAuthorizationCodeSchema } from "#database/schema";

/**
 * A single-use authorization code (`mac_…`, 60 s, `docs/mcp.md` §3.4, §4.1.3). Only the sha256 is
 * stored. Tenant-scoped with FORCE RLS; `/oauth/token` consumes it on `postgres_admin` by hash.
 */
export default class OauthAuthorizationCode extends OauthAuthorizationCodeSchema {
    static table = "oauth_authorization_codes";
}
