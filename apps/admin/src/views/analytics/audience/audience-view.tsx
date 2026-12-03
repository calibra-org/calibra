"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import {
    DataGridCellCount,
    DataGridCellEntity,
    DataGridCellMoney,
    DataGridCellPercent,
    TypeCircle,
} from "#/components/ui/data-grid/cells";
import { EmptyState } from "#/components/ui/empty-state";
import { Tabs, TabsList, TabsTrigger } from "#/components/ui/tabs";
import { MousePointerClick, ShieldCheck, Smartphone, Target, UserCheck, Users } from "#/icons";
import { formatNumber, formatPercent } from "#/lib/format";
import {
    type AudiencePageRow,
    type AudienceSourceRow,
    type AudienceTotals,
    useAudiencePages,
    useAudienceReport,
    useAudienceSources,
} from "#/lib/queries/audience";

import { AnalyticsToolbarBar } from "../components/analytics-chrome";
import { AnalyticsHeader } from "../components/analytics-header";
import { downloadReportCsv } from "../components/export-csv";
import { type ReportStat, ReportStatCards } from "../components/report-stat-cards";
import { moneyHeader, ReportTableCard, SharePercentCell, type TableColumn } from "../components/report-table-card";
import { reportQueryError } from "../lib/report-query-error";
import { useAnalyticsParams } from "../lib/use-analytics-params";
import { reportResetKey, useReportPage } from "../lib/use-report-page";

import { BreakdownCard, DeviceSplitCard, DeviceTrendCard, SegmentsCard, translateKey, VisitorTypeCard } from "./audience-cards";
import { displayPath, pct, percentDelta, SOURCE_ICON } from "./audience-lib";
import { sourceIndicator } from "./source-indicator";
import { SpeedCard } from "./vitals-card";

/**
 * Analytics → Audience: who visits the shop. Hero KPI tiles, the device split (share bar + device
 * tiles) beside device share over time, guests vs members per device, new vs returning, the OS /
 * browser / screen / language / source breakdowns, the sources and pages tables (CSV export), then
 * the Speed card (real-user Web Vitals).
 * Every chart has a table view; colours follow the entity (see `audience-lib.ts`).
 */
export function AudienceView() {
    const locale = useLocale() as Locale;
    const t = useTranslations("Analytics.audience");
    const tA = useTranslations("Analytics");
    const { window, compare } = useAnalyticsParams();
    const report = useAudienceReport(window);
    const error = reportQueryError(report);
    const data = report.data;
    const isLoading = report.isPending;
    const empty = data !== undefined && !data.has_data;
    const cmp = compare === "previous_year" ? tA("compare.vsPrevYear") : tA("compare.vsPrevPeriod");

    return (
        <div className="flex flex-col gap-4">
            <AnalyticsHeader title={t("title")} subtitle={t("subtitle")} generatedAt={data?.rolled_up_at ?? data?.generated_at} />

            <AnalyticsToolbarBar />

            {empty ? (
                <EmptyState
                    size="page"
                    illustration="analytics"
                    title={t("empty.title")}
                    description={t("empty.description")}
                    className="rounded-lg border border-border bg-card"
                />
            ) : (
                <>
                    <ReportStatCards
                        items={kpiTiles(data?.totals, data?.comparison?.totals, cmp, t, locale)}
                        {...error}
                        isLoading={isLoading}
                        columns={5}
                    />

                    <div className="grid grid-cols-1 gap-4 xl:grid-cols-5">
                        <div className="xl:col-span-2">
                            <DeviceSplitCard devices={data?.devices ?? []} isLoading={isLoading} />
                        </div>
                        <div className="xl:col-span-3">
                            <DeviceTrendCard intervals={data?.intervals ?? []} isLoading={isLoading} />
                        </div>
                    </div>

                    <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
                        <div className="xl:col-span-2">
                            <SegmentsCard
                                segments={data?.segments ?? []}
                                audiences={data?.audiences ?? []}
                                isLoading={isLoading}
                            />
                        </div>
                        <VisitorTypeCard rows={data?.visitor_types ?? []} isLoading={isLoading} />
                    </div>

                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 2xl:grid-cols-4">
                        <BreakdownCard
                            title={t("breakdowns.os")}
                            rows={data?.os ?? []}
                            isLoading={isLoading}
                            labelFor={(key) => translateKey(t, "os", key)}
                        />
                        <BreakdownCard
                            title={t("breakdowns.browser")}
                            rows={data?.browsers ?? []}
                            isLoading={isLoading}
                            labelFor={(key) => translateKey(t, "browser", key)}
                        />
                        <BreakdownCard
                            title={t("breakdowns.screen")}
                            rows={data?.screens ?? []}
                            isLoading={isLoading}
                            labelFor={(key) => translateKey(t, "screen", key)}
                        />
                        <BreakdownCard
                            title={t("breakdowns.language")}
                            rows={data?.languages ?? []}
                            isLoading={isLoading}
                            labelFor={(key) => translateKey(t, "language", key)}
                        />
                    </div>

                    <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
                        <BreakdownCard
                            title={t("breakdowns.source")}
                            rows={data?.sources ?? []}
                            isLoading={isLoading}
                            labelFor={(key) => translateKey(t, "source", key)}
                            iconFor={(key) => SOURCE_ICON[key]}
                        />
                        <div className="xl:col-span-2">
                            <SourcesTable />
                        </div>
                    </div>

                    <PagesTable />

                    <SpeedCard />

                    <p className="flex items-center gap-2 text-muted-foreground text-meta">
                        <ShieldCheck className="size-3.5 shrink-0" aria-hidden="true" />
                        {t("privacy")}
                    </p>
                </>
            )}
        </div>
    );
}

