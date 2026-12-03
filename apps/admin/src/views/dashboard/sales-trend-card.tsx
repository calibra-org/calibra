"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";

import { SegmentedControl, SegmentedControlItem } from "#/components/ui/segmented-control";
import { Skeleton } from "#/components/ui/skeleton";
import { TrendingDown, TrendingUp } from "#/icons";
import { formatNumber, formatSignedDelta, roundDelta } from "#/lib/format";
import type { DashboardSummary } from "#/lib/queries/dashboard";
import { cn } from "#/lib/utils";

import { DashboardCard, WidgetEmpty, WidgetError } from "./dashboard-card";
import { type DashboardRange, DASHBOARD_RANGES, isDashboardRange } from "./dashboard-lib";
import { SALES_CHART_HEIGHT, SalesTrendChart } from "./sales-trend-chart";
import { useCompactMoney } from "./use-compact-money";

/**
 * «روند فروش»: the window's total with its change against the previous window, the 7 / 14 / 30 / 90
 * switcher (the same state as the header picker), the legend, and the two-period chart. A shop
 * that sold nothing in either window gets a quiet empty message in the chart's frame.
 */
export function SalesTrendCard({
    summary,
    isError,
    onRetry,
    days,
    onDaysChange,
}: {
    summary: DashboardSummary | undefined;
    isError: boolean;
    onRetry: () => void;
    days: DashboardRange;
    onDaysChange: (days: DashboardRange) => void;
}) {
    const locale = useLocale() as Locale;
    const t = useTranslations("Dashboard");
    const money = useCompactMoney();
    const sales = summary?.sales;
    const total = sales ? money.parts(sales.total) : null;
    const empty = sales !== undefined && sales.total === 0 && sales.previous_total === 0;

    return (
        <DashboardCard
            title={t("sales.title")}
            data-testid="dashboard-sales"
            subtitle={
                <span className="mt-1.5 flex min-h-7 flex-wrap items-center gap-x-2.5 gap-y-1">
                    {total === null ? (
                        <Skeleton className="h-6 w-44" />
                    ) : (
                        <>
                            <span className="font-semibold text-foreground-heading text-kpi tabular-nums">
                                {total.amount}
                                <span className="ms-1 font-medium text-faint text-ui">{total.unit}</span>
                            </span>
                            <ChangeChip change={sales?.change ?? null} locale={locale} />
                            <span className="text-faint text-meta">
                                {t("sales.vsPrevious", { days: formatNumber(summary?.range.days ?? days, locale) })}
                            </span>
                        </>
                    )}
                </span>
            }
            action={
                <SegmentedControl
                    aria-label={t("sales.periodLabel")}
                    value={String(days)}
                    onValueChange={(value) => {
                        if (isDashboardRange(value)) onDaysChange(Number(value) as DashboardRange);
                    }}
                >
                    {DASHBOARD_RANGES.map((option) => (
                        <SegmentedControlItem key={option} value={String(option)}>
                            {t("rangeShort", { days: formatNumber(option, locale) })}
                        </SegmentedControlItem>
                    ))}
                </SegmentedControl>
            }
        >
            <div className="px-5 pt-2 pb-4">
                <div className="mb-2 flex items-center gap-4 text-meta">
                    <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                        <span aria-hidden="true" className="h-0.5 w-3.5 rounded-full bg-chart-1" />
                        {t("sales.thisPeriod")}
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-faint">
                        <span aria-hidden="true" className="h-0 w-3.5 border-chart-comparison border-t-2 border-dashed" />
                        {t("sales.previousPeriod")}
                    </span>
                </div>
                <SalesBody
                    series={sales?.series}
                    isError={isError && summary === undefined}
                    empty={empty}
                    onRetry={onRetry}
                    emptyLabel={t("sales.empty")}
                />
            </div>
        </DashboardCard>
    );
}

function SalesBody({
    series,
    isError,
    empty,
    onRetry,
    emptyLabel,
}: {
    series: DashboardSummary["sales"]["series"] | undefined;
    isError: boolean;
    empty: boolean;
    onRetry: () => void;
    emptyLabel: string;
}) {
    const frame = { height: SALES_CHART_HEIGHT };
    if (isError) {
        return (
            <div style={frame} className="flex">
                <WidgetError onRetry={onRetry} className="w-full" />
            </div>
        );
    }
    if (series === undefined) return <Skeleton className="w-full" style={frame} />;
    if (empty) {
        return (
            <div style={frame} className="flex items-center justify-center rounded-md bg-inset">
                <WidgetEmpty illustration="analytics" intent="no-results">
                    {emptyLabel}
                </WidgetEmpty>
            </div>
        );
    }
    return <SalesTrendChart series={series} />;
}

/**
 * A change chip (prototype `.delta`): arrow and signed percentage, positive when up, negative when down;
 * nothing when the previous window had no sales to compare with.
 */
export function ChangeChip({
    change,
    locale,
    invert = false,
}: {
    change: number | null;
    locale: Locale;
    /** For a metric where up is bad (cancellations): up reads as negative. */
    invert?: boolean;
}) {
    if (change === null) return null;
    const shown = roundDelta(change * 100, "percent");
    const up = shown >= 0;
    const good = invert ? !up : up;
    const Icon = up ? TrendingUp : TrendingDown;
    return (
        <span className={cn("inline-flex items-center gap-0.5 font-medium text-meta", good ? "text-positive" : "text-negative")}>
            <Icon className="size-3" aria-hidden="true" />
            <span className="tabular-nums">{formatSignedDelta(shown, locale, "percent")}</span>
        </span>
    );
}
