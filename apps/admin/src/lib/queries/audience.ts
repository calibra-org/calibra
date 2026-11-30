"use client";

import type { AdminSchemas } from "@calibra/sdk";
import type { Locale } from "@calibra/shared/i18n";
import { useQuery } from "@tanstack/react-query";
import { useLocale } from "next-intl";

import type { ReportWindow } from "#/lib/queries/analytics";
import { apiGet } from "#/lib/queries/api-client";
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
export function useAudienceReport(win: Pick<ReportWindow, "from" | "to" | "interval" | "compareFrom" | "compareTo">) {
    const locale = useLocale() as Locale;
    return useListQuery({
        queryKey: ["analytics", "audience", { locale, ...win }],
        queryFn: () =>
            apiGet<AudienceReport>("reports/audience", {
                locale,
                query: {
                    date_from: win.from,
                    date_to: win.to,
                    interval: win.interval,
                    compare_from: win.compareFrom,
                    compare_to: win.compareTo,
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

/**
 * The dashboard's Audience card: the last 30 Tehran days. Keyed under `["dashboard", …]` so the
 * dashboard's Refresh covers it; a single summary, so a plain query (no keep-previous list semantics).
 */
export function useAudienceSummary(days = 30) {
    const locale = useLocale() as Locale;
    const today = todayInTehran();
    const from = shiftDay(today, -(days - 1));
    return useQuery({
        queryKey: ["dashboard", "audience", { locale, from, to: today }],
        queryFn: () =>
            apiGet<AudienceReport>("reports/audience", {
                locale,
                query: { date_from: from, date_to: `${today}T23:59:59.999Z`, interval: "day" },
            }),
    });
}

/** Today's calendar day in Tehran (the shop calendar the report's days use), as `YYYY-MM-DD`. */
function todayInTehran(now: Date = new Date()): string {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tehran" }).format(now);
}

function shiftDay(day: string, delta: number): string {
    const date = new Date(`${day}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + delta);
    return date.toISOString().slice(0, 10);
}

/** Traffic sources by name (Instagram, Torob, Google, …). */
export function useAudienceSources(win: ReportWindow, params: AudienceTableParams = {}) {
    const locale = useLocale() as Locale;
    return useListQuery({
        queryKey: ["analytics", "audience", "sources", { locale, from: win.from, to: win.to, ...params }],
        queryFn: () =>
            apiGet<AudienceTable<AudienceSourceRow>>("reports/audience/sources", { locale, query: tableQuery(win, params) }),
    });
}

/** Landing pages (`landing`) or every page viewed (`page`). */
export function useAudiencePages(win: ReportWindow, kind: "landing" | "page", params: AudienceTableParams = {}) {
    const locale = useLocale() as Locale;
    return useListQuery({
        queryKey: ["analytics", "audience", "pages", kind, { locale, from: win.from, to: win.to, ...params }],
        queryFn: () =>
            apiGet<AudienceTable<AudiencePageRow>>("reports/audience/pages", {
                locale,
                query: { ...tableQuery(win, params), kind },
            }),
    });
}

/** The Audience report's Speed card: real-user Web Vitals for the window (p75, ratings, slices, worst pages, trend). */
export function useAudienceVitals(win: Pick<ReportWindow, "from" | "to">) {
    const locale = useLocale() as Locale;
    return useListQuery({
        queryKey: ["analytics", "audience", "vitals", { locale, from: win.from, to: win.to }],
        queryFn: () =>
            apiGet<AudienceVitalsReport>("reports/audience/vitals", {
                locale,
                query: { date_from: win.from, date_to: win.to },
            }),
    });
}