function kpiTiles(
    totals: AudienceTotals | undefined,
    prior: AudienceTotals | undefined,
    comparison: string,
    t: ReturnType<typeof useTranslations<"Analytics.audience">>,
    locale: Locale,
): ReportStat[] {
    /** A comparison window with no recorded visits (before collection began) has no baseline: no pills rather than +100%. */
    const baseline = prior !== undefined && prior.sessions > 0 ? prior : undefined;
    const delta = (current: number, before: number | undefined) => {
        if (baseline === undefined) return undefined;
        const value = percentDelta(current, before);
        return value === undefined ? undefined : { value, comparison };
    };
    const share = (value: number) => formatPercent(pct(value), locale, 1);
    return [
        {
            label: t("kpi.visitors"),
            value: formatNumber(totals?.visitors ?? 0, locale),
            delta: delta(totals?.visitors ?? 0, prior?.visitors),
            description: t("kpi.visitorsHint"),
            icon: Users,
            tone: "default",
        },
        {
            label: t("kpi.sessions"),
            value: formatNumber(totals?.sessions ?? 0, locale),
            delta: delta(totals?.sessions ?? 0, prior?.sessions),
            description: t("kpi.sessionsHint", { pages: formatNumber(totals?.pages_per_session ?? 0, locale) }),
            icon: MousePointerClick,
            tone: "info",
        },
        {
            label: t("kpi.mobileShare"),
            value: share(totals?.mobile_share ?? 0),
            delta: delta(totals?.mobile_share ?? 0, prior?.mobile_share),
            description: t("kpi.mobileShareHint"),
            icon: Smartphone,
            tone: "neutral",
        },
        {
            label: t("kpi.memberShare"),
            value: share(totals?.member_share ?? 0),
            delta: delta(totals?.member_share ?? 0, prior?.member_share),
            description: t("kpi.memberShareHint"),
            icon: UserCheck,
            tone: "warning",
        },
        {
            label: t("kpi.conversion"),
            value: share(totals?.conversion_rate ?? 0),
            delta: delta(totals?.conversion_rate ?? 0, prior?.conversion_rate),
            description: t("kpi.conversionHint", { orders: formatNumber(totals?.orders ?? 0, locale) }),
            icon: Target,
            tone: "success",
        },
    ];
}

