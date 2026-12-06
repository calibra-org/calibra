"use client";

import type { AdminSchemas } from "@raayti/sdk";
import type { Locale } from "@raayti/shared/i18n";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale } from "next-intl";

import type { ReportWindow } from "#/lib/queries/analytics";
import { apiGet, apiMutate } from "#/lib/queries/api-client";
import { freshParam } from "#/lib/queries/fresh-refetch";
import { useListQuery } from "#/lib/queries/list-query";
import { useShopSlug } from "#/lib/shop/shop-context";

/**
 * The merchant's recommendation controls and the Analytics → Recommendations page
 * (`docs/recommendations-reference.md`). Controls are settings-shaped (`["admin", "settings", …]`, never
 * a list query); report reads are `["analytics", …]` so the analytics toolbar's refresh and
 * window-switch dimming cover them. Everything goes through the same-origin admin proxy.
 */

type S = AdminSchemas["schemas"];
export type RecsMerchantSettings = S["RecsMerchantSettings"];
export type RecsExclusionsPatch = S["RecsMerchantSettingsUpdate"];
export type RecsProductSettings = S["RecsProductSettings"];
export type RecsCategoryCard = S["RecsCategoryCard"];
export type RecsExplain = S["RecsExplain"];
export type RecsExplainList = S["RecsExplainList"];
export type RecsExplainItem = S["RecsExplainItem"];
export type RecsWidgetsReport = S["RecsWidgetsReport"];
export type RecsWidgetRow = S["RecsWidgetRow"];
export type RecsMaturity = S["RecsMaturity"];
export type RecsTopProduct = S["RecsTopProduct"];
export type RecsTopProductsReport = S["RecsTopProductsReport"];
export type RecsSearchTermsReport = S["RecsSearchTermsReport"];
export type RecsSearchTerm = S["RecsSearchTerm"];
export type RecsPriceBand = S["RecsPriceBand"];

const SETTINGS_KEY = (locale: string) => ["admin", "settings", "recommendations", "exclusions", { locale }] as const;
const PRODUCT_KEY = (locale: string, id: number) => ["admin", "settings", "recommendations", "product", id, { locale }] as const;
const CATEGORIES_KEY = (locale: string) => ["admin", "settings", "recommendations", "categories", { locale }] as const;

/** The shop's exclusions (products, categories, brands never recommended). */
export function useRecsExclusions() {
    const locale = useLocale();
    return useQuery({
        queryKey: SETTINGS_KEY(locale),
        queryFn: ({ signal }) => apiGet<{ data: RecsMerchantSettings }>("recommendations/settings", { locale, signal }),
        select: (res) => res.data,
    });
}

/** Writes the exclusion lists sent (the API no-ops same values) and refreshes the cache. */
export function useUpdateRecsExclusions() {
    const locale = useLocale();
    const shop = useShopSlug();
    const qc = useQueryClient();
    return useMutation({
        mutationFn: (patch: RecsExclusionsPatch) =>
            apiMutate<{ data: RecsMerchantSettings; changed?: boolean }>("PATCH", "recommendations/settings", {
                shop,
                locale,
                body: patch,
            }),
        onSuccess: (res) => qc.setQueryData(SETTINGS_KEY(locale), { data: res.data }),
    });
}

/** One product's automatic-suggestions switch and picks (`null` id: a product not saved yet). */
export function useRecsProduct(id: number | null) {
    const locale = useLocale();
    return useQuery({
        queryKey: PRODUCT_KEY(locale, id ?? 0),
        queryFn: ({ signal }) => apiGet<{ data: RecsProductSettings }>(`recommendations/products/${id}`, { locale, signal }),
        select: (res) => res.data,
        enabled: id !== null,
    });
}

export function useUpdateRecsProduct(id: number) {
    const locale = useLocale();
    const shop = useShopSlug();
    const qc = useQueryClient();
    return useMutation({
        mutationFn: (automatic: boolean) =>
            apiMutate<{ data: RecsProductSettings }>("PATCH", `recommendations/products/${id}`, {
                shop,
                locale,
                body: { automatic },
            }),
        onSuccess: (res) => {
            qc.setQueryData(PRODUCT_KEY(locale, id), { data: res.data });
            void qc.invalidateQueries({ queryKey: ["admin", "settings", "recommendations", "explain", id] });
        },
    });
}

