"use client";

import { ListPageSkeleton } from "#/components/page-skeletons";
import { StatCard } from "#/components/StatCard";
import { CardContent, CardHeader, CardRoot } from "#/components/ui/card";
import { Skeleton } from "#/components/ui/skeleton";
import { cn } from "#/lib/utils";

import { RegionalMapPlaceholder } from "../map/map-skeleton";

import { reportChrome } from "./report-chrome";
import { STAT_COLUMNS } from "./report-stat-cards";

const KEYS = ["a", "b", "c", "d", "e", "f", "g"];

/** A chart card in its loading state: the `ReportSeriesChart` frame with a 260px plot skeleton. */
function ChartCardSkeleton() {
    return (
        <CardRoot className="gap-0 p-0">
            <CardHeader className="px-4 pt-3.5 pb-2">
                <Skeleton className="h-4 w-28" />
            </CardHeader>
            <CardContent className="px-2 pb-3">
                <Skeleton className="mx-3 h-[260px] rounded-md" />
            </CardContent>
        </CardRoot>
    );
}

/**
 * A windowed report's body while it loads: its KPI row (the real tiles in their loading state, so
 * the row is exactly as tall as the loaded one), its chart row and a table card.
 */
function WindowedReportSkeleton({ tiles, charts }: { tiles: number; charts: 1 | 2 }) {
    return (
        <div aria-busy="true" className="flex flex-col gap-4">
            <div className="@container">
                <div className={cn("grid grid-cols-1 gap-3", STAT_COLUMNS[tiles] ?? STAT_COLUMNS[4])}>
                    {KEYS.slice(0, tiles).map((k) => (
                        <StatCard key={k} label={" "} value="" loading reserveDelta />
                    ))}
                </div>
            </div>
            <div className={cn("grid grid-cols-1 gap-4", charts === 2 && "lg:grid-cols-2")}>
                {KEYS.slice(0, charts).map((k) => (
                    <ChartCardSkeleton key={k} />
                ))}
            </div>
            <CardRoot className="gap-0 p-0">
                <CardHeader className="px-4 pt-3.5 pb-2">
                    <Skeleton className="h-4 w-36" />
                </CardHeader>
                <CardContent className="flex flex-col gap-3 px-4 pb-4">
                    {KEYS.slice(0, 5).map((k) => (
                        <Skeleton key={k} className="h-4 w-full" />
                    ))}
                </CardContent>
            </CardRoot>
        </div>
    );
}

/**
 * The body of one analytics report while its route streams in, in that report's shape: the
 * windowed reports' tiles and charts, Stock's fill-height grid, the map's KPI row and map card. It
 * renders under the section layout's persistent chrome (title row, report tabs, toolbar), which
 * never skeletons.
 */
export function ReportBodySkeleton({ reportId }: { reportId: string }) {
    const chrome = reportChrome(reportId);
    if (chrome.body === "stock") return <ListPageSkeleton header={false} />;
    if (chrome.body === "map") {
        return (
            <div className="flex flex-col gap-4">
                <RegionalMapPlaceholder />
            </div>
        );
    }
    return <WindowedReportSkeleton tiles={chrome.tiles ?? 4} charts={chrome.charts ?? 1} />;
}
