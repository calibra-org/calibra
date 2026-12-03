"use client";

import type { Locale } from "@raayti/shared/i18n";

import type { HeatmapMetric } from "./heatmap-scale";
import { MetricPillToggle } from "./metric-pill-toggle";

interface RegionalMapHeaderProps {
    metric: HeatmapMetric;
    onMetricChange: (next: HeatmapMetric) => void;
    locale: Locale;
}

/**
 * The map card's own controls: only the heatmap metric. The date window is the analytics page's
 * report range (one control for every tab), and the province panel always lists its top five.
 */
export function RegionalMapHeader({ metric, onMetricChange }: RegionalMapHeaderProps) {
    return (
        <div className="flex flex-wrap items-center gap-2">
            <MetricPillToggle value={metric} onChange={onMetricChange} />
        </div>
    );
}
