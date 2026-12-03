import { useCallback, useMemo } from "react";

import type { SortState } from "#/components/ui/data-grid/types";

import DEFAULT_SORTS from "./default-sorts.json";
import type { TableViewSort } from "./types";

/**
 * The order each admin list shows when its URL names no sort, keyed by the API list it reads
 * (`admin/<table view file>`, or `reports/<report>`). The JSON is the admin's copy of the API's
 * `defaultSort`: the API answers a request without `sort[]` in this order, and the grid draws the
 * same column as sorted from the first paint. `tests/unit/table_view/admin_default_sorts.spec.ts`
 * on the API fails when the two drift.
 */
export type ListSortKey = keyof typeof DEFAULT_SORTS;

export function defaultSortFor(key: ListSortKey): TableViewSort {
    return DEFAULT_SORTS[key] as TableViewSort;
}

/**
 * The sort a grid header shows: the URL's first sort entry, else the list's default (marked
 * `isDefault`). Never `undefined`, so the sorted column always carries its indicator.
 */
export function effectiveSort(sort: readonly TableViewSort[], key: ListSortKey): SortState {
    const first = sort[0];
    if (first !== undefined) return { id: first.field, direction: first.dir };
    const fallback = defaultSortFor(key);
    return { id: fallback.field, direction: fallback.dir, isDefault: true };
}

/**
 * What to write to the URL for a header's choice: nothing when it is the default (so the URL stays
 * clean and a later change of the default reaches everyone), else the single entry.
 */
export function sortToWire(next: SortState | undefined, key: ListSortKey): TableViewSort[] {
    if (next === undefined) return [];
    const fallback = defaultSortFor(key);
    if (next.id === fallback.field && next.direction === fallback.dir) return [];
    return [{ field: next.id, dir: next.direction }];
}

/**
 * Header sort state for a URL-backed list: `sort` always names a column (the default when the URL
 * is clean) and `setSort` writes through `writeSort` (`useTableView().setSort`).
 */
export function useListSort(
    querySort: TableViewSort[],
    writeSort: (sort: TableViewSort[]) => void,
    key: ListSortKey,
): { sort: SortState; setSort: (next: SortState | undefined) => void } {
    const sort = useMemo(() => effectiveSort(querySort, key), [querySort, key]);
    const setSort = useCallback((next: SortState | undefined) => writeSort(sortToWire(next, key)), [writeSort, key]);
    return { sort, setSort };
}
