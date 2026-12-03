"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useQuery } from "@tanstack/react-query";
import { useLocale } from "next-intl";
import { useCallback } from "react";

import { type ProductLookupEntry, productLookupEntry, toAdminReview } from "#/lib/adapters/reviews";
import { apiGet } from "#/lib/queries/api-client";
import { useListQuery } from "#/lib/queries/list-query";
import { type ReviewListEnvelope, selectReviewsPage } from "#/lib/reviews/select-page";
import { type TableViewFilter, type TableViewQuery, tableViewQueryToSdkQuery } from "#/lib/table-view";
import type { AdminReview, Paginated, ReviewStatus } from "#/lib/types";

interface ProductSummaryEnvelope {
    data: {
        id: number;
        featured_image_url: string | null;
        translations: { locale: string; name: string; slug: string }[];
    }[];
}

/**
 * Inputs accepted by {@link useReviewsList}.
 *
 * **Load-bearing constraint:** the reviews controller declares NO extras (`compileStrict()` with an
 * empty extras map) — it accepts ONLY the TableView grammar. So everything server-bound rides in
 * `query` as `filter[]` (status / rating / product_id / verified); `page` / `limit` ride too. The
 * remaining knobs are CLIENT-only and never reach the wire (sending them would 422):
 *
 * - `search` — multi-column free-text the API has no equivalent for (post-filter).
 * - `tab` — only carries the "All excludes trash" rule (status itself is filtered server-side via
 *   `query.filter[]=status:eq:…`); on the "All"/`any` tab the client hides trashed rows.
 *
 * Sort is the server's (`sort[]` on `created_at` / `rating` / `likes_count`), so it orders the whole list,
 * not just the page on screen; no sort means the API's default, newest first.
 */
export interface ReviewsListParams {
    query?: TableViewQuery;
    search?: string;
    tab?: ReviewStatus | "any";
}

/**
 * Product names for the toolbar's product facet: up to 500 products (the endpoint's `maxLimit`) as
 * summary rows (`view=summary`: names, slugs, thumbnail), so the whole lookup is about the size of
 * one full list page. The list itself does not need it: every review row embeds its product.
 */
export function useReviewProductLookup() {
    const locale = useLocale() as Locale;
    return useQuery({
        queryKey: ["admin", "reviews", "product-lookup", { locale }],
        queryFn: async (): Promise<Map<number, ProductLookupEntry>> => {
            const payload = await apiGet<ProductSummaryEnvelope>("products", { locale, query: { limit: 500, view: "summary" } });
            return new Map(payload.data.map((row) => [row.id, productLookupEntry(row)]));
        },
        staleTime: 5 * 60 * 1000,
    });
}

/**
 * Paginated admin reviews list. Status (`pending`/`approved`/`spam`/`trash`) is filtered
 * server-side via `query.filter[]=status:eq:…`, and so is the sort; only free-text search and the
 * "All hides trash" rule are client-side — see {@link ReviewsListParams}.
 */
export function useReviewsList(params: ReviewsListParams = {}) {
    const locale = useLocale() as Locale;
    const query: TableViewQuery = params.query ?? { page: 1, limit: 20, filter: [], filterOr: [], sort: [] };

    /** Reviews has no extras to carry search / tab: those stay client-side. */
    const sdkQuery = tableViewQueryToSdkQuery(query);

    /** Stable across renders: TanStack re-runs `select` whenever its identity changes, which an
     *  inline arrow did on every parent render (each resize move, row selection). */
    const select = useCallback(
        (payload: ReviewListEnvelope) =>
            selectReviewsPage(payload, {
                tab: params.tab,
                search: params.search,
                page: query.page,
                limit: query.limit,
            }),
        [params.tab, params.search, query.page, query.limit],
    );

    return useListQuery<ReviewListEnvelope, Error, Paginated<AdminReview>>({
        queryKey: [
            "admin",
            "reviews",
            "list",
            {
                locale,
                sdkQuery,
                tab: params.tab,
                search: params.search ?? "",
            },
        ],
        queryFn: () => apiGet<ReviewListEnvelope>("reviews", { locale, query: sdkQuery }),
        select,
    });
}

