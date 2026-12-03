"use client";

import { useLazyModule } from "@raayti/panel-kit/lazy-module";
import { useTranslations } from "next-intl";
import { type ReactNode, useMemo } from "react";

import { EmptyState } from "#/components/empty-state";
import { CardContent, CardHeader, CardRoot, CardTitle } from "#/components/ui/card";
import { Skeleton } from "#/components/ui/skeleton";

import type { ReportErrorProps } from "../lib/report-query-error";
import { useAnalyticsParams } from "../lib/use-analytics-params";

import { ReportErrorState } from "./report-error";

export interface SeriesPoint {
    /** The bucket's first shop day. */
    date: string;
    /** The bucket's last shop day (a week or month bucket holds several). */
    dateEnd?: string;
    value: number;
    compare?: number;
}

interface ReportSeriesChartProps extends ReportErrorProps {
    title: string;
    data: SeriesPoint[];
    kind: "money" | "number";
    currentLabel: string;
    compareLabel?: string;
    showCompare?: boolean;
    isLoading?: boolean;
    height?: number;
}

const loadPlot = () => import("./report-series-plot").then((m) => m.ReportSeriesPlot);

/**
 * Analytics line chart with a soft gradient fill beneath the curve. One current series plus an
 * optional dashed comparison overlay; locale-aware money / count formatting on the axis +
 * tooltip; legend appears only when comparison is on. Every report draws the one brand series
 * (`--chart-1`) with the comparison in `--chart-2`, dashed (spec §6.5). Empty windows show an
 * explicit message rather than a stranded axis; a failed load shows an error with Retry instead.
 */
export function ReportSeriesChart({
    title,
    data,
    kind,
    currentLabel,
    compareLabel,
    showCompare = false,
    isLoading = false,
    height = 260,
    isError = false,
    onRetry,
    isRetrying,
}: ReportSeriesChartProps) {
    const t = useTranslations("Analytics");
    const hasData = useMemo(() => data.some((d) => d.value !== 0 || (d.compare ?? 0) !== 0), [data]);
    /**
     * recharts (+ its d3 scales) is the analytics pages' heaviest dependency: the plot is its own
     * chunk, fetched on mount while the report's data is still in flight, and drawn in the same
     * commit as the data when both are in (no Suspense, so no fallback-reveal delay).
     */
    const ReportSeriesPlot = useLazyModule(loadPlot);
    /** Every chart buckets by the toolbar's unit, so the axis reads days or month names to match. */
    const { interval } = useAnalyticsParams();

    /** One state per branch: loading, failed, empty window, plot chunk still arriving, the plot. */
    const body = (): ReactNode => {
        if (isLoading) return <Skeleton className="mx-3 rounded-md" style={{ height }} />;
        if (isError) return <ReportErrorState onRetry={onRetry} isRetrying={isRetrying} style={{ height }} />;
        if (!hasData) {
            return (
                <div className="grid place-items-center" style={{ height }}>
                    <EmptyState illustration="analytics" intent="no-results" description={t("empty")} className="py-0" />
                </div>
            );
        }
        if (ReportSeriesPlot === undefined) return <Skeleton className="mx-3 rounded-md" style={{ height }} />;
        return (
            <ReportSeriesPlot
                data={data}
                interval={interval}
                kind={kind}
                currentLabel={currentLabel}
                compareLabel={compareLabel}
                showCompare={showCompare}
                height={height}
            />
        );
    };

    return (
        <CardRoot className="gap-0 p-0">
            <CardHeader className="px-4 pt-3.5 pb-2">
                <CardTitle>{title}</CardTitle>
            </CardHeader>
            <CardContent className="px-2 pb-3">{body()}</CardContent>
        </CardRoot>
    );
}