function SourcesTable() {
    const locale = useLocale() as Locale;
    const t = useTranslations("Analytics.audience");
    const { window } = useAnalyticsParams();
    const [page, setPage] = useReportPage(reportResetKey(window));
    const table = useAudienceSources(window, { page, limit: 10 });
    const error = reportQueryError(table);

    const columns: TableColumn<AudienceSourceRow>[] = [
        {
            id: "source",
            header: t("sources.source"),
            lines: 2,
            /** A neutral type circle names the source kind; the name (500) sits over the kind, muted. */
            cell: (row) => {
                const indicator = sourceIndicator(row.source);
                const name = row.name ? translateKey(t, "sourceNames", row.name) : t("sourceNames.direct");
                return (
                    <DataGridCellEntity
                        media={indicator ? <TypeCircle indicator={indicator} size="md" /> : undefined}
                        name={name}
                        secondary={translateKey(t, "source", row.source)}
                    />
                );
            },
        },
        {
            id: "visits",
            header: t("sources.visits"),
            cell: (row) => <DataGridCellCount value={row.sessions} locale={locale} />,
        },
        {
            id: "share",
            header: t("sources.share"),
            lines: 2,
            cell: (row) => <SharePercentCell share={row.share} locale={locale} />,
        },
        {
            id: "bounce",
            header: t("sources.bounce"),
            cell: (row) => <DataGridCellPercent value={pct(row.bounce_rate)} locale={locale} />,
        },
        {
            id: "orders",
            header: t("sources.orders"),
            cell: (row) => <DataGridCellCount value={row.orders} locale={locale} emphasis={false} />,
        },
        {
            id: "conversion",
            header: t("sources.conversion"),
            cell: (row) => <DataGridCellPercent value={pct(row.conversion_rate)} locale={locale} />,
        },
    ];

    return (
        <ReportTableCard<AudienceSourceRow>
            title={t("sources.title")}
            columns={columns}
            rows={table.data?.data ?? []}
            meta={table.data?.meta}
            getRowKey={(row) => row.key}
            isLoading={table.isPending}
            isRefetching={table.isPlaceholderData}
            {...error}
            onPageChange={setPage}
            onExport={() => downloadReportCsv("audience/sources", { date_from: window.from, date_to: window.to })}
        />
    );
}

function PagesTable() {
    const locale = useLocale() as Locale;
    const t = useTranslations("Analytics.audience");
    const { window } = useAnalyticsParams();
    const [kind, setKind] = useState<"landing" | "page">("landing");
    const [page, setPage] = useReportPage(reportResetKey(window, kind));
    const table = useAudiencePages(window, kind, { page, limit: 10, orderBy: kind === "page" ? "pageviews" : "sessions" });
    const error = reportQueryError(table);

    const columns: TableColumn<AudiencePageRow>[] = [
        {
            id: "path",
            header: t("pages.path"),
            cell: (row) => (
                <bdi dir="ltr" className="block max-w-[28rem] truncate text-ui" title={row.path}>
                    {displayPath(row.path, t("pages.home"))}
                </bdi>
            ),
        },
        {
            id: "visits",
            header: t("pages.visits"),
            cell: (row) => <DataGridCellCount value={row.sessions} locale={locale} />,
        },
        ...(kind === "page"
            ? [
                  {
                      id: "pageviews",
                      header: t("pages.pageviews"),
                      cell: (row: AudiencePageRow) => (
                          <DataGridCellCount value={row.pageviews} locale={locale} emphasis={false} />
                      ),
                  },
              ]
            : [
                  {
                      id: "bounce",
                      header: t("pages.bounce"),
                      cell: (row: AudiencePageRow) => <DataGridCellPercent value={pct(row.bounce_rate)} locale={locale} />,
                  },
                  {
                      id: "conversion",
                      header: t("pages.conversion"),
                      cell: (row: AudiencePageRow) => <DataGridCellPercent value={pct(row.conversion_rate)} locale={locale} />,
                  },
                  {
                      id: "revenue",
                      header: moneyHeader(t("audience.aov"), locale),
                      /** Blank for a page that led to no order: an average of nothing is not "missing". */
                      cell: (row: AudiencePageRow) =>
                          row.orders > 0 ? <DataGridCellMoney value={row.avg_order_value} locale={locale} unit="header" /> : null,
                  },
              ]),
    ];

    return (
        <ReportTableCard<AudiencePageRow>
            title={t("pages.title")}
            columns={columns}
            rows={table.data?.data ?? []}
            meta={table.data?.meta}
            getRowKey={(row) => row.key}
            isLoading={table.isPending}
            isRefetching={table.isPlaceholderData}
            {...error}
            onPageChange={setPage}
            actions={
                <Tabs value={kind} onValueChange={(next) => setKind(next as "landing" | "page")}>
                    <TabsList>
                        <TabsTrigger value="landing">{t("pages.landing")}</TabsTrigger>
                        <TabsTrigger value="page">{t("pages.all")}</TabsTrigger>
                    </TabsList>
                </Tabs>
            }
            onExport={() => downloadReportCsv("audience/pages", { date_from: window.from, date_to: window.to, kind })}
        />
    );
}
