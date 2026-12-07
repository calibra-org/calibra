import { z } from "zod";

import { dateOutput, maybeDateOut } from "../../conventions/dates";
import { adminPath } from "../../conventions/links";
import { num, text } from "../common";
import type { ShopContext } from "../shop_context";
import type { ToolContext } from "../types";

/**
 * Content pages as the `content` tools show them (`docs/mcp.md` §5.7): the shop's pages (درباره ما،
 * قوانین، …). A page is created hidden and never published over AI: its body is designed in the page
 * draft (`draft_get` / `draft_update`) and a person publishes it in the dashboard.
 */

export const PAGES_PATH = "/api/v1/admin/pages";
export const PAGE_STATUSES = ["published", "hidden", "draft", "trash"] as const;
export const PAGE_PRESETS = ["blank", "about", "contact", "faq", "terms", "privacy", "returns", "shipping", "landing"] as const;

export type Row = Record<string, unknown>;

export const pageOutput = z.object({
    id: z.number(),
    title: z.string(),
    slug: z.string(),
    status: z.string(),
    has_unpublished_changes: z.boolean(),
    updated_at: dateOutput.nullable(),
    admin_url: z.string(),
});
export type PageOut = z.infer<typeof pageOutput>;

/** A page's title: the admin answers a string, or `{ fa, en }`. */
export function titleOf(row: Row): string {
    const title = row.title;
    if (typeof title === "string") return title;
    if (typeof title === "object" && title !== null) return text((title as Row).fa) ?? text((title as Row).en) ?? "";
    return "";
}

export function pageOf(row: Row, ctx: ToolContext, context: ShopContext): PageOut {
    const id = num(row.id) ?? 0;
    return {
        id,
        title: titleOf(row),
        slug: text(row.slug) ?? "",
        status: text(row.display_status) ?? (row.visible === true ? "published" : "hidden"),
        has_unpublished_changes: row.has_unpublished_changes === true,
        updated_at: maybeDateOut(text(row.updated_at), context.timezone),
        admin_url: ctx.adminUrl(adminPath("page", { id })),
    };
}
