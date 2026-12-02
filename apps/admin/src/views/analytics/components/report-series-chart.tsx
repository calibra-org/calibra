"use client";

import { useTranslations } from "next-intl";
import dynamic from "next/dynamic";
import { useEffect, useMemo } from "react";

import { CardContent, CardHeader, CardRoot, CardTitle } from "#/components/ui/card";
import { Skeleton } from "#/components/ui/skeleton";

import type { ReportErrorProps } from "../lib/report-query-error";

import { ReportErrorState } from "./report-error";

export interface SeriesPoint {
    date: string;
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
 * recharts (+ its d3 scales) is the analytics pages' heaviest dependency. The plot is its own chunk,
 * downloaded beside hydration instead of inside it, behind a skeleton of the plot's own height.
 * Client-only: the chart draws nothing until it measures its container anyway.
 */
const ReportSeriesPlot = dynamic(loadPlot, { ssr: false, loading: () => <PlotSkeleton /> });

/** The plot's footprint while its chunk loads; the height of the default plot. */
function PlotSkeleton() {
    return <Skeleton className="mx-3 rounded-md" style={{ height: 260 }} />;
}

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
    /** Fetch the plot's chunk while the report's data is still in flight, not after it lands. */
    useEffect(() => {
        void loadPlot();
    }, []);

    return (
        <CardRoot className="gap-0 p-0">
            <CardHeader className="px-4 pt-3.5 pb-2">
                <CardTitle>{title}</CardTitle>
            </CardHeader>
            <CardContent className="px-2 pb-3">
                {isLoading ? (
                    <Skeleton className="mx-3 rounded-md" style={{ height }} />
                ) : isError ? (
                    <ReportErrorState onRetry={onRetry} isRetrying={isRetrying} style={{ height }} />
                ) : hasData ? (
                    <ReportSeriesPlot
                        data={data}
                        kind={kind}
                        currentLabel={currentLabel}
                        compareLabel={compareLabel}
                        showCompare={showCompare}
                        height={height}
                    />
                ) : (
                    <div className="grid place-items-center text-muted-foreground text-ui" style={{ height }}>
                        {t("empty")}
                    </div>
                )}
            </CardContent>
        </CardRoot>
    );
}
