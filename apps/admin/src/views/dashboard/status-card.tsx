"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";

import { Skeleton } from "#/components/ui/skeleton";
import { TrendingDown, TrendingUp } from "#/icons";
import { formatNumber, formatPercent, formatSignedDelta, roundDelta } from "#/lib/format";
import type { DashboardSummary } from "#/lib/queries/dashboard";
import { cn } from "#/lib/utils";

import { DashboardCard, WidgetEmpty, WidgetError } from "./dashboard-card";
import { donutSlices, formatShare } from "./dashboard-lib";
import { StatusDonut } from "./status-donut";

/**
 * «سفارش‌ها بر اساس وضعیت»: the window's orders by status as a small donut (at most five slices,
 * the rest folded into «سایر», the colour following the status) with the total in the middle and a
 * legend of count and share, then three fulfilment lines — average paid → completed time, the
 * cancellation rate with its change in points, and orders waiting more than two days.
 */
export function StatusCard({
    summary,
    isError,
    onRetry,
    days,
}: {
    summary: DashboardSummary | undefined;
    isError: boolean;
    onRetry: () => void;
    days: number;
}) {
    const locale = useLocale() as Locale;
    const t = useTranslations("Dashboard.statuses");
    const tStatus = useTranslations("OrderStatus");
    const statuses = summary?.statuses;
    const slices = statuses ? donutSlices(statuses.rows) : [];
    const operations = summary?.operations;
    /** The slice pointed at in the ring or the legend; both highlight it. */
    const [active, setActive] = useState<(typeof slices)[number]["key"] | null>(null);
    const sliceLabel = (key: (typeof slices)[number]["key"]) => (key === "other" ? t("other") : tStatus(key));

    /** Failed, loading (the final shape: a ring and five legend rows), empty, or the donut and legend. */
    const statusBody = () => {
        if (isError && summary === undefined) return <WidgetError onRetry={onRetry} className="h-[148px]" />;
        if (statuses === undefined) {
            return (
                <div className="grid grid-cols-[148px_minmax(0,1fr)] items-center gap-6">
                    <Skeleton className="size-[148px] rounded-full" />
                    <div className="flex flex-col gap-3">
                        {Array.from({ length: 5 }, (_, i) => (
                            <Skeleton key={`legend-${String(i)}`} className="h-3.5 w-full" />
                        ))}
                    </div>
                </div>
            );
        }
        if (statuses.total === 0) {
            return <WidgetEmpty className="h-[148px] rounded-md bg-inset">{t("empty")}</WidgetEmpty>;
        }
        return (
            <div className="grid grid-cols-1 items-center gap-6 sm:grid-cols-[148px_minmax(0,1fr)]">
                <div className="justify-self-center">
                    <StatusDonut
                        slices={slices}
                        total={formatNumber(statuses.total, locale)}
                        caption={t("caption")}
                        active={active}
                        onActiveChange={setActive}
                        describe={(slice) => ({
                            label: sliceLabel(slice.key),
                            detail: t("sliceDetail", {
                                count: formatNumber(slice.count, locale),
                                share: formatShare(slice.share, locale),
                            }),
                        })}
                    />
                </div>
                <ul className="flex flex-col gap-2 text-ui">
                    {slices.map((slice) => (
                        <li
                            key={slice.key}
                            onPointerEnter={() => setActive(slice.key)}
                            onPointerLeave={() => setActive(null)}
                            className={cn(
                                "-mx-1.5 flex items-center gap-2 rounded-sm px-1.5 text-muted-foreground transition-opacity duration-(--duration-fast) motion-reduce:transition-none",
                                active !== null && active !== slice.key && "opacity-50",
                            )}
                        >
                            <span
                                aria-hidden="true"
                                className="size-2 shrink-0 rounded-full"
                                style={{ background: slice.color }}
                            />
                            <span className="truncate">{sliceLabel(slice.key)}</span>
                            <b className="ms-auto font-semibold text-foreground tabular-nums">
                                {formatNumber(slice.count, locale)}
                            </b>
                            <span className="min-w-9 text-end text-faint text-meta tabular-nums">
                                {formatShare(slice.share, locale)}
                            </span>
                        </li>
                    ))}
                </ul>
            </div>
        );
    };

    return (
        <DashboardCard
            title={t("title")}
            subtitle={t("subtitle", { days: formatNumber(summary?.range.days ?? days, locale) })}
            data-testid="dashboard-statuses"
        >
            <div className="px-5 pt-5 pb-2">{statusBody()}</div>
            <dl className="flex flex-col px-5 pt-1 pb-3 text-ui">
                <StatLine label={t("avgProcessing")} loading={operations === undefined}>
                    {operations ? processingTime(operations.avg_processing_hours, locale, t) : null}
                </StatLine>
                <StatLine label={t("cancellationRate")} loading={operations === undefined}>
                    {operations ? <CancellationRate operations={operations} locale={locale} none={t("none")} /> : null}
                </StatLine>
                <StatLine label={t("overdue")} loading={operations === undefined}>
                    {operations ? formatNumber(operations.overdue_orders, locale) : null}
                </StatLine>
            </dl>
        </DashboardCard>
    );
}

function StatLine({ label, loading, children }: { label: string; loading: boolean; children: ReactNode }) {
    return (
        <div className="flex min-h-9 items-center justify-between gap-3 border-border-subtle border-t py-1.5 first:border-t-0">
            <dt className="text-faint">{label}</dt>
            <dd className="font-medium text-foreground tabular-nums">
                {loading ? <Skeleton className="h-3.5 w-14" /> : children}
            </dd>
        </div>
    );
}

/** Hours under a day read as hours, longer as days, one decimal (`۱٫۸ روز`); `—` when nothing completed. */
function processingTime(
    hours: number | null,
    locale: Locale,
    t: (key: "days" | "hours" | "none", values?: Record<string, string>) => string,
): string {
    if (hours === null) return t("none");
    const format = (value: number) =>
        new Intl.NumberFormat(locale === "fa" ? "fa-IR" : "en-US", { maximumFractionDigits: 1 }).format(value);
    if (hours < 24) return t("hours", { value: format(hours) });
    return t("days", { value: format(hours / 24) });
}

/** The rate (`۷٪`) and its change in percentage points, danger when cancellations rose. */
function CancellationRate({
    operations,
    locale,
    none,
}: {
    operations: DashboardSummary["operations"];
    locale: Locale;
    none: string;
}) {
    const rate = operations.cancellation_rate;
    if (rate === null) return <>{none}</>;
    const previous = operations.previous_cancellation_rate;
    const points = previous === null ? null : roundDelta((rate - previous) * 100, "percent");
    const Icon = points !== null && points > 0 ? TrendingUp : TrendingDown;
    return (
        <span className="inline-flex items-center gap-2">
            {formatPercent(rate * 100, locale)}
            {points !== null && points !== 0 ? (
                <span
                    className={cn("inline-flex items-center gap-0.5 text-meta", points > 0 ? "text-negative" : "text-positive")}
                >
                    <Icon className="size-3" aria-hidden="true" />
                    {formatSignedDelta(points, locale, "percent")}
                </span>
            ) : null}
        </span>
    );
}
