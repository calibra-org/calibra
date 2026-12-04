"use client";

import { type InfiniteData, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useLocale } from "next-intl";

import type { CardProduct } from "./card-product";
import { keys } from "./keys";

/** One page as `GET /api/products` returns it. */
export interface ProductPage {
    data: CardProduct[];
    meta: { page: number; limit: number; total: number; lastPage: number; ranked_by?: "sales" | "engagement" };
}

async function fetchPage(
    query: Readonly<Record<string, string>>,
    locale: string,
    page: number,
    signal: AbortSignal,
    limit?: number,
) {
    const params = new URLSearchParams({ ...query, locale, page: String(page) });
    if (limit !== undefined) params.set("limit", String(limit));
    const res = await fetch(`/api/products?${params.toString()}`, { signal });
    if (!res.ok) throw new Error(`products ${res.status}`);
    return (await res.json()) as ProductPage;
}

/**
 * An infinite product listing that continues a server-rendered first page. `query` is the listing's
 * URL params (exactly what the page URL carries; `page` comes from `initial`), `initial` is the page
 * the server rendered — the list is cached per start page. Later pages load through `GET /api/products` as the shopper scrolls — call
 * `fetchNextPage()` from an IntersectionObserver sentinel. Changing `query` (a filter) starts a new
 * list from the server's new first page.
 */
export function useInfiniteProducts(query: Readonly<Record<string, string>>, initial: ProductPage) {
    const locale = useLocale();
    const result = useInfiniteQuery<ProductPage, Error, InfiniteData<ProductPage, number>, readonly unknown[], number>({
        queryKey: keys.products.infinite(query, locale, initial.meta.page),
        queryFn: ({ pageParam, signal }) => fetchPage(query, locale, pageParam, signal),
        initialPageParam: initial.meta.page,
        initialData: { pages: [initial], pageParams: [initial.meta.page] },
        getNextPageParam: (last) => (last.meta.page < last.meta.lastPage ? last.meta.page + 1 : undefined),
        staleTime: 60_000,
    });
    const products = result.data?.pages.flatMap((page) => page.data) ?? initial.data;
    return {
        products,
        total: result.data?.pages[0]?.meta.total ?? initial.meta.total,
        hasNextPage: result.hasNextPage,
        fetchNextPage: result.fetchNextPage,
        isFetchingNextPage: result.isFetchingNextPage,
        isError: result.isError,
    };
}

/**
 * One small, lazily-loaded product list (a search panel's "best sellers", a mini rail opened on
 * demand). `query` is catalog URL params; nothing is fetched until `enabled`. `rankedBy` is what a
 * `sort=popularity` list's rank rests on (D11): only `sales` may be titled "best sellers".
 */
export function useProductList(
    query: Readonly<Record<string, string>>,
    options: { limit: number; enabled?: boolean },
): { products: CardProduct[]; isLoading: boolean; rankedBy: "sales" | "engagement" } {
    const locale = useLocale();
    const { data, isLoading } = useQuery<{ products: CardProduct[]; rankedBy: "sales" | "engagement" }>({
        queryKey: [...keys.products.list(query, locale), "limit", options.limit],
        queryFn: async ({ signal }) => {
            const page = await fetchPage(query, locale, 1, signal, options.limit);
            return { products: page.data, rankedBy: page.meta.ranked_by === "sales" ? "sales" : "engagement" };
        },
        enabled: options.enabled ?? true,
        staleTime: 5 * 60_000,
    });
    return { products: data?.products ?? [], isLoading, rankedBy: data?.rankedBy ?? "engagement" };
}

/**
 * How many products a draft filter set would return — the "show N results" count in the mobile
 * filter sheet. One `limit=1` probe per (debounced) draft; `null` while unknown.
 */
export function useProductTotal(query: Readonly<Record<string, string>>, enabled = true): number | null {
    const locale = useLocale();
    const { data } = useQuery<number>({
        queryKey: keys.products.total(query, locale),
        queryFn: async ({ signal }) => (await fetchPage(query, locale, 1, signal, 1)).meta.total,
        enabled,
        staleTime: 60_000,
    });
    return data ?? null;
}
