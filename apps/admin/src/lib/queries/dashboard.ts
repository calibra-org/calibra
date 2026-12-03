"use client";

import type { AdminSchemas } from "@raayti/sdk";
import type { Locale } from "@raayti/shared/i18n";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useLocale } from "next-intl";

import { type SdkAdminOrderListRow, toAdminOrderListRow } from "#/lib/adapters/orders";
import { apiGet } from "#/lib/queries/api-client";
import { useHydrationSafe } from "#/lib/queries/hydration-safe";
import type { AdminOrder } from "#/lib/types";

/**
 * Dashboard data. Two reads: the batched summary (`GET reports/dashboard`: KPIs, trend, status mix,
 * fulfilment metrics, top products, all computed in shop days on the API) and the five latest
 * orders from the orders list. Both live under the `["dashboard", …]` key, so the page's Refresh
 * invalidates them together.
 */

export type DashboardSummary = AdminSchemas["schemas"]["DashboardSummary"];
export type DashboardTopProduct = AdminSchemas["schemas"]["DashboardTopProduct"];

/**
 * The summary for a `days` window. Switching the window keeps the previous window's numbers on
 * screen (dimmed by the caller) until the new ones land, so nothing collapses to skeletons.
 */
export function useDashboardSummary(days: number) {
    const locale = useLocale() as Locale;
    return useHydrationSafe(
        useQuery<{ data: DashboardSummary }, Error, DashboardSummary>({
            queryKey: ["dashboard", "summary", { locale, days }],
            queryFn: ({ signal }) => apiGet<{ data: DashboardSummary }>("reports/dashboard", { locale, query: { days }, signal }),
            select: (payload) => payload.data,
            placeholderData: keepPreviousData,
            refetchInterval: 60_000,
        }),
    );
}

interface SdkPaginated<T> {
    data: T[];
}

/** The latest `limit` placed orders (newest first, drafts left out), for the "Recent orders" table. */
export function useRecentOrders(limit = 5) {
    const locale = useLocale() as Locale;
    return useHydrationSafe(
        useQuery<AdminOrder[]>({
            queryKey: ["dashboard", "recentOrders", { locale, limit }],
            queryFn: async ({ signal }) => {
                const payload = await apiGet<SdkPaginated<SdkAdminOrderListRow>>("orders", {
                    locale,
                    query: { limit, "sort[]": "created_at:desc", "filter[]": "status:neq:draft" },
                    signal,
                });
                return (payload.data ?? []).map(toAdminOrderListRow);
            },
            refetchInterval: 60_000,
        }),
    );
}
