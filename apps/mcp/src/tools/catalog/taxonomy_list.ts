import { z } from "zod";

import { fitItems, NARROW_HINT } from "../../conventions/budget";
import { cursorInput, limitInput, nextCursor, readCursor } from "../../conventions/pagination";
import { ok, READ_ANNOTATIONS, readPage } from "../common";
import type { ToolDefinition } from "../types";

import { folds } from "./shared";
import {
    attributeIdInput,
    collectionPath,
    KIND_SPECS,
    taxonomyAdminUrl,
    taxonomyItem,
    taxonomyItemOutput,
    taxonomyKindInput,
} from "./taxonomy";

/**
 * `taxonomy_list` (`docs/mcp.md` §5.3): categories, tags, brands, attributes, an attribute's terms
 * or shipping classes, with an optional name search (Persian spelling folded by the API; shipping
 * classes, whose list has no search, are filtered here).
 */

const input = z
    .object({
        kind: taxonomyKindInput,
        attribute_id: attributeIdInput,
        query: z.string().trim().min(1).max(120).optional().describe("Name or slug words."),
        limit: limitInput(),
        cursor: cursorInput,
    })
    .strict();

const output = z.object({
    items: z.array(taxonomyItemOutput),
    total: z.number(),
    next_cursor: z.string().nullable(),
    admin_url: z.string(),
    truncated: z.boolean().optional(),
    hint: z.string().optional(),
});

export const taxonomyList: ToolDefinition<typeof input, typeof output> = {
    name: "taxonomy_list",
    title: "List categories, tags, brands, attributes",
    description:
        "List categories / دسته‌بندی‌ها, tags / برچسب‌ها, brands / برندها, attributes / ویژگی‌ها, an attribute's terms, or shipping classes, with an optional name search. Returns ids to use in product changes, paginated with next_cursor.",
    toolset: "catalog",
    access: "read",
    capability: "catalog.manage",
    tier: 0,
    annotations: READ_ANNOTATIONS,
    input,
    output,
    apiRoutes: [
        "admin.categories.index",
        "admin.tags.index",
        "admin.brands.index",
        "admin.attributes.index",
        "admin.terms.index",
        "admin.shippingClasses.index",
    ],
    async handler(args, ctx) {
        const { cursor, limit, ...filters } = args;
        const page = readCursor(cursor, limit, filters);
        const spec = KIND_SPECS[args.kind];
        const path = collectionPath(args.kind, args.attribute_id);
        const localSearch = args.query !== undefined && !spec.search;
        const response = await ctx.api.request({
            route: `admin.${spec.stem}.index`,
            method: "GET",
            path,
            query: {
                q: spec.search ? args.query : undefined,
                page: localSearch ? 1 : page.page,
                limit: localSearch ? 500 : page.limit,
            },
        });
        const list = readPage<Record<string, unknown>>(response.data);
        let items = list.rows.map((row) => taxonomyItem(args.kind, row));
        let total = list.meta.total;
        let next = nextCursor(page.page, page.limit, list.meta.lastPage, filters);
        if (localSearch) {
            const query = args.query!;
            const matched = items.filter((item) => folds(item.name, query) || (item.slug !== null && folds(item.slug, query)));
            total = matched.length;
            items = matched.slice((page.page - 1) * page.limit, page.page * page.limit);
            next = nextCursor(page.page, page.limit, Math.max(1, Math.ceil(total / page.limit)), filters);
        }
        const adminUrl = taxonomyAdminUrl(ctx, args.kind, { id: args.attribute_id ?? 0, attribute_id: args.attribute_id });
        const build = (kept: readonly (typeof items)[number][]) => ({
            items: [...kept],
            total,
            next_cursor: next,
            admin_url: adminUrl,
        });
        const fitted = fitItems(items, build);
        const structured: z.infer<typeof output> = fitted.truncated
            ? { ...build(fitted.kept), truncated: true, hint: NARROW_HINT }
            : build(fitted.kept);
        const lines = fitted.kept
            .slice(0, 25)
            .map(
                (item) =>
                    `- ${item.id} «${item.name}»${item.slug ? ` (${item.slug})` : ""}${item.count === undefined || item.count === null ? "" : `, ${item.count} product(s)`}`,
            );
        const text =
            items.length === 0
                ? `No ${args.kind} matches.`
                : [`${items.length} of ${total} ${args.kind}(s):`, ...lines].join("\n");
        return ok(structured, text);
    },
};
