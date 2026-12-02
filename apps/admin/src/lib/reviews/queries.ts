"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useQuery } from "@tanstack/react-query";
import { useLocale } from "next-intl";
import { useCallback } from "react";

import type { ProductLookupEntry } from "#/lib/adapters/reviews";
import { apiGet } from "#/lib/queries/api-client";
import { useListQuery } from "#/lib/queries/list-query";
import { type ReviewListEnvelope, selectReviewsPage } from "#/lib/reviews/select-page";
import { type TableViewQuery, tableViewQueryToSdkQuery } from "#/lib/table-view";
import type { AdminReview, Paginated, ReviewStatus } from "#/lib/types";

interface ProductRowEnvelope {
    data: {
        id: number;
        name: string;
        slug: string;
        featured_image_url?: string | null;
        translations?: { locale: string; name?: string; slug?: string }[];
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
 * - sort — applied client-side because columns like `reviewer` / `product` are derived from a
 *   client lookup the server can't ORDER BY. `query.sort` is read here but NOT sent.
 */
export interface ReviewsListParams {
    query?: TableViewQuery;
    search?: string;
    tab?: ReviewStatus | "any";
}

/**
 * Lightweight product lookup so columns can render the product title instead of `#42`. Pulls
 * up to 500 products (the endpoint's `maxLimit`) through the cached query — enough for the demo
 * dataset; production needs a per-id batch endpoint.
 *
 * TODO(api): once `/admin/reviews` includes product `name` / `slug` in the response payload, the
 * lookup query becomes dead weight and can be deleted.
 */
export function useReviewProductLookup() {
    const locale = useLocale() as Locale;
    return useQuery({
        queryKey: ["admin", "reviews", "product-lookup", { locale }],
        queryFn: async (): Promise<Map<number, ProductLookupEntry>> => {
            const payload = await apiGet<ProductRowEnvelope>("products", { locale, query: { limit: 500 } });
            const out = new Map<number, ProductLookupEntry>();
            for (const row of payload.data) {
                const fa = row.translations?.find((t) => t.locale === "fa") ??
                    row.translations?.[0] ?? { name: row.name, slug: row.slug };
                const en = row.translations?.find((t) => t.locale === "en") ?? fa;
                out.set(row.id, {
                    name: { fa: fa?.name ?? row.name, en: en?.name ?? row.name },
                    slug: { fa: fa?.slug ?? row.slug, en: en?.slug ?? row.slug },
                    image: row.featured_image_url ?? null,
                });
            }
            return out;
        },
        staleTime: 5 * 60 * 1000,
    });
}

/**
 * Paginated admin reviews list. Status (`pending`/`approved`/`spam`/`trash`) is filtered
 * server-side via `query.filter[]=status:eq:…`; only free-text search and sort are client-side
 * (computed columns the server can't ORDER BY) — see {@link ReviewsListParams}.
 */
export function useReviewsList(params: ReviewsListParams = {}) {
    const locale = useLocale() as Locale;
    const query: TableViewQuery = params.query ?? { page: 1, limit: 20, filter: [], filterOr: [], sort: [] };
    const { data: productLookup } = useReviewProductLookup();

    /** Send filter[] + page + limit only — sort stays client-side (computed columns) and reviews
     *  has no extras to carry search/tab. */
    const sdkQuery = tableViewQueryToSdkQuery({ ...query, sort: [] });
    const sortSpec = sortSpecFromQuery(query);

    /** Stable across renders: TanStack re-runs `select` whenever its identity changes, which an
     *  inline arrow did on every parent render (each resize move, row selection). */
    const select = useCallback(
        (payload: ReviewListEnvelope) =>
            selectReviewsPage(payload, {
                products: productLookup,
                tab: params.tab,
                search: params.search,
                sortSpec,
                page: query.page,
                limit: query.limit,
            }),
        [productLookup, params.tab, params.search, sortSpec, query.page, query.limit],
    );

    return useListQuery<ReviewListEnvelope, Error, Paginated<AdminReview>>({
        queryKey: [
            "admin",
            "reviews",
            "list",
            {
                locale,
                sdkQuery,
                sortSpec,
                tab: params.tab,
                search: params.search ?? "",
            },
        ],
        queryFn: () => apiGet<ReviewListEnvelope>("reviews", { locale, query: sdkQuery }),
        select,
    });
}

/** Collapse the TableView sort array into the legacy `-field` / `field` spec the client sorter reads. */
function sortSpecFromQuery(query: TableViewQuery): string | undefined {
    const first = query.sort[0];
    if (first === undefined) return undefined;
    return first.dir === "desc" ? `-${first.field}` : first.field;
}

/**
 * Per-status row counts powering the WP-style status tabs. Each call lands on a cached
 * `?limit=1` request so flipping tabs reuses the count without a refetch. Every bucket — including
 * `spam` and `trash` — is a real server status query.
 */
export function useReviewCountsByStatus() {
    const locale = useLocale() as Locale;
    return useQuery({
        queryKey: ["admin", "review-counts", { locale }],
        queryFn: async (): Promise<Partial<Record<"any" | ReviewStatus, number>>> => {
            const fetchTotal = async (statusFilter?: string): Promise<number | undefined> => {
                try {
                    const payload = await apiGet<ReviewListEnvelope>("reviews", {
                        locale,
                        query: {
                            limit: 1,
                            ...(statusFilter !== undefined ? { "filter[]": statusFilter } : {}),
                        },
                    });
                    return payload.meta?.total ?? payload.data?.length ?? 0;
                } catch {
                    return undefined;
                }
            };
            /** "All" follows the WordPress rule and excludes trash; the rest are exact statuses. */
            const [any, pending, approved, spam, trash] = await Promise.all([
                fetchTotal("status:neq:trash"),
                fetchTotal("status:eq:pending"),
                fetchTotal("status:eq:approved"),
                fetchTotal("status:eq:spam"),
                fetchTotal("status:eq:trash"),
            ]);
            return { any, pending, approved, spam, trash };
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
