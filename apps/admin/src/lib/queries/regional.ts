"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale } from "next-intl";

import { apiGet } from "#/lib/queries/api-client";
import { freshParam } from "#/lib/queries/fresh-refetch";
import { useHydrationSafe } from "#/lib/queries/hydration-safe";
import { useListQuery } from "#/lib/queries/list-query";
import type { AdminRegionalCountry, AdminRegionalProvinceDetail } from "#/lib/types";

/* ----------------------------- Wire types ------------------------------ */

interface SdkProvinceRow {
    region_id: number;
    code: string;
    name: { fa: string; en: string };
    orders_count: number;
    revenue_minor: string;
    customers_count: number;
}

interface SdkCountryEnvelope {
    data: SdkProvinceRow[];
    meta: {
        range: { from: string; to: string };
        totals: { orders_count: number; revenue_minor: string; customers_count: number };
        locale: string;
    };
}

interface SdkRegionalCounty {
    name: { fa: string; en: string | null };
    orders_count: number;
    revenue_minor: string;
    customers_count: number;
    matched: boolean;
}

interface SdkProvinceDetailEnvelope {
    data: {
        region_id: number;
        code: string;
        name: { fa: string; en: string };
        orders_count: number;
        revenue_minor: string;
        customers_count: number;
        top_products: Array<{
            product_id: number;
            name: string;
            sku: string | null;
            units: number;
            revenue_minor: string;
            image_url: string | null;
        }>;
        counties: SdkRegionalCounty[];
    };
    meta: {
        range: { from: string; to: string };
        locale: string;
    };
}

function adaptCountry(payload: SdkCountryEnvelope): AdminRegionalCountry {
    return {
        rows: payload.data.map((row) => ({
            regionId: row.region_id,
            code: row.code,
            name: row.name,
            ordersCount: row.orders_count,
            revenueMinor: Number(row.revenue_minor),
            customersCount: row.customers_count,
        })),
        totals: {
            ordersCount: payload.meta.totals.orders_count,
            revenueMinor: Number(payload.meta.totals.revenue_minor),
            customersCount: payload.meta.totals.customers_count,
        },
        range: payload.meta.range,
    };
}

function adaptProvince(payload: SdkProvinceDetailEnvelope): AdminRegionalProvinceDetail {
    return {
        regionId: payload.data.region_id,
        code: payload.data.code,
        name: payload.data.name,
        ordersCount: payload.data.orders_count,
        revenueMinor: Number(payload.data.revenue_minor),
        customersCount: payload.data.customers_count,
        topProducts: payload.data.top_products.map((p) => ({
            productId: p.product_id,
            name: p.name,
            sku: p.sku,
            units: p.units,
            revenueMinor: Number(p.revenue_minor),
            imageUrl: p.image_url,
        })),
        counties: payload.data.counties.map((c) => ({
            name: c.name,
            ordersCount: c.orders_count,
            revenueMinor: Number(c.revenue_minor),
            customersCount: c.customers_count,
            matched: c.matched,
        })),
        range: payload.meta.range,
    };
}

export interface RegionalFilters {
    /** ISO datetime (Gregorian UTC). Omit for the trailing-30-days server default. */
    from?: string;
    /** ISO datetime (Gregorian UTC). Omit for the trailing-30-days server default. */
    to?: string;
}

/**
 * Country-mode regional insights. Returns 31 rows + totals + range. Re-fetched whenever
 * `filters.from` / `filters.to` change, and invalidated alongside every other widget by the
 * dashboard's Refresh button (`["dashboard", "regional", …]`).
 *
 * The heatmap metric is deliberately NOT a filter: every row already carries all three counts and
 * the map recolours client-side, so a metric flip must not refetch (or blank the map behind a
 * skeleton). A date change keeps the previous window on screen until the new one lands.
 */
export function useRegionalProvinces(filters: RegionalFilters = {}) {
    const locale = useLocale() as Locale;
    return useHydrationSafe(
        useListQuery<SdkCountryEnvelope, Error, AdminRegionalCountry>({
            queryKey: ["dashboard", "regional", "provinces", { locale, ...filters }],
            queryFn: ({ queryKey }) =>
                apiGet<SdkCountryEnvelope>("insights/regional/provinces", {
                    locale,
                    query: { from: filters.from, to: filters.to, ...freshParam(queryKey) },
                }),
            select: adaptCountry,
            staleTime: 60_000,
        }),
    );
}

export interface RegionalProvinceFilters extends RegionalFilters {
    /** Number of top products to surface in the side panel (1..10; default 5). */
    topProducts?: number;
}

/**
 * Province-mode regional insights for a single `IR-NN` province. Lazy — only enabled when the
 * caller passes a non-null `code`, so the country view doesn't pay for a detail fetch. A date or
 * top-N change keeps the same province's previous detail on screen while refetching; a different
 * province never borrows another one's data.
 */
export function useRegionalProvinceDetail(code: string | null, filters: RegionalProvinceFilters = {}) {
    const locale = useLocale() as Locale;
    return useHydrationSafe(
        useListQuery<SdkProvinceDetailEnvelope, Error, AdminRegionalProvinceDetail>({
            queryKey: ["dashboard", "regional", "province", code, { locale, ...filters }],
            scope: code,
            queryFn: ({ queryKey }) =>
                apiGet<SdkProvinceDetailEnvelope>(`insights/regional/provinces/${code}`, {
                    locale,
                    query: {
                        from: filters.from,
                        to: filters.to,
                        top_products: filters.topProducts,
                        ...freshParam(queryKey),
                    },
                }),
            select: adaptProvince,
            staleTime: 60_000,
            enabled: code !== null && code.length > 0,
        }),
    );
}
