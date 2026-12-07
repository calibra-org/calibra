import type { HttpContext } from "@adonisjs/core/http";
import type { NextFn } from "@adonisjs/core/types/http";
import { createHash, timingSafeEqual } from "node:crypto";

import { MCP_HEADERS } from "#services/ai/assertion";
import { mcpServiceSecret } from "#services/ai/mcp_config";

/** Constant-time equality of two strings (hashed first, so lengths never leak). */
export function sameSecret(given: string | undefined, expected: string): boolean {
    if (typeof given !== "string" || given === "") return false;
    const a = createHash("sha256").update(given, "utf8").digest();
    const b = createHash("sha256").update(expected, "utf8").digest();
    return timingSafeEqual(a, b);
}

/**
 * `middleware.mcpService()` (`docs/mcp.md` §4.8): the caller must present `MCP_SERVICE_SECRET` in
 * `X-Raayti-Mcp-Service`. Mounted with `internalNetwork` on `/internal/mcp/*`. A missing or wrong
 * secret, or an API without one configured, answers the same 404 as an unknown route so the surface
 * is not advertised.
 */
export default class McpServiceMiddleware {
    async handle(ctx: HttpContext, next: NextFn) {
        const expected = mcpServiceSecret();
        if (expected === null || !sameSecret(ctx.request.header(MCP_HEADERS.service), expected)) {
            return ctx.response.status(404).send({ errors: [{ message: "Not found", code: "E_ROUTE_NOT_FOUND" }] });
        }
        return next();
    }
}
