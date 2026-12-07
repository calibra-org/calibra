import type { HttpContext } from "@adonisjs/core/http";

import { AiErrors } from "#exceptions/ai_error";

/**
 * Personal access tokens (`docs/mcp.md` §4.3): `raayti_mpt_…`, shown once, purpose-bound re-auth
 * (`ai.token`), at most 10 live per member per shop.
 *
 * Stub (WP-1 contracts): every action answers 501 `E_NOT_IMPLEMENTED` until WP-2 fills it.
 */
export default class AdminAiPersonalTokensController {
    /** `POST /api/v1/admin/ai/personal-tokens`. */
    async store(_ctx: HttpContext) {
        throw AiErrors.notImplemented("ai.personal_tokens.store");
    }
}
