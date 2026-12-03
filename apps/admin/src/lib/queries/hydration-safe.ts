"use client";

import type { UseQueryResult } from "@tanstack/react-query";

import { useHydrated } from "#/lib/hooks/use-hydrated";

/**
 * For queries whose cache is persisted to IndexedDB (`PERSIST_ROOTS` in `QueryProvider`): until this
 * component has hydrated, report the query as pending with no data, exactly what the server rendered.
 *
 * `QueryProvider` restores the snapshot in an effect, which runs as soon as the shell hydrates. A page
 * behind a loading boundary hydrates later, so by then the cache already holds yesterday's numbers and
 * its first client render would differ from the server's loading state (a hydration mismatch that
 * makes React re-render the page). Right after hydration the real result shows, so the restored
 * snapshot still gives the optimistic first paint.
 */
export function useHydrationSafe<TData, TError>(query: UseQueryResult<TData, TError>): UseQueryResult<TData, TError> {
    const hydrated = useHydrated();
    if (hydrated) return query;
    return {
        ...query,
        data: undefined,
        error: null,
        status: "pending",
        isPending: true,
        isLoading: true,
        isSuccess: false,
        isError: false,
        isPlaceholderData: false,
        isFetched: false,
        isFetchedAfterMount: false,
        isRefetching: false,
        isRefetchError: false,
        isLoadingError: false,
        dataUpdatedAt: 0,
    } as UseQueryResult<TData, TError>;
}
