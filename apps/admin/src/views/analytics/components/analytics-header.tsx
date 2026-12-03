"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";

import { PageHeader } from "#/components/PageHeader";
import { formatRelativeTime } from "#/lib/format";

import { useAnalyticsShell } from "./analytics-shell";
import { reportChrome } from "./report-chrome";
import { AnalyticsReportTabs } from "./report-tabs";

/**
 * The analytics section's title row and report tabs (spec §6.11.5), rendered once by the section
 * layout so a tab switch never remounts or skeletons them. The title is the shown report's name —
 * the clicked tab's at once, before its route lands. The subtitle is that report's description
 * (if any) and its cache freshness ("updated X ago", which the report page hands up from its
 * `generated_at`) as a quiet meta line; the one refresh control lives in the toolbar. The freshness
 * line is always rendered (a blank placeholder until the report lands), so the row never shifts.
 * A snapshot report with no cache window (Stock) and the map have no freshness line.
 */
export function AnalyticsHeader() {
    const locale = useLocale() as Locale;
    const t = useTranslations("Analytics");
    const { shownId, freshness } = useAnalyticsShell();
    const chrome = reportChrome(shownId);
    const subtitle = chrome.subtitle === undefined ? undefined : t(chrome.subtitle);
    const updated =
        freshness !== null && freshness.reportId === shownId
            ? t("updated", { when: formatRelativeTime(freshness.at, locale) })
            : null;
    return (
        <div className="flex flex-col gap-3">
            <PageHeader
                title={t(`reports.${shownId}` as "reports.overview")}
                subtitle={
                    chrome.freshness ? (
                        <span className="flex flex-wrap items-center gap-x-2">
                            {subtitle}
                            {subtitle !== undefined && updated !== null ? <span aria-hidden="true">·</span> : null}
                            <span className="text-meta tabular-nums">{updated ?? " "}</span>
                        </span>
                    ) : (
                        subtitle
                    )
                }
            />
            <AnalyticsReportTabs />
        </div>
    );
}
