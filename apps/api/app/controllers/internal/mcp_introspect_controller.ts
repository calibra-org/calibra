import type { HttpContext } from "@adonisjs/core/http";
import vine from "@vinejs/vine";

import { introspect } from "#services/ai/introspection";

/** `{ token, request_id }`: the bearer `apps/mcp` received and the UUID of its MCP request. */
const introspectionValidator = vine.compile(
    vine.object({
        token: vine.string().maxLength(512),
        request_id: vine.string().uuid(),
    }),
);

/**
 * Token introspection for `apps/mcp` (`docs/mcp.md` §4.8): `{ token, request_id }` → the grant, the shop's
 * AI policy and a 60-second `mga_` assertion bound to `request_id`, or `{ active: false }`. Tenant-less,
 * on `postgres_admin`, behind `internalNetwork` + `mcpService`, never cached. Contract:
 * `#services/ai/introspection_types`.
 */
export default class McpIntrospectController {
    /** `POST /internal/mcp/introspect`. */
    async store(ctx: HttpContext) {
        const input = await ctx.request.validateUsing(introspectionValidator);
        ctx.response.header("Cache-Control", "no-store");
        return introspect(input.token, input.request_id, ctx.request.request.socket?.remoteAddress ?? null);
    }
}
