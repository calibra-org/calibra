"use client";

import { type DefaultError, hashKey, type QueryKey, type QueryMeta, type UseQueryOptions, useQuery } from "@tanstack/react-query";

/** Query `meta` field that carries a list's record scope (see {@link ListQueryOptions.scope}). */
const LIST_SCOPE_META = "listScope";

/**
 * `placeholderData` for list / table queries: while the next key (tab, filter, sort, page, search)
 * loads, keep rendering the previous key's data so the rows, the pager and every count the
 * envelope carries (`meta.tab_counts`, totals) stay on screen instead of flashing back to a cold
 * loading state. The view reads `isPlaceholderData` to dim the stale rows.
 *
 * With a `scopeHash`, the carry-over only happens when the previous query was tagged with the same
 * scope — paging inside one record keeps the old page, switching records never shows the previous
 * record's rows.
 */
export function keepPreviousListData(scopeHash?: string) {
    return <T>(previousData: T | undefined, previousQuery?: { meta?: QueryMeta }): T | undefined => {
        if (scopeHash === undefined) return previousData;
        return previousQuery?.meta?.[LIST_SCOPE_META] === scopeHash ? previousData : undefined;
    };
}

export type ListQueryOptions<TQueryFnData, TError, TData, TQueryKey extends QueryKey> = Omit<
    UseQueryOptions<TQueryFnData, TError, TData, TQueryKey>,
    "placeholderData"
> & {
    /**
     * The record a list belongs to (a coupon id for its redemptions, a customer id for their
     * timeline). Previous data only carries over between keys with the same scope. Omit for
     * top-level lists, where any previous page is a fine placeholder.
     */
    scope?: unknown;
};

/**
 * `useQuery` for every list / table / leaderboard whose key changes with toolbar state. Bakes in
 * {@link keepPreviousListData} so a new list gets the no-flash behaviour by default. Not for
 * single-record queries keyed by id or for settings — showing the previous record there is wrong.
 */
export function useListQuery<
    TQueryFnData = unknown,
    TError = DefaultError,
    TData = TQueryFnData,
    TQueryKey extends QueryKey = QueryKey,
>({ scope, ...options }: ListQueryOptions<TQueryFnData, TError, TData, TQueryKey>) {
    const scopeHash = scope === undefined ? undefined : hashKey([scope]);
    return useQuery<TQueryFnData, TError, TData, TQueryKey>({
        ...options,
        meta: scopeHash === undefined ? options.meta : { ...options.meta, [LIST_SCOPE_META]: scopeHash },
        placeholderData: keepPreviousListData(scopeHash),
    });
}
