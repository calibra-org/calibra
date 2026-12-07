import type { HttpContext } from "@adonisjs/core/http";

import { AiErrors } from "#exceptions/ai_error";

/**
 * Token revocation, RFC 7009 (`docs/mcp.md` §4.1.5): a `mat_` ends that token, a `mrt_` ends the
 * whole grant (`client_revoked`).
 *
 * Stub (WP-1 contracts): every action answers 501 `E_NOT_IMPLEMENTED` until WP-2 fills it.
 */
export default class OAuthRevocationController {
    /** `POST /api/v1/oauth/revoke`. */
    async store(_ctx: HttpContext) {
        throw AiErrors.notImplemented("oauth.revoke");
    }
}
