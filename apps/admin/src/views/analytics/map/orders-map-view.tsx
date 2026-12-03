"use client";

import { useTranslations } from "next-intl";
import dynamic from "next/dynamic";
import { useState } from "react";

import { Skeleton } from "#/components/ui/skeleton";

import { AnalyticsToolbarBar } from "../components/analytics-chrome";
import { AnalyticsHeader } from "../components/analytics-header";

import type { HeatmapMetric } from "./heatmap-scale";
import { MetricPillToggle } from "./metric-pill-toggle";

/**
 * The map is the heaviest widget in the panel (31 animated province paths, a label-contrast pass,
 * the map vendor data), so its code is split out of the page chunk and fetched beside hydration.
 */
const RegionalMapCard = dynamic(() => import("./regional-map-card").then((m) => m.RegionalMapCard), {
    ssr: false,
    loading: () => <RegionalMapPlaceholder />,
});

/**
 * Same frame as the loaded report (three KPI cards over one 560px map card), so swapping in the
 * real content shifts nothing.
 */
function RegionalMapPlaceholder() {
    return (
        <div aria-busy="true" className="flex flex-col gap-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <Skeleton className="h-[4.5rem]" />
                <Skeleton className="h-[4.5rem]" />
                <Skeleton className="h-[4.5rem]" />
            </div>
            <Skeleton className="h-[560px] rounded-lg" />
        </div>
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
    /** The heatmap metric sits in the toolbar beside the window: it recolours the whole report. */
    const [metric, setMetric] = useState<HeatmapMetric>("orders");
    return (
        <div className="flex flex-col gap-4">
            <AnalyticsHeader title={t("title")} subtitle={t("subtitle")} freshness={false} />
            <AnalyticsToolbarBar
                compare={false}
                granularity={false}
                extra={<MetricPillToggle value={metric} onChange={setMetric} />}
            />
            <RegionalMapCard metric={metric} />
        </div>
    );
}
