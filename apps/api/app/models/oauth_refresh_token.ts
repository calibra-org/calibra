import { OauthRefreshTokenSchema } from "#database/schema";

/**
 * A refresh token (`mrt_…`, `docs/mcp.md` §3.4, §4.1.3), rotated on every use (`parentId` chains
 * them; a rotated row stays 30 days for reuse detection). Only the sha256 is stored.
 */
export default class OauthRefreshToken extends OauthRefreshTokenSchema {
    static table = "oauth_refresh_tokens";
}
