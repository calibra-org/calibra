import type { HttpContext } from "@adonisjs/core/http";

import { AiErrors } from "#exceptions/ai_error";

/**
 * The authorization endpoint (`docs/mcp.md` §4.1.2): resolves the client (CIMD or DCR), checks the
 * redirect URI, PKCE and the resource, stores a `mar_` request and sends the browser to the dashboard
 * consent page.
 *
 * Stub (WP-1 contracts): every action answers 501 `E_NOT_IMPLEMENTED` until WP-2 fills it.
 */
export default class OAuthAuthorizeController {
    /** `GET /api/v1/oauth/authorize`. */
    async show(_ctx: HttpContext) {
        throw AiErrors.notImplemented("oauth.authorize");
    }
}
