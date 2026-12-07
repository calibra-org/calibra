import type { HttpContext } from "@adonisjs/core/http";

import { AiErrors } from "#exceptions/ai_error";

/**
 * RFC 8414 authorization server metadata (`docs/mcp.md` §4.1.1), served to clients as
 * `https://mcp.<domain>/.well-known/oauth-authorization-server` through the edge rewrite.
 *
 * Stub (WP-1 contracts): every action answers 501 `E_NOT_IMPLEMENTED` until WP-2 fills it.
 */
export default class OAuthMetadataController {
    /** `GET /api/v1/oauth/metadata`. */
    async show(_ctx: HttpContext) {
        throw AiErrors.notImplemented("oauth.metadata");
    }
}
