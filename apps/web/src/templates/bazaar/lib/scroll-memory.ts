/**
 * Pure rules behind the bazaar's back/forward scroll restoration (`use-native-feel.ts`, tested in
 * `touch.test.ts`). Positions are remembered per URL (path, query and hash: an in-page jump is its
 * own history entry, so Back returns to where the jump started), capped so a long session can't
 * grow the store without bound.
 */

/** How many URLs keep a remembered position (oldest dropped first). */
export const SCROLL_MEMORY_LIMIT = 60;

/** The memory key of a URL: its path, query and hash. */
export function scrollKey(url: { pathname: string; search: string; hash?: string }): string {
    return `${url.pathname}${url.search}${url.hash ?? ""}`;
}

/** `entries` with `key` set to `y` (moved to the newest end), trimmed to `limit`. Pure. */
export function rememberScroll(
    entries: ReadonlyArray<readonly [string, number]>,
    key: string,
    y: number,
    limit: number = SCROLL_MEMORY_LIMIT,
): Array<[string, number]> {
    const next: Array<[string, number]> = entries.filter(([k]) => k !== key).map(([k, v]) => [k, v]);
    next.push([key, Math.max(0, Math.round(y))]);
    return next.length > limit ? next.slice(next.length - limit) : next;
}

/** Parses a stored memory (sessionStorage JSON); anything malformed reads as empty. Pure. */
export function parseScrollMemory(raw: string | null): Array<[string, number]> {
    if (!raw) return [];
    try {
        const value: unknown = JSON.parse(raw);
        if (!Array.isArray(value)) return [];
        return value.filter(
            (entry): entry is [string, number] =>
                Array.isArray(entry) && typeof entry[0] === "string" && typeof entry[1] === "number" && Number.isFinite(entry[1]),
        );
    } catch {
        return [];
    }
}

/**
 * What the restorer does on a frame: `scroll` when the page is tall enough to reach `target` (or
 * already there: `done`), `wait` while content is still growing toward it. Pure.
 */
export function restoreStep(target: number, current: number, maxScroll: number): "done" | "scroll" | "wait" {
    if (Math.abs(current - target) <= 1) return "done";
    return maxScroll + 1 >= target ? "scroll" : "wait";
}
