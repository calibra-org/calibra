import type { AdminPostSummary, PostTab } from "#/lib/queries/posts";

/**
 * Pure rules of the Posts list's bulk actions (`POST /admin/posts/bulk`, blog spec §5.2): which
 * actions a tab offers to whom, the optimistic patch of a cached list page, and the per-post results
 * folded into one toast.
 */

export type PostBulkAction = "trash" | "restore" | "delete" | "publish" | "unpublish" | "add_category" | "add_tag";

/** The most posts one request may name (the API's `POST_BULK_MAX`). */
export const POST_BULK_MAX = 100;

/** Actions that need `posts.publish` whatever the posts' state (the rest are refused per live post). */
const PUBLISH_ONLY: ReadonlySet<PostBulkAction> = new Set<PostBulkAction>(["publish", "unpublish"]);

/**
 * The bulk actions a tab offers, in bar order. The trash offers Restore + Delete permanently. The
 * other tabs offer Publish where something there can go live (drafts, hidden posts), Unpublish
 * where something is live, then the taxonomy additions and Move to trash. Publish and Unpublish
 * need `posts.publish`, so staff never see them; their trash and taxonomy items on live posts are
 * refused per post by the API and reported. The pinned tab is the drag-and-drop pin order: no bulk.
 */
export function bulkActionsForTab(tab: PostTab, canPublish: boolean): PostBulkAction[] {
    let actions: PostBulkAction[];
    if (tab === "trash") actions = ["restore", "delete"];
    else if (tab === "pinned") actions = [];
    else if (tab === "published") actions = ["unpublish", "add_category", "add_tag", "trash"];
    else if (tab === "hidden" || tab === "draft") actions = ["publish", "add_category", "add_tag", "trash"];
    else if (tab === "scheduled") actions = ["add_category", "add_tag", "trash"];
    else actions = ["publish", "unpublish", "add_category", "add_tag", "trash"];
    return canPublish ? actions : actions.filter((action) => !PUBLISH_ONLY.has(action));
}

/** Whether a row belongs in a status tab (the same buckets as `GET posts?status=`). */
export function inTab(row: AdminPostSummary, tab: PostTab): boolean {
    if (tab === "trash") return row.deleted_at !== null;
    if (row.deleted_at !== null) return false;
    if (tab === "pinned") return row.pinned;
    if (tab === "published") return row.display_status === "published";
    if (tab === "scheduled") return row.display_status === "scheduled";
    if (tab === "hidden") return row.display_status === "hidden";
    if (tab === "draft") return row.display_status === "draft";
    return true;
}

/**
 * The row as the action will most likely leave it. Only certain outcomes are predicted: a trashed
 * post loses its schedule and pin, unpublishing hides a live post, and publishing makes a draft or
 * hidden post live with no pending changes. A scheduled post keeps its state under publish (the
 * API publishes it now, but a refusal is likelier to surprise than a late snap), and a restored
 * post leaves the trash in an unknown previous state, so the trash tab simply drops it.
 */
function predict(row: AdminPostSummary, action: PostBulkAction, now: string): AdminPostSummary | null {
    switch (action) {
        case "delete":
            return row.deleted_at === null ? row : null;
        case "trash":
            if (row.deleted_at !== null) return row;
            return {
                ...row,
                deleted_at: now,
                display_status: "trashed",
                pinned: false,
                pin_position: null,
                scheduled_publish_at: null,
            };
        case "restore":
            return row.deleted_at === null ? row : { ...row, deleted_at: null };
        case "unpublish":
            if (row.deleted_at !== null || row.display_status !== "published") return row;
            return { ...row, visible: false, display_status: "hidden" };
        case "publish":
            if (row.deleted_at !== null || (row.display_status !== "draft" && row.display_status !== "hidden")) return row;
            return {
                ...row,
                visible: true,
                display_status: "published",
                has_unpublished_changes: false,
                published_at: row.published_at ?? now,
            };
        default:
            return row;
    }
}

export interface ListPage {
    data: AdminPostSummary[];
    meta?: { page: number; limit: number; total: number; lastPage: number };
}

