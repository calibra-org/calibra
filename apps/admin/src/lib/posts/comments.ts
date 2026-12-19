import type { AdminSchemas } from "@raayti/sdk";

import type { StatusTone } from "#/components/StatusBadge";
import { routes } from "#/lib/routes";
import { scopeFilter } from "#/lib/table-view";

type Schemas = AdminSchemas["schemas"];

export type AdminPostComment = Schemas["AdminPostComment"];
export type AdminPostCommentDetail = Schemas["AdminPostCommentDetail"];
export type AdminPostCommentStatus = Schemas["AdminPostCommentStatus"];
export type AdminPostCommentCounts = Schemas["AdminPostCommentCounts"];
export type AdminPostCommentBulkAction = Schemas["AdminPostCommentBulk"]["action"];
export type AdminPostCommentBulkResult = Schemas["AdminPostCommentBulkResult"];

/** The moderation tabs, in order: everything, then each status. */
export const COMMENT_TABS = ["any", "pending", "approved", "rejected", "spam"] as const;
export type CommentTab = (typeof COMMENT_TABS)[number];

/** The shop's reply limit (the API's body rule). */
export const SHOP_REPLY_MAX = 2000;

/** One status, one tone (the status pill). */
export const COMMENT_STATUS_TONE: Record<AdminPostCommentStatus, StatusTone> = {
    pending: "warning",
    approved: "success",
    rejected: "neutral",
    spam: "danger",
};

/** The tab a `status` filter value stands for; anything else is «همه». */
export function commentTab(value: unknown): CommentTab {
    return typeof value === "string" && (COMMENT_TABS as readonly string[]).includes(value) ? (value as CommentTab) : "any";
}

/** The comments queue scoped to one post (the editor's «مدیریت دیدگاه‌ها» link). */
export function postCommentsHref(postId: number): string {
    return routes.posts.comments.generate(undefined, { filter: [scopeFilter("post_id", postId)] });
}

/**
 * The bulk actions offered on a tab: nothing already in that status (approving the approved tab is a
 * no-op), delete everywhere.
 */
export function bulkActionsFor(tab: CommentTab): AdminPostCommentBulkAction[] {
    const actions: AdminPostCommentBulkAction[] = [];
    if (tab !== "approved") actions.push("approve");
    if (tab !== "rejected") actions.push("reject");
    if (tab !== "spam") actions.push("spam");
    actions.push("delete");
    return actions;
}

/**
 * The thread's reading order for the sheet: the root, then its replies oldest first (the API sends
 * them so; this keeps it true when a reply was just added to the cache).
 */
export function threadOrder(thread: readonly AdminPostComment[]): AdminPostComment[] {
    const root = thread.find((item) => item.parent_id === null);
    const replies = thread
        .filter((item) => item.parent_id !== null)
        .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id - b.id);
    return root === undefined ? replies : [root, ...replies];
}
