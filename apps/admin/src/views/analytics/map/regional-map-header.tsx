"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useTranslations } from "next-intl";

import { DateFilterChip, type DateFilterValue } from "#/components/ui/date-picker";

import type { HeatmapMetric } from "./heatmap-scale";
import { MetricPillToggle } from "./metric-pill-toggle";

interface RegionalMapHeaderProps {
    metric: HeatmapMetric;
    onMetricChange: (next: HeatmapMetric) => void;
    dateFilter: DateFilterValue | null;
    onDateFilterChange: (next: DateFilterValue | null) => void;
    locale: Locale;
}

/**
 * Card-header controls cluster styled like the standard admin toolbar (matches the list pages'
 * `DataTableToolbar`): `h-8` rounded-md elements, dashed border for add-affordances, solid
 * border once a value is set, refresh as a ghost icon button. Wrapped in `flex flex-wrap` so
 * the row collapses cleanly under narrow widths.
 */
export function RegionalMapHeader({ metric, onMetricChange, dateFilter, onDateFilterChange, locale }: RegionalMapHeaderProps) {
    const t = useTranslations("OrdersMap");

    return (
        <div className="flex flex-wrap items-center gap-2">
            <MetricPillToggle value={metric} onChange={onMetricChange} />

            <DateFilterChip
                fieldLabel={t("dateRangeLabel")}
                addLabel={t("dateRangeAddLabel")}
                value={dateFilter}
                onChange={onDateFilterChange}
                locale={locale}
                allowedOperators={["within", "in", "before", "after"]}
                allowedGranularities={["day", "month", "quarter", "half_year", "year"]}
            />
        </div>
    );
}
