/** Numbered pagination (`ui/pager.tsx` with `numbers`): which page slots to draw. */

/** One slot of a numbered pager: a page number or a gap («…»). */
export type PagerItem = { kind: "page"; page: number } | { kind: "gap"; key: string };

/**
 * The numbered pager's slots: the first and last pages, the current one and its neighbours, and a
 * gap wherever pages are skipped. A gap that would hide a single page shows that page instead, so
 * «۱ … ۳» never happens.
 */
export function pagerItems(page: number, lastPage: number): PagerItem[] {
    if (lastPage <= 1) return [];
    const current = Math.min(Math.max(page, 1), lastPage);
    const wanted = new Set([1, lastPage, current - 1, current, current + 1]);
    const pages = [...wanted].filter((n) => n >= 1 && n <= lastPage).toSorted((a, b) => a - b);
    const items: PagerItem[] = [];
    let previous = 0;
    for (const n of pages) {
        if (n - previous === 2) items.push({ kind: "page", page: n - 1 });
        else if (n - previous > 2) items.push({ kind: "gap", key: `gap-${previous}` });
        items.push({ kind: "page", page: n });
        previous = n;
    }
    return items;
}
