"use client";

import dynamic from "next/dynamic";

import { useMapMetric } from "../components/analytics-shell";

import { RegionalMapPlaceholder } from "./map-skeleton";

/**
 * The map is the heaviest widget in the panel (31 animated province paths, a label-contrast pass,
 * the map vendor data), so its code is split out of the page chunk and fetched beside hydration.
 */
const RegionalMapCard = dynamic(() => import("./regional-map-card").then((m) => m.RegionalMapCard), {
    ssr: false,
    loading: () => <RegionalMapPlaceholder />,
});

/**
 * Analytics → Orders map: where the shop's orders, revenue and customers come from, province by
 * province, with a drill-down into each province's counties and best sellers. Full width under the
 * analytics chrome. It reads the shared report window (orders placed in those Tehran days); a map
 * has no series over time and no comparison, so the layout's toolbar shows the window alone plus
 * the heatmap metric toggle, whose choice recolours the whole report.
 */
export function OrdersMapView() {
    const metric = useMapMetric();
    return (
        <div className="flex flex-col gap-4">
            <RegionalMapCard metric={metric} />
        </div>
    );
}
