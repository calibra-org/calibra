import type { HttpContext } from "@adonisjs/core/http";

import { AiErrors } from "#exceptions/ai_error";
import type { McpRequestContext } from "#services/ai/grant_types";

/**
 * Field-level refusals for grant requests (`docs/mcp.md` §4.9.5): fields and values an AI app may
 * never set, checked where the body decides, only when `ctx.mcp` is set. A dashboard request is
 * never affected. Every refusal is 422 `E_MCP_FIELD_FORBIDDEN { field, reason? }`.
 */

/** The grant request of `ctx`, or `undefined` on a dashboard request. */
export function grantOf(ctx: HttpContext): McpRequestContext | undefined {
    return ctx.mcp ?? undefined;
}

/** Refuses `field` for a grant request (422 `E_MCP_FIELD_FORBIDDEN`); a no-op on the dashboard. */
export function refuseForGrant(ctx: HttpContext, field: string, reason?: string): void {
    if (grantOf(ctx)) throw AiErrors.fieldForbidden(field, reason);
}

/** Whether `body` carries `key` with a value that sets something (not `undefined`). */
function sets(body: Record<string, unknown>, key: string): boolean {
    return Object.hasOwn(body, key) && body[key] !== undefined;
}

/**
 * Refuses, for a grant request, the first of `fields` the raw request body carries. Checked on the
 * raw body (before validation), so a refused field is refused even when it would not validate.
 */
export function refuseBodyFields(ctx: HttpContext, fields: readonly string[], reason?: string): void {
    if (!grantOf(ctx)) return;
    const body = ctx.request.body() as Record<string, unknown>;
    for (const field of fields) {
        if (sets(body, field)) throw AiErrors.fieldForbidden(field, reason);
    }
}

/**
 * Refuses, for a grant request, a change of a field: `next` differs from `current` (both compared as
 * trimmed strings, `null` and `""` alike). Unchanged echoes pass.
 */
export function refuseChangeForGrant(ctx: HttpContext, field: string, next: unknown, current: unknown, reason?: string): void {
    if (!grantOf(ctx) || next === undefined) return;
    const norm = (value: unknown) => (value === null || value === undefined ? "" : String(value).trim());
    if (norm(next) !== norm(current)) throw AiErrors.fieldForbidden(field, reason);
}

/** The shipped notification's tracking number a grant may set (§4.9.5, §7.7). */
export const GRANT_TRACKING_NUMBER_RE = /^[A-Za-z0-9-]{4,40}$/;

/** At most this many items in one `admin.products.batch` body from a grant (§4.9.5). */
export const GRANT_PRODUCT_BATCH_MAX = 100;
