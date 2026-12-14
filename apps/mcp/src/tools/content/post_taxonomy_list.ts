import { z } from "zod";

import { fitItems, NARROW_HINT } from "../../conventions/budget";
import { adminPath } from "../../conventions/links";
import { cursorInput, limitInput, nextCursor, readCursor } from "../../conventions/pagination";
import { folds } from "../catalog/shared";
import { num, ok, READ_ANNOTATIONS, readPage, text } from "../common";
import type { ToolDefinition } from "../types";

import { POST_CATEGORIES_PATH, POST_TAGS_PATH, postTitleOf, type Row } from "./posts";

/**
 * `post_taxonomy_list` (`docs/mcp.md` §5.7, blog spec §4.2): the blog's categories (the whole tree,
 * depth-first, searched and paged here because the API answers it whole) or tags (searched with
 * Persian folding by the API), with ids for `post_create` and `posts_list`. Read-only: the blog's
 * taxonomy is edited in the dashboard.
 */

const KINDS = ["categories", "tags"] as const;

const input = z
    .object({
        kind: z.enum(KINDS).describe("categories (دسته‌ها) or tags (برچسب‌ها) of the blog."),
        query: z.string().trim().min(1).max(120).optional().describe("Name or slug words."),
        limit: limitInput(),
        cursor: cursorInput,
    })
    .strict();

const itemOutput = z.object({
    id: z.number(),
    name: z.string(),
    slug: z.string(),
    parent_id: z.number().nullable().optional(),
    depth: z.number().optional(),
    post_count: z.number(),
});
type Item = z.infer<typeof itemOutput>;

const output = z.object({
    kind: z.enum(KINDS),
    items: z.array(itemOutput),
    total: z.number(),
    next_cursor: z.string().nullable(),
    admin_url: z.string(),
    truncated: z.boolean().optional(),
    hint: z.string().optional(),
});
type Output = z.infer<typeof output>;

function itemOf(kind: (typeof KINDS)[number], row: Row): Item {
    const base = {
        id: num(row.id) ?? 0,
        name: postTitleOf(row.name)?.fa ?? "",
        slug: text(row.slug) ?? "",
        post_count: num(row.post_count) ?? 0,
    };
    if (kind === "tags") return base;
    return { ...base, parent_id: num(row.parent_id), depth: num(row.depth) ?? 1 };
}

export const postTaxonomyList: ToolDefinition<typeof input, typeof output> = {
    name: "post_taxonomy_list",
    title: "List blog categories and tags",
    description:
        "List the blog's categories / دسته‌های نوشته‌ها or tags / برچسب‌های نوشته‌ها with an optional name search. Returns ids to use in post_create and posts_list, paginated with next_cursor.",
    toolset: "content",
    access: "read",
    capability: "content.manage",
    tier: 0,
    annotations: READ_ANNOTATIONS,
    input,
    output,
    apiRoutes: ["admin.post_categories.index", "admin.post_tags.index"],
    async handler(args, ctx) {
        const { cursor, limit, ...filters } = args;
        const page = readCursor(cursor, limit, filters);
        let items: Item[];
        let total: number;
        let next: string | null;
        if (args.kind === "tags") {
            const response = await ctx.api.request({
                route: "admin.post_tags.index",
                method: "GET",
                path: POST_TAGS_PATH,
                query: { q: args.query, page: page.page, limit: page.limit },
            });
            const list = readPage<Row>(response.data);
            items = list.rows.map((row) => itemOf("tags", row));
            total = list.meta.total;
            next = nextCursor(page.page, page.limit, list.meta.lastPage, filters);
        } else {
            const response = await ctx.api.request<{ data?: unknown }>({
                route: "admin.post_categories.index",
                method: "GET",
                path: POST_CATEGORIES_PATH,
            });
            const rows = Array.isArray(response.data?.data) ? (response.data.data as Row[]) : [];
            const query = args.query;
            const all = rows
                .map((row) => itemOf("categories", row))
                .filter((item) => query === undefined || folds(item.name, query) || folds(item.slug, query));
            total = all.length;
            items = all.slice((page.page - 1) * page.limit, page.page * page.limit);
            next = nextCursor(page.page, page.limit, Math.max(1, Math.ceil(total / page.limit)), filters);
        }
        const build = (kept: readonly Item[]): Output => ({
            kind: args.kind,
            items: [...kept],
            total,
            next_cursor: next,
            admin_url: ctx.adminUrl(adminPath(args.kind === "tags" ? "postTags" : "postCategories")),
        });
        const fitted = fitItems(items, build);
        const structured = fitted.truncated ? { ...build(fitted.kept), truncated: true, hint: NARROW_HINT } : build(fitted.kept);
        const lines = fitted.kept
            .slice(0, 25)
            .map(
                (item) =>
                    `- ${item.id} ${"  ".repeat(Math.max(0, (item.depth ?? 1) - 1))}«${item.name}» (${item.slug}), ${item.post_count} post(s)`,
            );
        const label = args.kind === "tags" ? "tag" : "category";
        return ok(
            structured,
            items.length === 0
                ? `No blog ${label} matches.`
                : [`${items.length} of ${total} blog ${label}(s):`, ...lines].join("\n"),
        );
    },
};
