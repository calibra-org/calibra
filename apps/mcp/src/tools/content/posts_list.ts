import { z } from "zod";

import { fitItems, NARROW_HINT } from "../../conventions/budget";
import { adminPath } from "../../conventions/links";
import { cursorInput, limitInput, nextCursor, readCursor } from "../../conventions/pagination";
import { idInput } from "../catalog/shared";
import { conventionsOf, num, ok, optional, READ_ANNOTATIONS, readPage } from "../common";
import type { ToolDefinition } from "../types";

import { POST_STATUSES, postOf, postOutput, type PostOut, POSTS_PATH, type Row } from "./posts";

/**
 * `posts_list` (`docs/mcp.md` §5.7, blog spec §4.2): blog posts by title or slug, status, category
 * and tag, with counts per status. Rows carry no author name.
 */

const listInput = z
    .object({
        query: z.string().trim().min(1).max(120).optional().describe("Part of a title or slug."),
        status: z.enum(POST_STATUSES).optional().describe("published, scheduled, draft, hidden, pinned or trash."),
        category_id: idInput.optional().describe("Only posts in this category (ids from post_taxonomy_list)."),
        tag_id: idInput.optional().describe("Only posts with this tag (ids from post_taxonomy_list)."),
        limit: limitInput(),
        cursor: cursorInput,
    })
    .strict();

const listOutput = z.object({
    items: z.array(postOutput),
    total: z.number(),
    counts: z.record(z.string(), z.number()).nullable(),
    next_cursor: z.string().nullable(),
    admin_url: z.string(),
    truncated: z.boolean().optional(),
    hint: z.string().optional(),
});
type ListOutput = z.infer<typeof listOutput>;

export const postsList: ToolDefinition<typeof listInput, typeof listOutput> = {
    name: "posts_list",
    title: "List blog posts",
    description:
        "List the shop's blog posts / نوشته‌ها (مجله، وبلاگ) by title or slug, status, category and tag, with counts per status and whether the draft has unpublished changes. Paginated with next_cursor.",
    toolset: "content",
    access: "read",
    capability: "content.manage",
    tier: 0,
    annotations: READ_ANNOTATIONS,
    input: listInput,
    output: listOutput,
    apiRoutes: ["admin.posts.index", "admin.posts.counts"],
    async handler(args, ctx) {
        const context = await conventionsOf(ctx);
        const { cursor, limit, ...filters } = args;
        const page = readCursor(cursor, limit, filters);
        const response = await ctx.api.request({
            route: "admin.posts.index",
            method: "GET",
            path: POSTS_PATH,
            query: {
                q: args.query,
                status: args.status,
                category_id: args.category_id,
                tag_id: args.tag_id,
                page: page.page,
                limit: page.limit,
            },
        });
        const counted = await optional(() =>
            ctx.api.request<{ data?: Row }>({ route: "admin.posts.counts", method: "GET", path: `${POSTS_PATH}/counts` }),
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
        const items = list.rows.map((row) => postOf(row, ctx, context));
        const next = nextCursor(page.page, page.limit, list.meta.lastPage, filters);
        const build = (kept: readonly PostOut[]): ListOutput => ({
            items: [...kept],
            total: list.meta.total,
            counts,
            next_cursor: next,
            admin_url: ctx.adminUrl(adminPath("posts")),
        });
        const fitted = fitItems(items, build);
        const out = fitted.truncated ? { ...build(fitted.kept), truncated: true, hint: NARROW_HINT } : build(fitted.kept);
        const lines = fitted.kept
            .slice(0, 15)
            .map(
                (entry) =>
                    `- ${entry.id} «${entry.title}» /blog/${entry.slug} ${entry.status}${entry.pinned ? " (pinned)" : ""}${entry.has_unpublished_changes ? " (unpublished changes)" : ""}`,
            );
        return ok(
            out,
            items.length === 0 ? "No posts match." : [`${items.length} of ${list.meta.total} post(s).`, ...lines].join("\n"),
        );
    },
};
