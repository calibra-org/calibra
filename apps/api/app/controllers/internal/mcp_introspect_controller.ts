import type { HttpContext } from "@adonisjs/core/http";

import { AiErrors } from "#exceptions/ai_error";

/**
 * Token introspection for `apps/mcp` (`docs/mcp.md` §4.8): `{ token, request_id }` → the grant, the shop's
 * AI policy and a 60-second `mga_` assertion bound to `request_id`, or `{ active: false }`. Tenant-less,
 * on `postgres_admin`, behind `internalNetwork` + `mcpService`. Contract: `#services/ai/introspection_types`.
 *
 * Stub (WP-1 contracts): every action answers 501 `E_NOT_IMPLEMENTED` until WP-1 fills it.
 */
export default class McpIntrospectController {
    /** `POST /internal/mcp/introspect`. */
    async store(_ctx: HttpContext) {
        throw AiErrors.notImplemented("mcp.introspect");
    }
}
