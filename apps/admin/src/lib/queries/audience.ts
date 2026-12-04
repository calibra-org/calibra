"use client";

import type { AdminSchemas } from "@raayti/sdk";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale } from "next-intl";

import type { ReportWindow } from "#/lib/queries/analytics";
import { apiGet } from "#/lib/queries/api-client";
import { freshParam } from "#/lib/queries/fresh-refetch";
import { useListQuery } from "#/lib/queries/list-query";

/**
 * Analytics → Audience hooks. Keyed under `["analytics", …]` like every report, so the shared
 * toolbar's refresh and the chrome's window-switch dimming cover them; all calls go through the
 * same-origin admin proxy.
 */

type S = AdminSchemas["schemas"];
export type AudienceReport = S["AudienceReport"];
export type AudienceTotals = S["AudienceTotals"];
export type AudienceBreakdownRow = S["AudienceBreakdownRow"];
export type AudienceSegmentRow = S["AudienceSegmentRow"];
export type AudienceIntervalPoint = S["AudienceIntervalPoint"];
export type AudienceSourceRow = S["AudienceSourceRow"];
export type AudiencePageRow = S["AudiencePageRow"];
export type PaginationMeta = S["PaginationMeta"];
export type AudienceVitalsReport = S["AudienceVitalsReport"];
export type VitalCell = S["VitalCell"];
export type VitalSummary = S["VitalSummary"];
export type VitalGroupRow = S["VitalGroupRow"];
export type VitalPageRow = S["VitalPageRow"];
export type VitalIntervalPoint = S["VitalIntervalPoint"];
export type VitalThreshold = S["VitalThreshold"];

export interface AudienceTable<T> {
    data: T[];
    meta: PaginationMeta;
}

export type AudienceSort = "sessions" | "orders" | "conversion_rate" | "pageviews";

export interface AudienceTableParams {
    page?: number;
    limit?: number;
    orderBy?: AudienceSort;
    orderDir?: "asc" | "desc";
}

/** The whole Audience report for a window (with the toolbar's comparison window, when on). */
export function useAudienceReport(
    win: Pick<ReportWindow, "from" | "to" | "interval" | "calendar" | "compareFrom" | "compareTo">,
) {
    const locale = useLocale() as Locale;
    return useListQuery({
        queryKey: ["analytics", "audience", { locale, ...win }],
        queryFn: ({ queryKey }) =>
            apiGet<AudienceReport>("reports/audience", {
                locale,
                query: {
                    date_from: win.from,
                    date_to: win.to,
                    interval: win.interval,
                    calendar: win.calendar,
                    compare_from: win.compareFrom,
                    compare_to: win.compareTo,
                    ...freshParam(queryKey),
                },
            }),
    });
}

function tableQuery(win: ReportWindow, params: AudienceTableParams) {
    return {
        date_from: win.from,
        date_to: win.to,
        page: params.page,
        limit: params.limit,
        order_by: params.orderBy,
        order_dir: params.orderDir,
    };
}

/** Traffic sources by name (Instagram, Torob, Google, …). */
export function useAudienceSources(win: ReportWindow, params: AudienceTableParams = {}) {
    const locale = useLocale() as Locale;
    return useListQuery({
        queryKey: ["analytics", "audience", "sources", { locale, from: win.from, to: win.to, ...params }],
        queryFn: ({ queryKey }) =>
            apiGet<AudienceTable<AudienceSourceRow>>("reports/audience/sources", {
                locale,
                query: { ...tableQuery(win, params), ...freshParam(queryKey) },
            }),
    });
}

/** Landing pages (`landing`) or every page viewed (`page`). */
export function useAudiencePages(win: ReportWindow, kind: "landing" | "page", params: AudienceTableParams = {}) {
    const locale = useLocale() as Locale;
    return useListQuery({
        queryKey: ["analytics", "audience", "pages", kind, { locale, from: win.from, to: win.to, ...params }],
        queryFn: ({ queryKey }) =>
            apiGet<AudienceTable<AudiencePageRow>>("reports/audience/pages", {
                locale,
                query: { ...tableQuery(win, params), kind, ...freshParam(queryKey) },
            }),
    });
}

/** The Audience report's Speed card: real-user Web Vitals for the window (p75, ratings, slices, worst pages, trend). */
export function useAudienceVitals(win: Pick<ReportWindow, "from" | "to">) {
    const locale = useLocale() as Locale;
    return useListQuery({
        queryKey: ["analytics", "audience", "vitals", { locale, from: win.from, to: win.to }],
        queryFn: ({ queryKey }) =>
            apiGet<AudienceVitalsReport>("reports/audience/vitals", {
                locale,
                query: { date_from: win.from, date_to: win.to, ...freshParam(queryKey) },
            }),
    });
}

export type RecommendationsReport = S["RecommendationsReport"];
export type RecsExperimentRead = S["RecsExperimentRead"];

/**
 * The Recommendations card (Deals for you, `docs/recommendations-reference.md`): the shop's impressions,
 * clicks, CTR and orders that involved a recommendation for the window, plus the gain measured across
 * all shops. Refreshed by the API's 15-minute recommendations rollup.
 */
export function useRecommendationsReport(win: Pick<ReportWindow, "from" | "to">) {
    const locale = useLocale() as Locale;
    return useListQuery({
        queryKey: ["analytics", "recommendations", { locale, from: win.from, to: win.to }],
        queryFn: ({ queryKey }) =>
            apiGet<RecommendationsReport>("reports/recommendations", {
                locale,
                query: { date_from: win.from, date_to: win.to, ...freshParam(queryKey) },
            }),
    });
}
