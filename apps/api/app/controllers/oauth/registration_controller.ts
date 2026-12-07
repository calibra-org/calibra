import type { HttpContext } from "@adonisjs/core/http";

import { AiErrors } from "#exceptions/ai_error";

/**
 * Dynamic client registration, RFC 7591 (`docs/mcp.md` §4.1.4): public clients only, `mcl_` ids,
 * 404 when `OAUTH_DCR_ENABLED` is off.
 *
 * Stub (WP-1 contracts): every action answers 501 `E_NOT_IMPLEMENTED` until WP-2 fills it.
 */
export default class OAuthRegistrationController {
    /** `POST /api/v1/oauth/register`. */
    async store(_ctx: HttpContext) {
        throw AiErrors.notImplemented("oauth.register");
    }
}
