/**
 * Guest "recently viewed" list, kept in the browser (`localStorage`, per shop origin) until the
 * shopper signs in — then it is sent to the API in one batch and cleared. Signed-in shoppers' views
 * live on the API. Pure helpers + guarded storage access (private windows can throw on access).
 */

export const RECENT_STORAGE_KEY = "calibra.recently_viewed";
/** How many guest views the browser keeps (the API keeps 50 per signed-in shopper). */
export const RECENT_LOCAL_LIMIT = 30;

export interface RecentEntry {
    id: number;
    /** ISO timestamp of the latest view. */
    at: string;
}

/** Parse the stored list, dropping anything malformed. Newest first, one entry per product. */
export function parseRecent(raw: string | null | undefined): RecentEntry[] {
    if (!raw) return [];
    let value: unknown;
    try {
        value = JSON.parse(raw);
    } catch {
        return [];
    }
    if (!Array.isArray(value)) return [];
    const seen = new Set<number>();
    const entries: RecentEntry[] = [];
    for (const item of value) {
        const id = Number((item as { id?: unknown })?.id);
        const at = String((item as { at?: unknown })?.at ?? "");
        if (!Number.isInteger(id) || id <= 0 || seen.has(id) || Number.isNaN(Date.parse(at))) continue;
        seen.add(id);
        entries.push({ id, at });
    }
    return entries;
}

/** Record a view: the product moves to the front with `at`; the list is capped at `limit`. */
export function pushRecent(list: RecentEntry[], id: number, at: Date, limit = RECENT_LOCAL_LIMIT): RecentEntry[] {
    return [{ id, at: at.toISOString() }, ...list.filter((entry) => entry.id !== id)].slice(0, Math.max(0, limit));
}

/** Product ids to show, newest first, without `exclude` (the product being viewed). */
export function recentIds(list: RecentEntry[], exclude?: number | null, limit = 12): number[] {
    return list
        .filter((entry) => entry.id !== exclude)
        .slice(0, limit)
        .map((entry) => entry.id);
}

/** Items in the order of `ids` (the API answers a batch in its own order); unknown ids dropped. */
export function orderByIds<T extends { id: number }>(items: readonly T[], ids: readonly number[]): T[] {
    const byId = new Map(items.map((item) => [item.id, item]));
    return ids.map((id) => byId.get(id)).filter((item): item is T => item !== undefined);
}

/** The batch the API merge endpoint takes (`POST /account/recently-viewed`, at most 50). */
export function toMergeItems(list: RecentEntry[]): { product_id: number; viewed_at: string }[] {
    return list.slice(0, 50).map((entry) => ({ product_id: entry.id, viewed_at: entry.at }));
}

/** Read the guest list (empty when storage is unavailable). */
export function readRecent(): RecentEntry[] {
    try {
        return parseRecent(window.localStorage.getItem(RECENT_STORAGE_KEY));
    } catch {
        return [];
    }
}

/** Replace the guest list (best effort). */
export function writeRecent(list: RecentEntry[]): void {
    try {
        window.localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(list));
    } catch {
        /** Storage full or blocked — the rail just stays empty for this guest. */
    }
}

/** Forget the guest list (after it was merged into the account, or on "clear"). */
export function clearRecent(): void {
    try {
        window.localStorage.removeItem(RECENT_STORAGE_KEY);
    } catch {
        /** Storage blocked — nothing to clear. */
    }
}
