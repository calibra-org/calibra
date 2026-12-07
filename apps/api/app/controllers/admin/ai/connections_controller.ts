import type { HttpContext } from "@adonisjs/core/http";

import { AiErrors } from "#exceptions/ai_error";

/**
 * Connected AI apps (`docs/mcp.md` §4.3): the member's own connections (all with `ai.manage`),
 * revoke one, and the owner's "disconnect all" with a purpose-bound re-auth.
 *
 * Stub (WP-1 contracts): every action answers 501 `E_NOT_IMPLEMENTED` until WP-2 fills it.
 */
export default class AdminAiConnectionsController {
    /** `GET /api/v1/admin/ai/connections`. */
    async index(_ctx: HttpContext) {
        throw AiErrors.notImplemented("ai.connections.index");
    }

    /** `DELETE /api/v1/admin/ai/connections/:id`. */
    async destroy(_ctx: HttpContext) {
        throw AiErrors.notImplemented("ai.connections.destroy");
    }

    /** `DELETE /api/v1/admin/ai/connections`. */
    async destroyAll(_ctx: HttpContext) {
        throw AiErrors.notImplemented("ai.connections.destroy_all");
    }
}
