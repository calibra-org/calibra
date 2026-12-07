import type { HttpContext } from "@adonisjs/core/http";

import { AiErrors } from "#exceptions/ai_error";

/**
 * One call for `shop_overview` (`docs/mcp.md` §4.7): the shop, the member and its capabilities, the
 * connection, the policy, today's budgets, the currency config and the shop clock. Grant requests only.
 *
 * Stub (WP-1 contracts): every action answers 501 `E_NOT_IMPLEMENTED` until WP-1 fills it.
 */
export default class AdminMcpContextController {
    /** `GET /api/v1/admin/mcp/context`. */
    async show(_ctx: HttpContext) {
        throw AiErrors.notImplemented("mcp.context");
    }
}
