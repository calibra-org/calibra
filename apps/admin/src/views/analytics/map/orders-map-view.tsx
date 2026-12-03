"use client";

import { useTranslations } from "next-intl";
import dynamic from "next/dynamic";

import { Card, CardContent, CardHeader } from "#/components/ui/card";
import { Skeleton } from "#/components/ui/skeleton";

import { AnalyticsToolbarBar } from "../components/analytics-chrome";
import { AnalyticsHeader } from "../components/analytics-header";

/**
 * The map is the heaviest widget in the panel (31 animated province paths, a label-contrast pass,
 * the map vendor data), so its code is split out of the page chunk and fetched beside hydration.
 */
const RegionalMapCard = dynamic(() => import("./regional-map-card").then((m) => m.RegionalMapCard), {
    ssr: false,
    loading: () => <RegionalMapPlaceholder />,
});

/**
 * Same frame as the card's own loading state (the controls row, three KPI tiles, the 560px map and
 * the side column), so swapping in the real card shifts nothing.
 */
function RegionalMapPlaceholder() {
    return (
        <Card aria-busy="true">
            <CardHeader className="flex flex-row flex-wrap items-center gap-2 space-y-0 pb-2">
                <Skeleton className="h-8 w-72" />
                <Skeleton className="h-8 w-28" />
            </CardHeader>
            <CardContent>
                <div className="flex flex-col gap-4">
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                        <Skeleton className="h-[4.5rem]" />
                        <Skeleton className="h-[4.5rem]" />
                        <Skeleton className="h-[4.5rem]" />
                    </div>
                    <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-3">
                        <Skeleton className="aspect-[1.1/1] md:aspect-auto md:h-[560px] xl:col-span-2" />
                        <Skeleton className="h-[560px]" />
                    </div>
                </div>
            </CardContent>
        </Card>
    );
}

/**
 * Analytics → Orders map: where the shop's orders, revenue and customers come from, province by
 * province, with a drill-down into each province's counties and best sellers. Full width under the
 * report tabs. It reads the shared report window (orders placed in those Tehran days); a map has
 * no series over time and no comparison, so the toolbar shows the window alone.
 */
export function OrdersMapView() {
    const t = useTranslations("OrdersMap");
    return (
        <div className="flex flex-col gap-4">
            <AnalyticsHeader title={t("title")} subtitle={t("subtitle")} freshness={false} />
            <AnalyticsToolbarBar compare={false} granularity={false} />
            <RegionalMapCard />
        </div>
    );
}