/**
 * One review by id (`filter[]=id:eq:<id>`, trash included), for its detail sheet when the row is not
 * on the list page on screen (a link, a reload, another page of the list). `null` when it doesn't exist.
 */
export function useReview(id: number | null, initial?: AdminReview) {
    const locale = useLocale() as Locale;
    return useQuery<ReviewListEnvelope, Error, AdminReview | null>({
        queryKey: ["admin", "reviews", "one", id, { locale }],
        enabled: id !== null && initial === undefined,
        queryFn: () =>
            apiGet<ReviewListEnvelope>("reviews", {
                locale,
                query: tableViewQueryToSdkQuery({
                    page: 1,
                    limit: 1,
                    filter: [{ field: "id", op: "eq", value: id ?? 0 }],
                    filterOr: [],
                    sort: [],
                }),
            }),
        select: (payload) => {
            const row = payload.data?.[0];
            return row === undefined ? null : toAdminReview(row, {});
        },
    });
}

/**
 * Per-status row counts powering the WP-style status tabs, in one request (`GET /reviews/counts`,
 * one `GROUP BY`). "All" follows the WordPress rule and excludes trash.
 *
 * `filter` is the list's own filters minus the status tab (the API ignores a status entry anyway),
 * so a list scoped to one product (`product_id in [12]`) counts that product's reviews per tab, and
 * every tab's count is what the tab would show.
 */
export function useReviewCountsByStatus(filter: readonly TableViewFilter[] = []) {
    const locale = useLocale() as Locale;
    const scoped = filter.filter((f) => f.field !== "status");
    const sdkQuery = tableViewQueryToSdkQuery({ page: 1, limit: 20, filter: scoped, filterOr: [], sort: [] });
    return useQuery({
        queryKey: ["admin", "review-counts", { locale, sdkQuery }],
        queryFn: async (): Promise<Partial<Record<"any" | ReviewStatus, number>>> => {
            const payload = await apiGet<{ data: Record<"any" | ReviewStatus, number> }>("reviews/counts", {
                locale,
                query: sdkQuery,
            });
            return payload.data;
        },
        staleTime: 30 * 1000,
    });
}

/**
 * Reviews waiting for moderation, for the sidebar's count chip: one `?limit=1` request read from
 * `meta.total`. Its key sits under `["admin", "review-counts"]`, so every review mutation that
 * refreshes the status tabs refreshes this too.
 */
export function useReviewPendingCount(options: { staleTime?: number; refetchOnWindowFocus?: boolean } = {}) {
    const locale = useLocale() as Locale;
    return useQuery({
        queryKey: ["admin", "review-counts", "pending", { locale }],
        queryFn: async (): Promise<number> => {
            const payload = await apiGet<ReviewListEnvelope>("reviews", {
                locale,
                query: { limit: 1, "filter[]": "status:eq:pending" },
            });
            return payload.meta?.total ?? payload.data?.length ?? 0;
        },
        ...options,
    });
}

interface FacetOption {
    value: string;
    label: string;
    count?: number;
}

/**
 * Facet options for the toolbar. Ratings are derived from the enum; products are pulled from the
 * product lookup so the popover always has labels.
 */
export function useReviewFacets() {
    const { data: lookup, isPending } = useReviewProductLookup();
    return {
        ratings: [5, 4, 3, 2, 1].map<FacetOption>((rating) => ({ value: String(rating), label: `${rating}` })),
        products: Array.from(lookup?.entries() ?? []).map<FacetOption>(([id, entry]) => ({
            value: String(id),
            label: entry.name.fa.length > 0 ? entry.name.fa : `#${id}`,
        })),
        isPending,
    };
}
