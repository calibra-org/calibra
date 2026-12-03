"use client";

import type { Locale } from "@raayti/shared/i18n";
import { AnimatePresence, LayoutGroup } from "motion/react";
import { useLocale } from "next-intl";
import { useMemo, useState } from "react";

import { useRegionalProvinceDetail, useRegionalProvinces } from "#/lib/queries/regional";

import { rangeToInstants } from "../lib/report-range";
import { useAnalyticsParams } from "../lib/use-analytics-params";

import { CountryView } from "./country-view";
import type { HeatmapMetric } from "./heatmap-scale";
import { ProvinceView } from "./province-view";

/** How many best sellers the province view lists. */
const PROVINCE_TOP_PRODUCTS = 5;

/**
 * Regional insights — the country↔province state machine (three KPI cards over one map card), the body of the
 * Analytics → Orders map report (its title is the page header). Shares one `LayoutGroup` so the
 * country path morphs into the province silhouette and back when the operator toggles modes. The
 * window is the shared report window, sent as the half-open instants of its Tehran days.
 */
export function RegionalMapCard({ metric }: { metric: HeatmapMetric }) {
    const locale = useLocale() as Locale;

    const [selectedCode, setSelectedCode] = useState<string | null>(null);

    const { range } = useAnalyticsParams();
    const apiFilters = useMemo(() => rangeToInstants({ from: range.from, to: range.to }), [range.from, range.to]);

    const country = useRegionalProvinces(apiFilters);
    const province = useRegionalProvinceDetail(selectedCode, { ...apiFilters, topProducts: PROVINCE_TOP_PRODUCTS });

    return (
        <LayoutGroup id="regional-map">
            <AnimatePresence mode="wait" initial={false}>
                {selectedCode === null ? (
                    <CountryView
                        key="country"
                        data={country.data}
                        isPending={country.isPending}
                        isError={country.isError}
                        metric={metric}
                        onSelect={setSelectedCode}
                        locale={locale}
                    />
                ) : (
                    <ProvinceView
                        key={`province-${selectedCode}`}
                        code={selectedCode}
                        data={province.data}
                        isPending={province.isPending}
                        isError={province.isError}
                        metric={metric}
                        onBack={() => setSelectedCode(null)}
                        locale={locale}
                    />
                )}
            </AnimatePresence>
        </LayoutGroup>
    );
}
