/**
 * What this person has already looked at in one shop: the ids on the list when they last looked,
 * and the lowest of them. Ids alone are not enough (an old unread item can slide back onto a short
 * list), and a highest id alone is not either (a slow write can commit a lower id later).
 */
export interface SeenNews {
    floor: number;
    ids: number[];
}

/** One item of a live list, newest first. */
export interface NewsItem {
    id: number;
    /** It needs this person, and nobody has read it. */
    wanted: boolean;
    /** Nobody can act on it yet (an order still waiting for its online payment); it is news once they can. */
    waiting: boolean;
}

/** Far more than a page of the bell, and still a short string in storage. */
const REMEMBERED_MAX = 200;

/** The items that arrived since. With nothing remembered yet, none: an old backlog is not news. */
export function countNews(items: readonly NewsItem[], seen: SeenNews | null): number {
    if (seen === null) return 0;
    const known = new Set(seen.ids);
    return items.filter((item) => item.wanted && !item.waiting && item.id > seen.floor && !known.has(item.id)).length;
}

/**
 * Remember everything on the list as looked at, except what is still `waiting`. `full` says the list
 * was cut to a page, so anything below it is older.
 */
export function rememberNews(items: readonly NewsItem[], seen: SeenNews | null, full: boolean): SeenNews {
    const lowest = full && items.length > 0 ? Math.min(...items.map((item) => item.id)) - 1 : 0;
    const floor = Math.max(seen?.floor ?? 0, lowest);
    const ids = new Set(items.filter((item) => !item.waiting).map((item) => item.id));
    /** Another tab may have seen more than this one's copy of the list holds, so its ids are kept. */
    for (const id of seen?.ids ?? []) if (id > floor) ids.add(id);
    return { floor, ids: [...ids].sort((a, b) => b - a).slice(0, REMEMBERED_MAX) };
}

/** Read back what {@link rememberNews} stored; anything unexpected counts as nothing remembered. */
export function parseSeenNews(raw: string | null): SeenNews | null {
    if (raw === null) return null;
    try {
        const value = JSON.parse(raw) as Partial<SeenNews> | null;
        if (value === null || typeof value.floor !== "number" || !Array.isArray(value.ids)) return null;
        return { floor: value.floor, ids: value.ids.filter((id): id is number => typeof id === "number") };
    } catch {
        return null;
    }
}
