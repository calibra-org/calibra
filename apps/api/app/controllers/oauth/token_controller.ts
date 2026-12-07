import type { HttpContext } from "@adonisjs/core/http";

import { AiErrors } from "#exceptions/ai_error";

/**
 * The token endpoint (`docs/mcp.md` §4.1.3): `authorization_code` (atomic code consume, PKCE) and
 * `refresh_token` (rotation, 30-second grace, reuse detection). Always `Cache-Control: no-store`.
 *
 * Stub (WP-1 contracts): every action answers 501 `E_NOT_IMPLEMENTED` until WP-2 fills it.
 */
export default class OAuthTokenController {
    /** `POST /api/v1/oauth/token`. */
    async store(_ctx: HttpContext) {
        throw AiErrors.notImplemented("oauth.token");
    }
}
