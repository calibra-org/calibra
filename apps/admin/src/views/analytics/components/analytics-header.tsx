"use client";

import { useTranslations } from "next-intl";

import { PageHeader } from "#/components/PageHeader";

import { useAnalyticsShell } from "./analytics-shell";
import { AnalyticsReportTabs } from "./report-tabs";

/**
 * The analytics section's title row and report tabs (spec §6.11.5), rendered once by the section
 * layout so a tab switch never remounts or skeletons them. The title is the shown report's name —
 * the clicked tab's at once, before its route lands. The subtitle says what the report shows
 * (`Analytics.descriptions.<id>`); how fresh the numbers are sits beside the toolbar's refresh
 * button instead (`AnalyticsToolbar`), next to the control that changes it.
 */
export function AnalyticsHeader() {
    const t = useTranslations("Analytics");
    const { shownId } = useAnalyticsShell();
    return (
        <div className="flex flex-col gap-3">
            <PageHeader
                title={t(`reports.${shownId}` as "reports.overview")}
                subtitle={t(`descriptions.${shownId}` as "descriptions.overview")}
            />
            <AnalyticsReportTabs />
        </div>
    );
}
