import { isLinkKind, kindDefinition } from "@raayti/links";

import { AiErrors } from "#exceptions/ai_error";
import { assertShopperTextsSafe, type ShopperText } from "#services/ai/dlp";
import type { McpRequestContext } from "#services/ai/grant_types";

/**
 * The grant checks on a Composer draft an AI app writes (`PUT /mcp/drafts/*`, `docs/mcp.md` §4.7,
 * §4.9.5): no new link of a kind the link registry files under `external` (only internal targets),
 * and DLP on every string the write adds. Both compare against the stored draft by value, not by
 * position, so inserting or moving a section never turns the owner's own text (a trust seal, an
 * external footer link they made) into a "change" the AI app is blamed for.
 */

function isRecord(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Every string leaf of `value` with its dotted path below `prefix`. */
function leaves(prefix: string, value: unknown, out: Array<[string, string]>): void {
    if (typeof value === "string") {
        out.push([prefix, value]);
        return;
    }
    if (Array.isArray(value)) {
        value.forEach((item, index) => leaves(`${prefix}.${index}`, item, out));
        return;
    }
    if (isRecord(value)) {
        for (const [key, item] of Object.entries(value)) leaves(`${prefix}.${key}`, item, out);
    }
}

/** Every object in a JSON value, with its dotted path. */
function objects(prefix: string, value: unknown, visit: (path: string, object: Record<string, unknown>) => void): void {
    if (Array.isArray(value)) {
        value.forEach((item, index) => objects(`${prefix}.${index}`, item, visit));
        return;
    }
    if (!isRecord(value)) return;
    visit(prefix, value);
    for (const [key, item] of Object.entries(value)) objects(`${prefix}.${key}`, item, visit);
}

/** The `href` of an external link object (a link of a kind in the registry's `external` group). */
function externalHref(object: Record<string, unknown>): string | null {
    if (!isLinkKind(object.kind) || kindDefinition(object.kind).group !== "external") return null;
    return typeof object.href === "string" ? object.href : "";
}

/**
 * Refuses (422 `E_MCP_FIELD_FORBIDDEN`, reason `external_link`) the first external link in `next`
 * whose address the stored draft does not already carry. A no-op without a grant.
 */
export function assertNoNewExternalLinks(
    field: string,
    next: unknown,
    stored: unknown,
    mcp: McpRequestContext | undefined,
): void {
    if (!mcp) return;
    const known = new Set<string>();
    objects(field, stored, (_path, object) => {
        const href = externalHref(object);
        if (href !== null) known.add(href);
    });
    objects(field, next, (path, object) => {
        const href = externalHref(object);
        if (href !== null && !known.has(href)) throw AiErrors.fieldForbidden(path, "external_link");
    });
}

/**
 * DLP (§4.9.5) on the strings `next` adds: every string leaf whose value is nowhere in `stored`. A
 * no-op without a grant.
 */
export async function assertDraftTextsSafe(
    field: string,
    next: unknown,
    stored: unknown,
    mcp: McpRequestContext | undefined,
): Promise<void> {
    if (!mcp) return;
    const before: Array<[string, string]> = [];
    leaves(field, stored, before);
    const known = new Set(before.map(([, value]) => value));
    const after: Array<[string, string]> = [];
    leaves(field, next, after);
    const added: ShopperText[] = after.filter(([, value]) => !known.has(value)).map(([path, value]) => ({ field: path, value }));
    await assertShopperTextsSafe(added, mcp);
}
