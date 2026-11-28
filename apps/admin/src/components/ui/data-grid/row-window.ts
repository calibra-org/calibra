/**
 * Index arithmetic for the windowed table body (see `VirtualRowList` in `data-table.tsx`).
 */

/**
 * Adds `keep` to the rendered row indexes (kept sorted) when it is a real row outside the window,
 * so the focused row stays mounted — and keeps its focus — while the operator scrolls away from it.
 */
export function keepInRange(indexes: number[], keep: number, count: number): number[] {
    if (!Number.isInteger(keep) || keep < 0 || keep >= count || indexes.includes(keep)) return indexes;
    return [...indexes, keep].sort((a, b) => a - b);
}

/** The props {@link bodyRowPropsEqual} needs to know about; every other prop compares by identity. */
interface MemoRowProps {
    isExpanded: boolean;
    renderSubComponent?: unknown;
}

/**
 * Memo comparator for a body row: every prop by identity, except `renderSubComponent`, which only
 * the open row calls — so a page passing an inline renderer re-renders the open row, not all of
 * them. Its presence still counts, since it decides whether the row can expand at all.
 */
export function bodyRowPropsEqual<P extends MemoRowProps>(prev: P, next: P): boolean {
    const keys = Object.keys(next) as (keyof P)[];
    if (Object.keys(prev).length !== keys.length) return false;
    for (const key of keys) {
        if (key === "renderSubComponent") continue;
        if (!Object.is(prev[key], next[key])) return false;
    }
    if (next.isExpanded && prev.renderSubComponent !== next.renderSubComponent) return false;
    return (prev.renderSubComponent === undefined) === (next.renderSubComponent === undefined);
}
