import { createHash } from "node:crypto";
import { z } from "zod";

import { toolError } from "../api/errors";

/**
 * Pagination (`docs/mcp.md` §6.4). `limit` defaults to 20, at most 100 (customers 50). The cursor
 * is opaque to the model: `base64url(JSON { p: page, l: limit, h: sha256(filters)[:16] })`, so a
 * cursor replayed with different filters is refused (`CURSOR_MISMATCH`).
 */

export const DEFAULT_LIMIT = 20;
export const MAX_LIMIT = 100;
export const MAX_CUSTOMER_LIMIT = 50;

export const limitInput = (max = MAX_LIMIT) =>
    z.number().int().min(1).max(max).optional().describe(`Items per page (default ${DEFAULT_LIMIT}, max ${max}).`);

export const cursorInput = z
    .string()
    .min(1)
    .max(200)
    .optional()
    .describe("Opaque next_cursor from the previous call with the same filters.");

interface CursorBody {
    p: number;
    l: number;
    h: string;
}

/** Canonical JSON: sorted keys, `undefined` dropped. */
export function canonicalJson(value: unknown): string {
    if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
    if (Array.isArray(value)) return `[${value.map((entry) => canonicalJson(entry)).join(",")}]`;
    const entries = Object.entries(value as Record<string, unknown>)
        .filter(([, entry]) => entry !== undefined)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${canonicalJson(entry)}`).join(",")}}`;
}

/** The 16-hex fingerprint of a filter set. */
export function filterHash(filters: unknown): string {
    return createHash("sha256").update(canonicalJson(filters)).digest("hex").slice(0, 16);
}

/** Encode the cursor for `page` of a list with `filters`. */
export function encodeCursor(page: number, limit: number, filters: unknown): string {
    const body: CursorBody = { p: page, l: limit, h: filterHash(filters) };
    return Buffer.from(JSON.stringify(body)).toString("base64url");
}

/** Where a list call starts: page and limit, from the cursor when one is given. */
export interface PageRequest {
    page: number;
    limit: number;
}

/**
 * Resolve `cursor` + `limit` for a list with `filters`. A cursor fixes its own page size; a cursor
 * that does not decode, or was made for other filters, is `CURSOR_MISMATCH`.
 */
export function readCursor(
    cursor: string | undefined,
    limit: number | undefined,
    filters: unknown,
    max = MAX_LIMIT,
): PageRequest {
    const size = Math.min(Math.max(limit ?? DEFAULT_LIMIT, 1), max);
    if (cursor === undefined) return { page: 1, limit: size };
    let body: CursorBody;
    try {
        body = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as CursorBody;
    } catch {
        throw toolError("CURSOR_MISMATCH", "The cursor is not valid.");
    }
    if (
        typeof body !== "object" ||
        body === null ||
        !Number.isInteger(body.p) ||
        body.p < 1 ||
        !Number.isInteger(body.l) ||
        body.l < 1 ||
        body.l > max ||
        body.h !== filterHash(filters)
    ) {
        throw toolError("CURSOR_MISMATCH", "The cursor was made for a different search.");
    }
    return { page: body.p, limit: body.l };
}

/** `next_cursor` after `page`, or `null` on the last page. */
export function nextCursor(page: number, limit: number, lastPage: number, filters: unknown): string | null {
    return page < lastPage ? encodeCursor(page + 1, limit, filters) : null;
}
