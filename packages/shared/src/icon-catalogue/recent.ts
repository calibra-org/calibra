/**
 * The icons this browser picked last, newest first, for a picker's «اخیراً استفاده‌شده» section,
 * one list per namespace (each host passes its own `recentKey`, e.g. `categories`). A per-browser
 * convenience in `localStorage`: every read and write is wrapped, so a private window or blocked
 * storage just means no recent section.
 */

/** Two grid rows. */
export const RECENT_ICONS_LIMIT = 16;

/** The storage key of one namespace's list. */
export function recentIconsKey(namespace: string): string {
    return `raayti.icon-picker.recent.${namespace}`;
}

/** `name` moved to the front, without duplicates, capped. */
export function pushRecentIcon(recent: readonly string[], name: string, limit = RECENT_ICONS_LIMIT): string[] {
    return [name, ...recent.filter((entry) => entry !== name)].slice(0, limit);
}

/** The stored list, keeping only names the catalogue still has. */
export function readRecentIcons(
    namespace: string,
    known: ReadonlySet<string>,
    storage: Pick<Storage, "getItem"> | null = safeStorage(),
): string[] {
    try {
        const raw: unknown = JSON.parse(storage?.getItem(recentIconsKey(namespace)) ?? "[]");
        if (!Array.isArray(raw)) return [];
        return raw.filter((entry): entry is string => typeof entry === "string" && known.has(entry)).slice(0, RECENT_ICONS_LIMIT);
    } catch {
        return [];
    }
}

export function rememberRecentIcon(
    namespace: string,
    name: string,
    known: ReadonlySet<string>,
    storage: Storage | null = safeStorage(),
): void {
    try {
        storage?.setItem(
            recentIconsKey(namespace),
            JSON.stringify(pushRecentIcon(readRecentIcons(namespace, known, storage), name)),
        );
    } catch {
        /** Storage full or blocked: the recent section is a nicety. */
    }
}

function safeStorage(): Storage | null {
    try {
        return typeof window === "undefined" ? null : window.localStorage;
    } catch {
        return null;
    }
}
