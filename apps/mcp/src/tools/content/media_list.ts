import { z } from "zod";

import { fitItems, NARROW_HINT } from "../../conventions/budget";
import { dateOutput, maybeDateOut } from "../../conventions/dates";
import { adminPath } from "../../conventions/links";
import { cursorInput, limitInput, nextCursor, readCursor } from "../../conventions/pagination";
import { idInput } from "../catalog/shared";
import { conventionsOf, num, ok, optional, READ_ANNOTATIONS, readPage, text } from "../common";
import type { ToolDefinition } from "../types";

/**
 * `media_list` (`docs/mcp.md` §5.7): the media library (images and documents) by name, folder, type
 * and upload month, with the ids product, collection and design fields take.
 */

const MEDIA_PATH = "/api/v1/admin/media";

const input = z
    .object({
        query: z.string().trim().min(1).max(120).optional().describe("Part of a file name, title or alt text."),
        folder_id: idInput.optional(),
        type: z.enum(["image", "document"]).optional(),
        month: z
            .string()
            .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
            .optional()
            .describe("Upload month YYYY-MM (Gregorian)."),
        limit: limitInput(),
        cursor: cursorInput,
    })
    .strict();

const item = z.object({
    id: z.number(),
    url: z.string(),
    alt: z.string().nullable(),
    title: z.string().nullable(),
    mime: z.string().nullable(),
    width: z.number().nullable(),
    height: z.number().nullable(),
    folder_id: z.number().nullable(),
    created_at: dateOutput.nullable(),
});
type Item = z.infer<typeof item>;

const output = z.object({
    items: z.array(item),
    total: z.number(),
    months: z.array(z.string()).optional(),
    next_cursor: z.string().nullable(),
    admin_url: z.string(),
    truncated: z.boolean().optional(),
    hint: z.string().optional(),
});
type Output = z.infer<typeof output>;

type Row = Record<string, unknown>;

export const mediaList: ToolDefinition<typeof input, typeof output> = {
    name: "media_list",
    title: "List media files",
    description:
        "List the media library / کتابخانه رسانه (images, documents) by name, folder, type and upload month, with ids for product images and design fields. Paginated with next_cursor.",
    toolset: "content",
    access: "read",
    capability: "content.manage",
    tier: 0,
    annotations: READ_ANNOTATIONS,
    input,
    output,
    apiRoutes: ["admin.media.index", "admin.media.months"],
    async handler(args, ctx) {
        const context = await conventionsOf(ctx);
        const { cursor, limit, ...filters } = args;
        const page = readCursor(cursor, limit, filters);
        const response = await ctx.api.request({
            route: "admin.media.index",
            method: "GET",
            path: MEDIA_PATH,
            query: {
                q: args.query,
                folder: args.folder_id,
                type: args.type,
                month: args.month,
                page: page.page,
                limit: page.limit,
            },
        });
        const list = readPage<Row>(response.data);
        const items: Item[] = list.rows.map((row) => ({
            id: num(row.id) ?? 0,
            url: text(row.url) ?? "",
            alt: text(row.alt),
            title: text(row.title),
            mime: text(row.mime),
            width: num(row.width),
            height: num(row.height),
            folder_id: num(row.folder_id),
            created_at: maybeDateOut(text(row.created_at), context.timezone),
        }));
        let months: string[] | undefined;
        if (cursor === undefined) {
            const answer = await optional(() =>
                ctx.api.request<{ data?: unknown }>({ route: "admin.media.months", method: "GET", path: `${MEDIA_PATH}/months` }),
            );
            const data = answer?.data?.data;
            if (Array.isArray(data)) months = data.filter((entry): entry is string => typeof entry === "string").slice(0, 36);
        }
        const next = nextCursor(page.page, page.limit, list.meta.lastPage, filters);
        const build = (kept: readonly Item[]): Output => ({
            items: [...kept],
            total: list.meta.total,
            ...(months === undefined ? {} : { months }),
            next_cursor: next,
            admin_url: ctx.adminUrl(adminPath("media")),
        });
        const fitted = fitItems(items, build);
        const out = fitted.truncated ? { ...build(fitted.kept), truncated: true, hint: NARROW_HINT } : build(fitted.kept);
        const lines = fitted.kept
            .slice(0, 12)
            .map(
                (entry) =>
                    `- ${entry.id} ${entry.title ?? entry.alt ?? entry.url.split("/").at(-1) ?? ""}${entry.width === null ? "" : ` ${entry.width}×${entry.height}`}`,
            );
        return ok(
            out,
            items.length === 0
                ? "No media files match."
                : [`${items.length} of ${list.meta.total} file(s).`, ...lines].join("\n"),
        );
    },
};
