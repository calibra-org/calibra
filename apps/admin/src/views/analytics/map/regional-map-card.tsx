"use client";

import type { Locale } from "@raayti/shared/i18n";
import { AnimatePresence, LayoutGroup } from "motion/react";
import { useLocale } from "next-intl";
import { useMemo, useState } from "react";

import { Card, CardContent, CardHeader } from "#/components/ui/card";
import { useRegionalProvinceDetail, useRegionalProvinces } from "#/lib/queries/regional";

import { rangeToInstants } from "../lib/report-range";
import { useAnalyticsParams } from "../lib/use-analytics-params";

import { CountryView } from "./country-view";
import type { HeatmapMetric } from "./heatmap-scale";
import { ProvinceView } from "./province-view";
import { RegionalMapHeader } from "./regional-map-header";
import { useTopX } from "./use-top-x";

/**
 * Regional insights — full Card hosting the country↔province state machine, the body of the
 * Analytics → Orders map report (its title is the page header). Shares one `LayoutGroup` so the
 * country path morphs into the province silhouette and back when the operator toggles modes. The
 * window is the shared report window, sent as the half-open instants of its Tehran days.
 */
export function RegionalMapCard() {
    const locale = useLocale() as Locale;

    const [metric, setMetric] = useState<HeatmapMetric>("orders");
    const [selectedCode, setSelectedCode] = useState<string | null>(null);
    const [topX, setTopX] = useTopX();

    const { range } = useAnalyticsParams();
    const apiFilters = useMemo(() => rangeToInstants({ from: range.from, to: range.to }), [range.from, range.to]);

    const country = useRegionalProvinces(apiFilters);
    const province = useRegionalProvinceDetail(selectedCode, { ...apiFilters, topProducts: topX });

    return (
        <Card>
            <CardHeader className="flex flex-row flex-wrap items-center gap-4 space-y-0 pb-2">
                <RegionalMapHeader
                    metric={metric}
                    onMetricChange={setMetric}
                    topX={topX}
                    onTopXChange={setTopX}
                    locale={locale}
                />
            </CardHeader>
            <CardContent>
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
            </CardContent>
        </Card>
    );
}
