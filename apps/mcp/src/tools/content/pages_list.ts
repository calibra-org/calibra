import { z } from "zod";

import { fitItems, NARROW_HINT } from "../../conventions/budget";
import { adminPath } from "../../conventions/links";
import { cursorInput, limitInput, nextCursor, readCursor } from "../../conventions/pagination";
import { conventionsOf, num, ok, optional, READ_ANNOTATIONS, readPage } from "../common";
import type { ToolDefinition } from "../types";

import { PAGE_STATUSES, pageOf, pageOutput, type PageOut, PAGES_PATH, type Row } from "./pages";

/** `pages_list` (`docs/mcp.md` §5.7): content pages by title or slug and status, with counts per status. */

const listInput = z
    .object({
        query: z.string().trim().min(1).max(120).optional().describe("Part of a title or slug."),
        status: z.enum(PAGE_STATUSES).optional().describe("published, hidden, draft or trash."),
        limit: limitInput(),
        cursor: cursorInput,
    })
    .strict();

const listOutput = z.object({
    items: z.array(pageOutput),
    total: z.number(),
    counts: z.record(z.string(), z.number()).nullable(),
    next_cursor: z.string().nullable(),
    admin_url: z.string(),
    truncated: z.boolean().optional(),
    hint: z.string().optional(),
});
type ListOutput = z.infer<typeof listOutput>;

export const pagesList: ToolDefinition<typeof listInput, typeof listOutput> = {
    name: "pages_list",
    title: "List content pages",
    description:
        "List the shop's content pages / صفحه‌ها (about, terms, FAQ, landing pages…) by title or slug and status, with whether the draft has unpublished changes. Paginated with next_cursor.",
    toolset: "content",
    access: "read",
    capability: "content.manage",
    tier: 0,
    annotations: READ_ANNOTATIONS,
    input: listInput,
    output: listOutput,
    apiRoutes: ["admin.pages.index", "admin.pages.counts"],
    async handler(args, ctx) {
        const context = await conventionsOf(ctx);
        const { cursor, limit, ...filters } = args;
        const page = readCursor(cursor, limit, filters);
        const response = await ctx.api.request({
            route: "admin.pages.index",
            method: "GET",
            path: PAGES_PATH,
            query: { q: args.query, status: args.status, page: page.page, limit: page.limit },
        });
        const counted = await optional(() =>
            ctx.api.request<{ data?: Row }>({ route: "admin.pages.counts", method: "GET", path: `${PAGES_PATH}/counts` }),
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
        const items = list.rows.map((row) => pageOf(row, ctx, context));
        const next = nextCursor(page.page, page.limit, list.meta.lastPage, filters);
        const build = (kept: readonly PageOut[]): ListOutput => ({
            items: [...kept],
            total: list.meta.total,
            counts,
            next_cursor: next,
            admin_url: ctx.adminUrl(adminPath("pages")),
        });
        const fitted = fitItems(items, build);
        const out = fitted.truncated ? { ...build(fitted.kept), truncated: true, hint: NARROW_HINT } : build(fitted.kept);
        const lines = fitted.kept
            .slice(0, 15)
            .map(
                (entry) =>
                    `- ${entry.id} «${entry.title}» /${entry.slug} ${entry.status}${entry.has_unpublished_changes ? " (unpublished changes)" : ""}`,
            );
        return ok(
            out,
            items.length === 0 ? "No pages match." : [`${items.length} of ${list.meta.total} page(s).`, ...lines].join("\n"),
        );
    },
};
