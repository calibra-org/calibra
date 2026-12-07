import type { HttpContext } from "@adonisjs/core/http";

import { AiErrors } from "#exceptions/ai_error";

/**
 * The consent page's account-level reads (`docs/mcp.md` §4.2): the pending `mar_` request with the
 * client presentation and the caller's shops (each with its `max_access`), and deny.
 *
 * Stub (WP-1 contracts): every action answers 501 `E_NOT_IMPLEMENTED` until WP-2 fills it.
 */
export default class StaffOAuthRequestsController {
    /** `GET /api/v1/staff/oauth/requests/:public_id`. */
    async show(_ctx: HttpContext) {
        throw AiErrors.notImplemented("oauth.requests.show");
    }

    /** `POST /api/v1/staff/oauth/requests/:public_id/deny`. */
    async deny(_ctx: HttpContext) {
        throw AiErrors.notImplemented("oauth.requests.deny");
    }
}
