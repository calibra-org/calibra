import type { HttpContext } from "@adonisjs/core/http";

import { AiErrors } from "#exceptions/ai_error";

/**
 * `send_feedback` (`docs/mcp.md` §4.7): stores `{ tool?, sentiment, text }` in `mcp_feedback`. Grant
 * requests only; policy access `read` (it changes no shop data).
 *
 * Stub (WP-1 contracts): every action answers 501 `E_NOT_IMPLEMENTED` until WP-1 fills it.
 */
export default class AdminMcpFeedbackController {
    /** `POST /api/v1/admin/mcp/feedback`. */
    async store(_ctx: HttpContext) {
        throw AiErrors.notImplemented("mcp.feedback.store");
    }
}
