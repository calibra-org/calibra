import { z } from "zod";

import { ToolError } from "../api/errors";
import { capText } from "../conventions/budget";

import { readShopContext, type ShopContext } from "./shop_context";
import type { GrantInfo, ToolAnnotations, ToolContext, ToolResult } from "./types";

/**
 * Pieces every tool set shares (`docs/mcp.md` §5.1): annotation presets, the `shop` block, the
 * `request_id` input, and the reader for the API's `{ data, meta }` list envelope.
 */

/** R·-·I: reads only, no side effects, safe to repeat. */
export const READ_ANNOTATIONS: ToolAnnotations = {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
};

export const shopOutput = z.object({ slug: z.string(), name: z.string() });
export type ShopOut = z.infer<typeof shopOutput>;

/** The `shop` block every write result carries. */
export function shopOf(grant: GrantInfo): ShopOut {
    return { slug: grant.shop.slug, name: grant.shop.name };
}

/** The optional retry key of a create (§6.7). */
export const requestIdInput = z
    .string()
    .regex(/^[A-Za-z0-9_-]{8,64}$/)
    .optional()
    .describe("Optional retry key (8–64 chars A-Z a-z 0-9 _ -); pass the same value when retrying the same create.");

/** A successful result; the text block is cut to the 1,500-char cap. */
export function ok<O>(structuredContent: O, text: string): ToolResult<O> {
    return { ok: true, structuredContent, text: capText(text) };
}

/** The API's pagination meta. */
export interface PageMeta {
    page: number;
    limit: number;
    total: number;
    lastPage: number;
}

/** `{ data: T[], meta }` from a list endpoint; tolerant of a missing meta. */
export function readPage<T>(body: unknown): { rows: T[]; meta: PageMeta } {
    const envelope = (body ?? {}) as { data?: unknown; meta?: Partial<PageMeta> };
    const rows = Array.isArray(envelope.data) ? (envelope.data as T[]) : [];
    const meta = envelope.meta ?? {};
    const limit = typeof meta.limit === "number" ? meta.limit : rows.length;
    const total = typeof meta.total === "number" ? meta.total : rows.length;
    return {
        rows,
        meta: {
            page: typeof meta.page === "number" ? meta.page : 1,
            limit,
            total,
            lastPage: typeof meta.lastPage === "number" ? meta.lastPage : 1,
        },
    };
}

/** A string field of a loosely typed row, or `null`. */
export function text(value: unknown): string | null {
    return typeof value === "string" && value.length > 0 ? value : null;
}

/** A finite number field of a loosely typed row, or `null`. */
export function num(value: unknown): number | null {
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) return Number(value);
    return null;
}

/** Codes after which a tool still serves with the default conventions instead of failing. */
const CONTEXT_FALLBACK_CODES = new Set(["NOT_AVAILABLE_OVER_AI", "UPSTREAM_ERROR", "NOT_FOUND", "INVALID_INPUT", "RATE_LIMITED"]);

/**
 * The shop context for money and date conventions. When the context call fails for a reason that
 * does not concern the grant (a transient error, an API without the endpoint yet), the defaults
 * (Toman, Asia/Tehran, this process's clock) serve instead; grant refusals still propagate.
 */
export async function conventionsOf(ctx: ToolContext): Promise<ShopContext> {
    try {
        return await ctx.shopContext();
    } catch (error) {
        if (error instanceof ToolError && CONTEXT_FALLBACK_CODES.has(error.payload.code)) return readShopContext(null);
        throw error;
    }
}

/** Run `call`, answering `null` when it fails with a {@link ToolError} (optional parts of a result). */
export async function optional<T>(call: () => Promise<T>): Promise<T | null> {
    try {
        return await call();
    } catch (error) {
        if (error instanceof ToolError) return null;
        throw error;
    }
}
