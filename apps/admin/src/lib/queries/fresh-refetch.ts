"use client";

import { type Query, type QueryClient, type QueryKey, hashKey } from "@tanstack/react-query";

/**
 * Report refreshes that bypass the API's report cache. A normal report fetch is answered from the
 * API's cache (1–5 minutes), so refetching alone brings back the same numbers; a refresh asks the
 * API for `?fresh=1`, which recomputes and replaces the cached entry (coalesced server-side to one
 * recompute per report every ten seconds).
 *
 * TanStack Query cannot pass arguments to a refetch, so {@link refetchFresh} marks the queries it
 * is about to refetch and each report's `queryFn` reads (and clears) its own mark through
 * {@link freshParam}. A later background refetch of the same key is a normal cached read again.
 */

const marked = new Set<string>();

/** `{ fresh: "1" }` when this fetch of `queryKey` was started by {@link refetchFresh}, else `{}`. */
export function freshParam(queryKey: QueryKey): { fresh?: "1" } {
    const hash = hashKey(queryKey);
    if (!marked.has(hash)) return {};
    marked.delete(hash);
    return { fresh: "1" };
}

/** Whether the refetch left any of the queries in error. */
export interface FreshRefetchResult {
    failed: boolean;
}

/**
 * Refetches the active queries `predicate` picks, asking the API for fresh numbers. Inactive
 * queries (other reports, other windows) are left alone. Resolves when every refetch has settled.
 */
export async function refetchFresh(client: QueryClient, predicate: (query: Query) => boolean): Promise<FreshRefetchResult> {
    const filters = { type: "active" as const, predicate };
    const queries = client.getQueryCache().findAll(filters);
    for (const query of queries) marked.add(query.queryHash);
    try {
        await client.refetchQueries(filters);
    } finally {
        for (const query of queries) marked.delete(query.queryHash);
    }
    return { failed: queries.some((query) => query.state.status === "error") };
}
