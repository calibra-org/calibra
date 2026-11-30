"use client";

import { hashKey, type InfiniteData, type QueryClient, type QueryKey, useInfiniteQuery } from "@tanstack/react-query";
import { useMemo } from "react";

import type { Paginated } from "#/lib/types";

import { keepPreviousListData } from "./list-query";

/**
 * The largest page an admin list endpoint serves. Mirrors the API's `TABLE_VIEW_MAX_LIMIT` (the
 * `maximum` on every `limit` query param in the OpenAPI spec) — a bigger `limit` is a 422, never a
 * bigger page. {@link useInfiniteListQuery} clamps its page size to it.
 */
export const INFINITE_LIST_MAX_PAGE_SIZE = 100;

/** Query `meta` field that carries an infinite list's record scope (see {@link InfiniteListQueryOptions.scope}). */
const INFINITE_LIST_SCOPE_META = "listScope";

/** Arguments handed to {@link InfiniteListQueryOptions.fetchPage}. */
export interface InfiniteListPageRequest {
    page: number;
    limit: number;
    signal: AbortSignal;
}

export interface InfiniteListQueryOptions<TItem> {
    /**
     * The list's filter key — everything that selects *which* list (locale, search, type, month…),
     * never the page. A key change resets the list to page 1.
     */
    queryKey: QueryKey;
    /** Fixed page size. Clamped to {@link INFINITE_LIST_MAX_PAGE_SIZE}; it never grows. */
    pageSize: number;
    /** Fetch one page of the paginated envelope. */
    fetchPage: (request: InfiniteListPageRequest) => Promise<Paginated<TItem>>;
    /** Stable identity used to drop duplicates when an upload / delete shifts offsets between pages. */
    getId: (item: TItem) => string | number;
    /** Same semantics as `useListQuery`'s `scope`: previous items only carry over within one record. */
    scope?: unknown;
    staleTime?: number;
    /** Background poll interval (ms) for lists that also get live pushes; refetches every loaded page. */
    refetchInterval?: number;
    enabled?: boolean;
}

/**
 * `getNextPageParam` for a `Paginated<T>` envelope: the next page while `meta.page` is below
 * `meta.lastPage`, otherwise `undefined` (no next page). An empty page also stops, so a shrinking
 * list can never loop on blank pages.
 */
export function nextPageParam(last: Paginated<unknown>): number | undefined {
    if (last.data.length === 0) return undefined;
    return last.meta.page < last.meta.lastPage ? last.meta.page + 1 : undefined;
}

/**
 * Flatten loaded pages into one list in page order, keeping the first occurrence of each id. A row
 * uploaded or deleted between two page fetches shifts the server's offsets, so the same row can
 * legitimately arrive on page N and page N+1.
 */
export function flattenInfinitePages<TItem>(
    pages: ReadonlyArray<Paginated<TItem>>,
    getId: (item: TItem) => string | number,
): TItem[] {
    const seen = new Set<string | number>();
    const out: TItem[] = [];
    for (const page of pages) {
        for (const item of page.data) {
            const id = getId(item);
            if (seen.has(id)) continue;
            seen.add(id);
            out.push(item);
        }
    }
    return out;
}

/**
 * "Load more" lists: `useInfiniteQuery` over a `Paginated<T>` endpoint with a fixed page size.
 * Load more fetches page N+1 and appends it — it never re-requests page 1 with a bigger `limit`
 * (that re-downloads everything on every click and 422s once it passes the API cap).
 *
 * - A filter-key change starts again from page 1, keeping the previous list on screen
 *   (`isPlaceholderData`) until the new first page lands — the same no-flash rule as
 *   `useListQuery`.
 * - `items` is flattened and de-duplicated by `getId`; `total` comes from the newest page's meta.
 * - `isFetchingNextPage` is the load-more spinner; it is never set by a filter switch.
 */
export function useInfiniteListQuery<TItem>({
    queryKey,
    pageSize,
    fetchPage,
    getId,
    scope,
    staleTime,
    refetchInterval,
    enabled,
}: InfiniteListQueryOptions<TItem>) {
    const limit = Math.max(1, Math.min(pageSize, INFINITE_LIST_MAX_PAGE_SIZE));
    const scopeHash = scope === undefined ? undefined : hashKey([scope]);
    const query = useInfiniteQuery({
        queryKey: [...queryKey, { limit }],
        queryFn: ({ pageParam, signal }) => fetchPage({ page: pageParam, limit, signal }),
        initialPageParam: 1,
        getNextPageParam: nextPageParam,
        placeholderData: keepPreviousListData(scopeHash),
        meta: scopeHash === undefined ? undefined : { [INFINITE_LIST_SCOPE_META]: scopeHash },
        staleTime,
        refetchInterval,
        enabled,
    });

    const pages = query.data?.pages;
    const items = useMemo(() => (pages === undefined ? [] : flattenInfinitePages(pages, getId)), [pages, getId]);
    const total = pages === undefined || pages.length === 0 ? items.length : (pages.at(-1)?.meta.total ?? items.length);

    return {
        ...query,
        items,
        total,
        hasNextPage: query.hasNextPage,
        fetchNextPage: query.fetchNextPage,
        isFetchingNextPage: query.isFetchingNextPage,
    };
}

/**
 * Patch every cached infinite list under `queryKey` in place — the optimistic half of a
 * mutation (rename a row, drop a deleted one, prepend an upload). `update` receives each page's
 * items and returns the new items; `totalDelta` adjusts every page's `meta.total`. Returns the
 * snapshots so `onError` can restore them with {@link restoreInfiniteLists}.
 */
export function patchInfiniteLists<TItem>(
    queryClient: QueryClient,
    queryKey: QueryKey,
    update: (items: TItem[], pageIndex: number) => TItem[],
    totalDelta = 0,
): Array<[QueryKey, InfiniteData<Paginated<TItem>, number> | undefined]> {
    const snapshots = queryClient.getQueriesData<InfiniteData<Paginated<TItem>, number>>({ queryKey });
    for (const [key, snapshot] of snapshots) {
        if (snapshot === undefined) continue;
        queryClient.setQueryData<InfiniteData<Paginated<TItem>, number>>(key, {
            ...snapshot,
            pages: snapshot.pages.map((page, index) => ({
                data: update(page.data, index),
                meta: { ...page.meta, total: Math.max(0, page.meta.total + totalDelta) },
            })),
        });
    }
    return snapshots;
}

/** Put back the snapshots {@link patchInfiniteLists} returned. */
export function restoreInfiniteLists<TItem>(
    queryClient: QueryClient,
    snapshots: ReadonlyArray<[QueryKey, InfiniteData<Paginated<TItem>, number> | undefined]>,
): void {
    for (const [key, snapshot] of snapshots) queryClient.setQueryData(key, snapshot);
}
