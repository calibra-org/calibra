import { z } from "zod";

import { dateOutput, maybeDateOut } from "../../conventions/dates";
import { adminPath } from "../../conventions/links";
import { num, text } from "../common";
import type { ShopContext } from "../shop_context";
import type { ToolContext } from "../types";

/**
 * Blog posts «نوشته‌ها» as the `content` tools show them (`docs/mcp.md` §5.7, blog spec §4.2). A post
 * is created as a hidden draft and never published over AI: its body and title are written in the
 * post draft (`draft_get` / `draft_update` with `{ post_id }`) and a person publishes it in the
 * dashboard. No row here carries an author name.
 */

export const POSTS_PATH = "/api/v1/admin/posts";
export const POST_CATEGORIES_PATH = "/api/v1/admin/post-categories";
export const POST_TAGS_PATH = "/api/v1/admin/post-tags";

/** The list tabs of `GET /admin/posts` (`all` is the default when no status is given). */
export const POST_STATUSES = ["published", "scheduled", "draft", "hidden", "pinned", "trash"] as const;

/**
 * The most categories and tags one post may carry, mirrored from the API's
 * `app/services/posts/post_rules.ts`, and the longest title, mirrored from `@raayti/composer/post`'s
 * `POST_FIELD_MAX.title` (this app does not depend on the composer). `content.test.ts` reads both
 * files and fails on drift.
 */
export const MAX_CATEGORIES_PER_POST = 5;
export const MAX_TAGS_PER_POST = 20;
export const POST_TITLE_MAX = 160;

export const POST_DOCUMENT_HINT =
    'A post body is a JSON tree { type: "doc", content: [...] } of paragraph, heading, list, image, product and other blocks; keep every node and attribute you do not change exactly as it is.';

export type Row = Record<string, unknown>;

export const postTitleOutput = z.object({ fa: z.string(), en: z.string().optional() });
export type PostTitle = z.infer<typeof postTitleOutput>;

/** A post's title `{ fa, en? }` as the admin answers it, or null when the answer has none. */
export function postTitleOf(value: unknown): PostTitle | null {
    if (typeof value === "string") return { fa: value };
    if (typeof value !== "object" || value === null) return null;
    const fa = text((value as Row).fa) ?? "";
    const en = text((value as Row).en);
    return en === null ? { fa } : { fa, en };
}

export const postOutput = z.object({
    id: z.number(),
    title: z.string(),
    slug: z.string(),
    status: z.string(),
    has_unpublished_changes: z.boolean(),
    pinned: z.boolean(),
    category_ids: z.array(z.number()),
    tag_ids: z.array(z.number()),
    published_at: dateOutput.nullable(),
    scheduled_publish_at: dateOutput.nullable(),
    updated_at: dateOutput.nullable(),
    admin_url: z.string(),
});
export type PostOut = z.infer<typeof postOutput>;

/** The numbers of a `[1, 2]` id list. */
function numbers(value: unknown): number[] {
    if (!Array.isArray(value)) return [];
    return value.map((entry) => num(entry)).filter((id): id is number => id !== null);
}

export function postOf(row: Row, ctx: ToolContext, context: ShopContext): PostOut {
    const id = num(row.id) ?? 0;
    return {
        id,
        title: postTitleOf(row.title)?.fa ?? "",
        slug: text(row.slug) ?? "",
        status: text(row.display_status) ?? "draft",
        has_unpublished_changes: row.has_unpublished_changes === true,
        pinned: row.pinned === true,
        category_ids: numbers(row.category_ids),
        tag_ids: numbers(row.tag_ids),
        published_at: maybeDateOut(text(row.published_at), context.timezone),
        scheduled_publish_at: maybeDateOut(text(row.scheduled_publish_at), context.timezone),
        updated_at: maybeDateOut(text(row.updated_at), context.timezone),
        admin_url: ctx.adminUrl(adminPath("post", { id })),
    };
}
