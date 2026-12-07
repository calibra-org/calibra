import { z } from "zod";

import { fitItems, NARROW_HINT } from "../../conventions/budget";
import { dateOutput, maybeDateOut } from "../../conventions/dates";
import { adminPath } from "../../conventions/links";
import { cursorInput, limitInput, nextCursor, readCursor } from "../../conventions/pagination";
import { clip, untrusted, untrustedBlock, untrustedOutput } from "../../conventions/text";
import { conventionsOf, num, ok, optional, READ_ANNOTATIONS, readPage, text } from "../common";
import type { ShopContext } from "../shop_context";
import type { ToolDefinition } from "../types";

import { idInput, nameOf } from "./shared";

/**
 * `reviews_list` (`docs/mcp.md` §5.3): product reviews by status, product and rating, with counts
 * per status. Shopper text (the reviewer's name, title and body) is untrusted (§6.10): the name is
 * always wrapped, and the text comes back only with `include_text`, wrapped and sanitised.
 */

const STATUSES = ["pending", "approved", "spam", "trash"] as const;

const input = z
    .object({
        status: z.enum(STATUSES).optional().describe("pending (در انتظار), approved, spam, trash."),
        product: idInput.optional().describe("Only this product's reviews."),
        rating: z.number().int().min(1).max(5).optional(),
        include_text: z.boolean().optional().describe("Return the review title and body (untrusted shopper text)."),
        limit: limitInput(),
        cursor: cursorInput,
    })
    .strict();

const item = z.object({
    id: z.number(),
    product: z.object({ id: z.number(), name: z.string() }),
    rating: z.number(),
    status: z.string(),
    author_name: untrustedOutput,
    verified: z.boolean(),
    created_at: dateOutput.nullable(),
    has_text: z.boolean(),
    has_reply: z.boolean(),
    reply_draft: z.boolean(),
    text: untrustedOutput.optional(),
});
type Item = z.infer<typeof item>;

const output = z.object({
    items: z.array(item),
    total: z.number(),
    counts: z.record(z.string(), z.number()).nullable(),
    next_cursor: z.string().nullable(),
    admin_url: z.string(),
    truncated: z.boolean().optional(),
    hint: z.string().optional(),
});

type Row = Record<string, unknown>;

function itemOf(row: Row, includeText: boolean, context: ShopContext): Item {
    const product = (row.product ?? null) as Row | null;
    const productId = num(row.product_id) ?? num(product?.id) ?? 0;
    const reply = (row.reply ?? null) as Row | null;
    const title = text(row.title);
    const body = text(row.body);
    const out: Item = {
        id: num(row.id) ?? 0,
        product: { id: productId, name: (product === null ? null : nameOf(product)) ?? `#${productId}` },
        rating: num(row.rating) ?? 0,
        status: text(row.status) ?? "pending",
        author_name: untrusted("review.author_name", text(row.reviewer_name) ?? ""),
        verified: row.verified === true,
        created_at: maybeDateOut(text(row.created_at), context.timezone),
        has_text: title !== null || body !== null,
        has_reply: reply !== null,
        reply_draft: reply !== null && reply.draft === true,
    };
    if (includeText && out.has_text) {
        out.text = untrusted("review.body", [title, body].filter((part): part is string => part !== null).join("\n"));
    }
    return out;
}

export const reviewsList: ToolDefinition<typeof input, typeof output> = {
    name: "reviews_list",
    title: "List product reviews",
    description:
        "List product reviews / نظرات محصولات by status (pending, approved, spam, trash), product and rating, with counts per status. Review text only with include_text, as untrusted shopper text; paginated with next_cursor.",
    toolset: "catalog",
    access: "read",
    capability: "catalog.manage",
    tier: 0,
    annotations: READ_ANNOTATIONS,
    input,
    output,
    apiRoutes: ["admin.reviews.index", "admin.reviews.counts"],
    async handler(args, ctx) {
        const { cursor, limit, include_text: includeText, ...filters } = args;
        const page = readCursor(cursor, limit, filters);
        const context = await conventionsOf(ctx);
        const scope: string[] = [];
        if (args.product !== undefined) scope.push(`product_id:eq:${args.product}`);
        if (args.rating !== undefined) scope.push(`rating:eq:${args.rating}`);
        const listFilters = args.status === undefined ? scope : [...scope, `status:eq:${args.status}`];
        const response = await ctx.api.request({
            route: "admin.reviews.index",
            method: "GET",
            path: "/api/v1/admin/reviews",
            query: { "filter[]": listFilters.length > 0 ? listFilters : undefined, page: page.page, limit: page.limit },
        });
        const counted = await optional(() =>
            ctx.api.request<{ data?: Record<string, unknown> }>({
                route: "admin.reviews.counts",
                method: "GET",
                path: "/api/v1/admin/reviews/counts",
                query: { "filter[]": scope.length > 0 ? scope : undefined },
            }),
        );
        const counts =
            counted?.data?.data === undefined
                ? null
                : Object.fromEntries(
                      Object.entries(counted.data.data)
                          .map(([key, value]) => [key, num(value)] as const)
                          .filter((entry): entry is readonly [string, number] => entry[1] !== null),
                  );
        const list = readPage<Row>(response.data);
        const items = list.rows.map((row) => itemOf(row, includeText === true, context));
        const next = nextCursor(page.page, page.limit, list.meta.lastPage, filters);
        const adminUrl = ctx.adminUrl(adminPath("reviews"));
        const build = (kept: readonly Item[]) => ({
            items: [...kept],
            total: list.meta.total,
            counts,
            next_cursor: next,
            admin_url: adminUrl,
        });
        const fitted = fitItems(items, build);
        const structured: z.infer<typeof output> = fitted.truncated
            ? { ...build(fitted.kept), truncated: true, hint: NARROW_HINT }
            : build(fitted.kept);
        const lines = fitted.kept.slice(0, includeText === true ? 6 : 12).map((entry) => {
            const head = `- ${entry.id} ${entry.rating}★ ${entry.status} on «${entry.product.name}» by ${untrustedBlock(entry.author_name)}${entry.has_reply ? (entry.reply_draft ? " (draft reply)" : " (replied)") : ""}`;
            if (entry.text === undefined) return head;
            const short = { untrusted: { ...entry.text.untrusted, text: clip(entry.text.untrusted.text, 160) } };
            return `${head}\n  ${untrustedBlock(short)}`;
        });
        const countLine =
            counts === null
                ? ""
                : ` Counts: ${Object.entries(counts)
                      .map(([key, value]) => `${key} ${value}`)
                      .join(", ")}.`;
        const summary =
            items.length === 0
                ? `No reviews match.${countLine}`
                : [`${items.length} of ${list.meta.total} review(s).${countLine}`, ...lines].join("\n");
        return ok(structured, summary);
    },
};
