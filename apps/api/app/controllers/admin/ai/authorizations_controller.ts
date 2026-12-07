import type { HttpContext } from "@adonisjs/core/http";

import { AiErrors } from "#exceptions/ai_error";

/**
 * Consent approval in the chosen shop (`docs/mcp.md` §4.2): re-checks the policy, the role and the
 * requested access, supersedes the live grant, creates the grant and the `mac_` code, answers
 * `{ redirect_to }`.
 *
 * Stub (WP-1 contracts): every action answers 501 `E_NOT_IMPLEMENTED` until WP-2 fills it.
 */
export default class AdminAiAuthorizationsController {
    /** `POST /api/v1/admin/ai/authorizations`. */
    async store(_ctx: HttpContext) {
        throw AiErrors.notImplemented("ai.authorizations.store");
    }
}
