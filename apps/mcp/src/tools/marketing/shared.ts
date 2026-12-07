import { z } from "zod";

import { toolError } from "../../api/errors";
import { dateOutput, maybeDateOut, parseDateInput } from "../../conventions/dates";
import { nextCursor, readCursor } from "../../conventions/pagination";
import { text } from "../common";
import type { ShopContext } from "../shop_context";

/**
 * Pieces the `marketing` tools share (`docs/mcp.md` §5.6): local paging for the unpaginated
 * merchandising lists, the `{ from, to }` window in and out, and the `{ data }` reader.
 */

export type Row = Record<string, unknown>;

/** `{ data: [...] }` rows of a list endpoint that answers every row at once. */
export function rowsOf(body: unknown): Row[] {
    const data = (body as { data?: unknown } | null)?.data;
    return Array.isArray(data) ? (data as Row[]) : [];
}

/** One page of rows the API answered whole, with a filter-bound cursor (§6.4). */
export function localPage<T>(
    rows: readonly T[],
    request: { cursor?: string; limit?: number },
    filters: unknown,
): { items: T[]; total: number; nextCursor: string | null } {
    const page = readCursor(request.cursor, request.limit, filters);
    const start = (page.page - 1) * page.limit;
    const lastPage = Math.max(1, Math.ceil(rows.length / page.limit));
    return {
        items: rows.slice(start, start + page.limit),
        total: rows.length,
        nextCursor: nextCursor(page.page, page.limit, lastPage, filters),
    };
}

export const windowInput = z
    .object({
        from: z.string().min(8).max(40).optional().describe("Start: ISO or Jalali date / datetime (shop time)."),
        to: z
            .string()
            .min(8)
            .max(40)
            .optional()
            .describe("End: ISO or Jalali date / datetime (shop time); a bare date means its last minute."),
    })
    .strict();
export type WindowInput = z.infer<typeof windowInput>;

export const windowOutput = z.object({ from: dateOutput.nullable(), to: dateOutput.nullable() });

/** A `{ from, to }` window as UTC ISO strings (`undefined` where not given). */
export function windowIso(window: WindowInput | undefined, timeZone: string): { from?: string; to?: string } {
    if (window === undefined) return {};
    const from = window.from === undefined ? undefined : parseDateInput(window.from, "from", timeZone).toISOString();
    const to = window.to === undefined ? undefined : parseDateInput(window.to, "to", timeZone).toISOString();
    if (from !== undefined && to !== undefined && from >= to) {
        throw toolError("INVALID_INPUT", "The window ends before it starts.", { field: "window.to" });
    }
    return { from, to };
}

/** `{ from, to }` of two stored timestamps. */
export function windowOf(from: unknown, to: unknown, context: ShopContext): z.infer<typeof windowOutput> {
    return { from: maybeDateOut(text(from), context.timezone), to: maybeDateOut(text(to), context.timezone) };
}
