import type { AdminPageSummary, PageReference, PageTab } from "#/lib/queries/pages";

/**
 * Pure rules of the Pages list's bulk actions (`POST /admin/pages/bulk`): which actions a tab
 * offers, the optimistic patch of a cached list page, which selected pages a permanent delete would
 * skip, and the per-page results folded into one toast.
 */

export type PageBulkAction = "trash" | "restore" | "hide" | "show" | "delete" | "duplicate";

/** The most pages one request may name (the API's cap). */
export const PAGE_BULK_MAX = 100;

/**
 * The bulk actions a tab offers, in bar order. The trash offers Restore + Delete permanently; the
 * other tabs Move to trash plus the visibility flips that can change something there (a draft was
 * never published, so it can be neither shown nor hidden) and Duplicate. Publishing stays in the
 * Composer.
 */
export function bulkActionsForTab(tab: PageTab): PageBulkAction[] {
    if (tab === "trash") return ["restore", "delete"];
    if (tab === "published") return ["hide", "duplicate", "trash"];
    if (tab === "hidden") return ["show", "duplicate", "trash"];
    if (tab === "draft") return ["duplicate", "trash"];
    return ["show", "hide", "duplicate", "trash"];
}

/** Whether a row belongs in a status tab (the same buckets as `GET pages?status=`). */
function inTab(row: AdminPageSummary, tab: PageTab): boolean {
    if (tab === "trash") return row.deleted_at !== null;
    if (row.deleted_at !== null) return false;
    if (tab === "published") return row.display_status === "published";
    if (tab === "hidden") return row.display_status === "hidden";
    if (tab === "draft") return row.display_status === "draft";
    return true;
}

/**
 * The row as the action will most likely leave it. Only certain outcomes are predicted: a draft is
 * never shown (the API refuses it), a scheduled page keeps its status, and a restored page leaves
 * the trash in an unknown previous state, so the trash tab simply drops it.
 */
function predict(row: AdminPageSummary, action: PageBulkAction, now: string): AdminPageSummary | null {
    switch (action) {
        case "delete":
            return row.deleted_at === null ? row : null;
        case "trash":
            return row.deleted_at !== null ? row : { ...row, deleted_at: now, display_status: "trashed" };
        case "restore":
            return row.deleted_at === null ? row : { ...row, deleted_at: null };
        case "hide":
            if (row.deleted_at !== null || !row.visible) return row;
            return { ...row, visible: false, display_status: row.display_status === "published" ? "hidden" : row.display_status };
        case "show":
            if (row.deleted_at !== null || row.visible || row.display_status === "draft") return row;
            return { ...row, visible: true, display_status: row.display_status === "hidden" ? "published" : row.display_status };
        default:
            return row;
    }
}

export interface ListPage {
    data: AdminPageSummary[];
    meta?: { page: number; limit: number; total: number; lastPage: number };
}

/**
 * Applies `action` to the selected rows of one cached list page of `tab`: rows change in place, and
 * rows the action moves to another tab (or deletes) leave it, with `meta.total` following. The list
 * is refetched after the request, so a refused page snaps back to the server's truth.
 */
export function patchListForBulk(
    list: ListPage,
    tab: PageTab,
    action: PageBulkAction,
    ids: ReadonlySet<number>,
    now = new Date().toISOString(),
): ListPage {
    if (action === "duplicate") return list;
    let removed = 0;
    const data: AdminPageSummary[] = [];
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

/** The status tab a cached list query belongs to (its wire `status`, absent for All). */
export function tabOfListKey(key: readonly unknown[]): PageTab {
    const params = key[3] as { sdkQuery?: { status?: unknown } } | undefined;
    const status = params?.sdkQuery?.status;
    return status === "published" || status === "hidden" || status === "draft" || status === "trash" ? status : "all";
}

/**
 * The selected pages a permanent delete would skip: those something still links to. The API only
 * counts the shop design and pages outside the trash as references, and only trashed pages can be
 * deleted, so selecting the linking page too never unblocks one. `references` maps a page id to its
 * references (`undefined` while still loading, read as none).
 */
export function blockedForDelete(
    ids: readonly number[],
    references: ReadonlyMap<number, readonly PageReference[] | undefined>,
): Map<number, PageReference[]> {
    const blocked = new Map<number, PageReference[]>();
    for (const id of ids) {
        const refs = references.get(id) ?? [];
        if (refs.length > 0) blocked.set(id, [...refs]);
    }
    return blocked;
}

export interface BulkResultItem {
    id: number;
    ok: boolean;
    changed: boolean;
    code: string | null;
    references: readonly PageReference[];
}

/** Why some pages were skipped: one entry per reason, with the pages it covers. */
export interface SkipGroup {
    reason: "linked" | "neverPublished" | "trashed" | "notTrashed" | "notFound" | "limit" | "other";
    ids: number[];
    /** For `linked`: every reference of the skipped pages (to name the place). */
    references: PageReference[];
}

export interface BulkSummary {
    /** Pages the action applied to (no-ops included: they already were in that state). */
    done: number;
    skipped: SkipGroup[];
    skippedCount: number;
}

function reasonOf(code: string | null): SkipGroup["reason"] {
    switch (code) {
        case "E_PAGE_REFERENCED":
            return "linked";
        case "E_PAGE_NEVER_PUBLISHED":
            return "neverPublished";
        case "E_PAGE_TRASHED":
            return "trashed";
        case "E_PAGE_NOT_TRASHED":
            return "notTrashed";
        case "E_PAGE_NOT_FOUND":
            return "notFound";
        case "E_PAGES_LIMIT":
            return "limit";
        default:
            return "other";
    }
}

/** Folds the per-page results into counts and skip reasons, in first-seen order. */
export function summarizeBulk(results: readonly BulkResultItem[]): BulkSummary {
    const groups = new Map<SkipGroup["reason"], SkipGroup>();
    let done = 0;
    for (const item of results) {
        if (item.ok) {
            done += 1;
            continue;
        }
        const reason = reasonOf(item.code);
        let group = groups.get(reason);
        if (group === undefined) {
            group = { reason, ids: [], references: [] };
            groups.set(reason, group);
        }
        group.ids.push(item.id);
        group.references.push(...item.references);
    }
    const skipped = [...groups.values()];
    return { done, skipped, skippedCount: results.length - done };
}

/** The toast tone of a summary: all applied, some, or none. */
export function bulkTone(summary: BulkSummary): "success" | "warning" | "error" {
    if (summary.skippedCount === 0) return "success";
    return summary.done > 0 ? "warning" : "error";
}