/**
 * Applies `action` to the selected rows of one cached list page of `tab`: rows change in place, and
 * rows the action moves to another tab (or deletes) leave it, with `meta.total` following. The list
 * is refetched after the request, so a refused post snaps back to the server's truth.
 */
export function patchListForBulk(
    list: ListPage,
    tab: PostTab,
    action: PostBulkAction,
    ids: ReadonlySet<number>,
    now = new Date().toISOString(),
): ListPage {
    if (action === "add_category" || action === "add_tag") return list;
    let removed = 0;
    const data: AdminPostSummary[] = [];
    for (const row of list.data) {
        if (!ids.has(row.id)) {
            data.push(row);
            continue;
        }
        const next = predict(row, action, now);
        if (next === null || !inTab(next, tab)) {
            removed += 1;
            continue;
        }
        data.push(next);
    }
    if (removed === 0 && data.every((row, index) => row === list.data[index])) return list;
    return { data, meta: list.meta ? { ...list.meta, total: Math.max(0, list.meta.total - removed) } : undefined };
}

const WIRE_TABS: ReadonlySet<string> = new Set(["published", "scheduled", "draft", "hidden", "pinned", "trash"]);

/** The status tab a cached list query belongs to (its wire `status`, absent for All). */
export function tabOfListKey(key: readonly unknown[]): PostTab {
    const params = key[3] as { sdkQuery?: { status?: unknown } } | undefined;
    const status = params?.sdkQuery?.status;
    return typeof status === "string" && WIRE_TABS.has(status) ? (status as PostTab) : "all";
}

export interface BulkResultItem {
    id: number;
    ok: boolean;
    changed: boolean;
    code: string | null;
}

export type SkipReason =
    | "needsAdmin"
    | "linked"
    | "neverPublished"
    | "notPublishable"
    | "trashed"
    | "notTrashed"
    | "notFound"
    | "tooManyCategories"
    | "tooManyTags"
    | "other";

/** Why some posts were skipped: one entry per reason, with the posts it covers. */
export interface SkipGroup {
    reason: SkipReason;
    ids: number[];
}

export interface BulkSummary {
    /** Posts the action applied to (no-ops included: they already were in that state). */
    done: number;
    skipped: SkipGroup[];
    skippedCount: number;
}

function reasonOf(code: string | null): SkipReason {
    switch (code) {
        case "E_FORBIDDEN_CAPABILITY":
            return "needsAdmin";
        case "E_POST_REFERENCED":
            return "linked";
        case "E_POST_NEVER_PUBLISHED":
            return "neverPublished";
        case "E_POST_NOT_PUBLISHABLE":
        case "E_POST_TITLE_REQUIRED":
        case "E_POST_INVALID":
            return "notPublishable";
        case "E_POST_TRASHED":
            return "trashed";
        case "E_POST_NOT_TRASHED":
            return "notTrashed";
        case "E_POST_NOT_FOUND":
            return "notFound";
        case "E_POST_TOO_MANY_CATEGORIES":
            return "tooManyCategories";
        case "E_POST_TOO_MANY_TAGS":
            return "tooManyTags";
        default:
            return "other";
    }
}

/** Folds the per-post results into counts and skip reasons, in first-seen order. */
export function summarizeBulk(results: readonly BulkResultItem[]): BulkSummary {
    const groups = new Map<SkipReason, SkipGroup>();
    let done = 0;
    for (const item of results) {
        if (item.ok) {
            done += 1;
            continue;
        }
        const reason = reasonOf(item.code);
        let group = groups.get(reason);
        if (group === undefined) {
            group = { reason, ids: [] };
            groups.set(reason, group);
        }
        group.ids.push(item.id);
    }
    return { done, skipped: [...groups.values()], skippedCount: results.length - done };
}

/** The toast tone of a summary: all applied, some, or none. */
export function bulkTone(summary: BulkSummary): "success" | "warning" | "error" {
    if (summary.skippedCount === 0) return "success";
    return summary.done > 0 ? "warning" : "error";
}
