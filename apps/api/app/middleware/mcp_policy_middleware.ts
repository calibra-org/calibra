import type { HttpContext } from "@adonisjs/core/http";
import type { NextFn } from "@adonisjs/core/types/http";

import { AiErrors } from "#exceptions/ai_error";

/**
 * `enforceMcpPolicy` (`docs/mcp.md` §4.9.4): run once per grant request by the member gate, around
 * the rest of the chain. In order: the route allowlist (`MCP_ROUTE_POLICY`), the param allowlists,
 * the access check (`E_MCP_READ_ONLY`), plan-operation consumption (`X-Raayti-Mcp-Plan` / `-Op`,
 * `tier` / `planAbove`), the per-grant limiters (`mcpGrantBuckets`), the PII clamp / count / mask,
 * idempotency (`admin_idempotency_keys`) for writes, and stripping `fresh` from the query.
 *
 * Stub (WP-1 contracts): `ctx.mcp` is only ever set by the staff guard's `mga_` branch, which is not
 * built yet, so no request reaches this today. WP-1 replaces the body.
 */
export async function enforceMcpPolicy(_ctx: HttpContext, _next: NextFn): Promise<unknown> {
    throw AiErrors.notImplemented("mcp.policy");
}
