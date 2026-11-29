/** localStorage key for the shopper's recent searches (per shop origin). */
export const RECENT_SEARCHES_KEY = "calibra:recent-searches";
/** How many recent searches are kept. */
export const RECENT_SEARCHES_MAX = 8;

/**
 * Add a search to the front of the list: trimmed, inner whitespace collapsed, deduplicated
 * case-insensitively (the newest spelling wins), capped at {@link RECENT_SEARCHES_MAX}. Blank
 * queries leave the list unchanged. Pure.
 */
export function pushRecentSearch(list: readonly string[], query: string, max = RECENT_SEARCHES_MAX): string[] {
    const clean = query.trim().replace(/\s+/g, " ");
    if (clean === "") return [...list];
    const key = clean.toLocaleLowerCase();
    return [clean, ...list.filter((item) => item.toLocaleLowerCase() !== key)].slice(0, max);
}

/** Parse the stored value defensively: anything but an array of strings becomes an empty list. */
export function parseRecentSearches(raw: string | null): string[] {
    if (!raw) return [];
    try {
        const value: unknown = JSON.parse(raw);
        if (!Array.isArray(value)) return [];
        return value
            .filter((item): item is string => typeof item === "string" && item.trim() !== "")
            .slice(0, RECENT_SEARCHES_MAX);
    } catch {
        return [];
    }
}
