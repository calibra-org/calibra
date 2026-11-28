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
