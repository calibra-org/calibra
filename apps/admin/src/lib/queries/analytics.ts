"use client";

import type { AdminSchemas } from "@raayti/sdk";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale } from "next-intl";

import { apiGet } from "#/lib/queries/api-client";
import { freshParam } from "#/lib/queries/fresh-refetch";
import { useListQuery } from "#/lib/queries/list-query";

/**
 * Analytics report hooks. Each report widget owns a `useQuery` keyed on the shared toolbar window
 * (`from` / `to` / `interval` / `compare`) so React Query dedupes every widget on a page that asks
 * for the same window, and switching reports reuses warm caches. All calls go through the
 * same-origin proxy (`apiGet`) — never the SDK from the browser.
 */

type S = AdminSchemas["schemas"];
export type ReportSalesStats = S["ReportSalesStats"];
export type ReportSalesTotals = S["ReportSalesTotals"];
export type ReportCouponsStats = S["ReportCouponsStats"];
export type RevenueReportRow = S["RevenueReportRow"];
export type OrdersReportRow = S["OrdersReportRow"];
export type ProductsReportRow = S["ProductsReportRow"];
export type CategoriesReportRow = S["CategoriesReportRow"];
export type CouponsReportRow = S["CouponsReportRow"];
export type TaxesReportRow = S["TaxesReportRow"];
export type StockReportRow = S["StockReportRow"];
export type StockReportCounts = S["StockReportCounts"];
export type TopCategory = S["TopCategory"];
export type TopProduct = S["TopProduct"];
export type PaginationMeta = S["PaginationMeta"];

export type ReportPeriod = S["ReportPeriod"];

/**
 * A report window: inclusive shop days (Gregorian `YYYY-MM-DD`, read by the API in Tehran time),
 * the chart's bucket unit, the calendar its months follow, and the optional comparison days.
 */
export interface ReportWindow {
    from: string;
    to: string;
    interval?: "day" | "week" | "month";
    calendar?: "jalali" | "gregorian";
    compareFrom?: string;
    compareTo?: string;
}

function statsQuery(win: ReportWindow): Record<string, string | undefined> {
    return {
        date_from: win.from,
        date_to: win.to,
        interval: win.interval,
        calendar: win.calendar,
        compare_from: win.compareFrom,
        compare_to: win.compareTo,
    };
}

export function useSalesStats(win: ReportWindow) {
    const locale = useLocale() as Locale;
    return useListQuery({
        queryKey: ["analytics", "sales-stats", { locale, ...win }],
        queryFn: ({ queryKey }) =>
            apiGet<ReportSalesStats>("reports/sales-stats", { locale, query: { ...statsQuery(win), ...freshParam(queryKey) } }),
    });
}

export function useCouponsStats(win: ReportWindow) {
    const locale = useLocale() as Locale;
    return useListQuery({
        queryKey: ["analytics", "coupons-stats", { locale, ...win }],
        queryFn: ({ queryKey }) =>
            apiGet<ReportCouponsStats>("reports/coupons-stats", {
                locale,
                query: { ...statsQuery(win), ...freshParam(queryKey) },
            }),
    });
}

export interface TableParams {
    page?: number;
    limit?: number;
    orderBy?: string;
    orderDir?: "asc" | "desc";
    q?: string;
    categoryId?: number;
}

export interface ReportTableEnvelope<T> {
    data: T[];
    meta: PaginationMeta;
    totals?: ReportSalesTotals;
    counts?: StockReportCounts;
}

function useReportTable<T>(report: string, win: ReportWindow, params: TableParams) {
    const locale = useLocale() as Locale;
    return useListQuery({
        queryKey: [
            "analytics",
            report,
            "table",
            { locale, from: win.from, to: win.to, interval: win.interval, calendar: win.calendar, ...params },
        ],
        queryFn: ({ queryKey }) =>
            apiGet<ReportTableEnvelope<T>>(`reports/${report}`, {
                locale,
                query: {
                    date_from: win.from,
                    date_to: win.to,
                    interval: win.interval,
                    calendar: win.calendar,
                    page: params.page,
                    limit: params.limit,
                    order_by: params.orderBy,
                    order_dir: params.orderDir,
                    q: params.q,
                    category_id: params.categoryId,
                    ...freshParam(queryKey),
                },
            }),
    });
}

export const useRevenueTable = (win: ReportWindow, params: TableParams = {}) =>
    useReportTable<RevenueReportRow>("revenue", win, params);
export const useOrdersReportTable = (win: ReportWindow, params: TableParams = {}) =>
    useReportTable<OrdersReportRow>("orders", win, params);
export const useProductsReportTable = (win: ReportWindow, params: TableParams = {}) =>
    useReportTable<ProductsReportRow>("products", win, params);
export const useCategoriesReportTable = (win: ReportWindow, params: TableParams = {}) =>
    useReportTable<CategoriesReportRow>("categories", win, params);
export const useCouponsReportTable = (win: ReportWindow, params: TableParams = {}) =>
    useReportTable<CouponsReportRow>("coupons", win, params);
export const useTaxesReportTable = (win: ReportWindow, params: TableParams = {}) =>
    useReportTable<TaxesReportRow>("taxes", win, params);

export interface StockParams {
    status?: "all" | "instock" | "outofstock" | "onbackorder" | "lowstock";
    q?: string;
    page?: number;
    limit?: number;
    orderBy?: "name" | "stock" | "status";
    orderDir?: "asc" | "desc";
}

export function useStockReport(params: StockParams = {}) {
    const locale = useLocale() as Locale;
    return useListQuery({
        queryKey: ["analytics", "stock", "table", { locale, ...params }],
        queryFn: ({ queryKey }) =>
            apiGet<ReportTableEnvelope<StockReportRow>>("reports/stock", {
                locale,
                query: {
                    status: params.status,
                    q: params.q,
                    page: params.page,
                    limit: params.limit,
                    order_by: params.orderBy,
                    order_dir: params.orderDir,
                    ...freshParam(queryKey),
                },
            }),
    });
}

interface LeaderboardResponse<T> {
    data: T[];
    range: { start_date: string; end_date: string; days: number };
}

/** The Overview's top products over the report window. */
export function useTopProductsLeaderboard(win: Pick<ReportWindow, "from" | "to">, limit = 5) {
    const locale = useLocale() as Locale;
    return useListQuery({
        queryKey: ["analytics", "top-products", { locale, from: win.from, to: win.to, limit }],
        queryFn: ({ queryKey }) =>
            apiGet<LeaderboardResponse<TopProduct>>("reports/top-products", {
                locale,
                query: { date_from: win.from, date_to: win.to, limit, ...freshParam(queryKey) },
            }),
    });
}

/** The Overview's top categories over the report window. */
export function useTopCategoriesLeaderboard(win: Pick<ReportWindow, "from" | "to">, limit = 5) {
    const locale = useLocale() as Locale;
    return useListQuery({
        queryKey: ["analytics", "top-categories", { locale, from: win.from, to: win.to, limit }],
        queryFn: ({ queryKey }) =>
            apiGet<LeaderboardResponse<TopCategory>>("reports/top-categories", {
                locale,
                query: { date_from: win.from, date_to: win.to, limit, ...freshParam(queryKey) },
            }),
    });
}