/** Every category with a card headline. */
export function useRecsCategoryCards() {
    const locale = useLocale();
    return useQuery({
        queryKey: CATEGORIES_KEY(locale),
        queryFn: ({ signal }) => apiGet<{ data: RecsCategoryCard[] }>("recommendations/categories", { locale, signal }),
        select: (res) => res.data,
    });
}

/** One category's card settings (an empty headline when none is set). */
export function useRecsCategoryCard(id: number | null) {
    const locale = useLocale();
    return useQuery({
        queryKey: ["admin", "settings", "recommendations", "category", id ?? 0, { locale }],
        queryFn: ({ signal }) => apiGet<{ data: RecsCategoryCard }>(`recommendations/categories/${id}`, { locale, signal }),
        select: (res) => res.data,
        enabled: id !== null,
    });
}

/** Writes one language of a category's headline (`""` clears it) and refreshes both reads. */
export function useUpdateRecsCategoryCard(id: number) {
    const locale = useLocale();
    const shop = useShopSlug();
    const qc = useQueryClient();
    return useMutation({
        mutationFn: (headline: Partial<Record<Locale, string | null>>) =>
            apiMutate<{ data: RecsCategoryCard }>("PATCH", `recommendations/categories/${id}`, {
                shop,
                locale,
                body: { headline },
            }),
        onSuccess: () => qc.invalidateQueries({ queryKey: ["admin", "settings", "recommendations"] }),
    });
}

/**
 * Writes a category's price band (`threshold` in Rial minor units, `null` = the category's median;
 * `enabled`). A same-value write changes nothing on the server.
 */
export function useUpdateRecsPriceBand(id: number) {
    const locale = useLocale();
    const shop = useShopSlug();
    const qc = useQueryClient();
    return useMutation({
        mutationFn: (band: Partial<RecsPriceBand>) =>
            apiMutate<{ data: RecsCategoryCard }>("PATCH", `recommendations/categories/${id}`, {
                shop,
                locale,
                body: { price_band: band },
            }),
        onSuccess: () => qc.invalidateQueries({ queryKey: ["admin", "settings", "recommendations"] }),
    });
}

/** The explain view of one product: never cached for long, it is a debugging tool. */
export function useRecsExplain(id: number | null) {
    const locale = useLocale();
    return useQuery({
        queryKey: ["admin", "settings", "recommendations", "explain", id ?? 0, { locale }],
        queryFn: ({ signal }) => apiGet<{ data: RecsExplain }>(`recommendations/explain/${id}`, { locale, signal }),
        select: (res) => res.data,
        enabled: id !== null,
        staleTime: 0,
    });
}

/** Analytics → Recommendations: every widget's numbers, the daily series and the data maturity. */
export function useRecsWidgetsReport(win: Pick<ReportWindow, "from" | "to">) {
    const locale = useLocale() as Locale;
    return useListQuery({
        queryKey: ["analytics", "recommendations", "widgets", { locale, from: win.from, to: win.to }],
        queryFn: ({ queryKey }) =>
            apiGet<RecsWidgetsReport>("reports/recommendations/widgets", {
                locale,
                query: { date_from: win.from, date_to: win.to, ...freshParam(queryKey) },
            }),
    });
}

/** Analytics → Recommendations: the shop's most searched terms and how often they found nothing. */
export function useRecsSearchTerms(win: Pick<ReportWindow, "from" | "to">) {
    const locale = useLocale() as Locale;
    return useListQuery({
        queryKey: ["analytics", "recommendations", "search-terms", { locale, from: win.from, to: win.to }],
        queryFn: ({ queryKey }) =>
            apiGet<RecsSearchTermsReport>("reports/recommendations/search-terms", {
                locale,
                query: { date_from: win.from, date_to: win.to, ...freshParam(queryKey) },
            }),
    });
}

/** Analytics → Recommendations: the most clicked recommended products. */
export function useRecsTopProducts(win: Pick<ReportWindow, "from" | "to">) {
    const locale = useLocale() as Locale;
    return useListQuery({
        queryKey: ["analytics", "recommendations", "products", { locale, from: win.from, to: win.to }],
        queryFn: ({ queryKey }) =>
            apiGet<RecsTopProductsReport>("reports/recommendations/products", {
                locale,
                query: { date_from: win.from, date_to: win.to, ...freshParam(queryKey) },
            }),
    });
}
