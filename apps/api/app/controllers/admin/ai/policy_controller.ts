import type { HttpContext } from "@adonisjs/core/http";

import { AiErrors } from "#exceptions/ai_error";

/**
 * The shop's AI policy (`docs/mcp.md` §4.4): read for every member, owner-only PATCH with a
 * same-value no-op (settle-then-persist).
 *
 * Stub (WP-1 contracts): every action answers 501 `E_NOT_IMPLEMENTED` until WP-2 fills it.
 */
export default class AdminAiPolicyController {
    /** `GET /api/v1/admin/ai/policy`. */
    async show(_ctx: HttpContext) {
        throw AiErrors.notImplemented("ai.policy.show");
    }

    /** `PATCH /api/v1/admin/ai/policy`. */
    async update(_ctx: HttpContext) {
        throw AiErrors.notImplemented("ai.policy.update");
    }
}
