"use client";

import { useTranslations } from "next-intl";

import { SegmentedControl, SegmentedControlItem } from "#/components/ui/segmented-control";

import type { HeatmapMetric } from "./heatmap-scale";

interface MetricPillToggleProps {
    value: HeatmapMetric;
    onChange: (next: HeatmapMetric) => void;
}

/**
 * Heatmap metric switch (`orders` ↔ `revenue` ↔ `customers`) on the shared segmented control, in its
 * `primary` variant: the brand pill slides between segments so the heatmap-mode swap stays visually
 * anchored, with radio semantics and a keyboard focus ring.
 */
export function MetricPillToggle({ value, onChange }: MetricPillToggleProps) {
    const t = useTranslations("Dashboard.regional");
    const options: ReadonlyArray<{ value: HeatmapMetric; label: string }> = [
        { value: "orders", label: t("metricOrders") },
        { value: "revenue", label: t("metricRevenue") },
        { value: "customers", label: t("metricCustomers") },
    ];

    return (
        <SegmentedControl variant="primary" aria-label={t("metricLabel")} value={value} onValueChange={onChange}>
            {options.map((option) => (
                <SegmentedControlItem key={option.value} value={option.value} className="px-3">
                    {option.label}
                </SegmentedControlItem>
            ))}
        </SegmentedControl>
    );
}
