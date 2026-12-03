"use client";

import type { Locale } from "@raayti/shared/i18n";
import { motion } from "motion/react";
import { useTranslations } from "next-intl";
import { memo, useCallback, useMemo, useState } from "react";

import { ScrollArea } from "#/components/ui/scroll-area";
import { Skeleton } from "#/components/ui/skeleton";
import { formatMoney, formatNumber } from "#/lib/format";
import type { AdminRegionalCountry } from "#/lib/types";

import { buildHeatmapScale, type HeatmapMetric, metricValue } from "./heatmap-scale";
import { KpiTile } from "./kpi-tile";
import { MapLegend } from "./map-legend";
import { MapSvg } from "./map-svg";
import { useMapPalette } from "./map-theme";
import { MapTooltip } from "./map-tooltip";
import { MapZoomWrapper } from "./map-zoom-wrapper";
import { itemVariants, listVariants, SVG_CROSSFADE_DURATION, svgVariants } from "./motion-variants";
import { type PointerStore, usePointerPosition, usePointerStore } from "./pointer-store";

interface CountryViewProps {
    data: AdminRegionalCountry | undefined;
    isPending: boolean;
    isError: boolean;
    metric: HeatmapMetric;
    onSelect: (code: string) => void;
    locale: Locale;
}

/**
 * Country-mode panel: SVG + quantile legend + top-province list. The clicked province path is
 * the source side of the `layoutId="region-<code>"` morph; the side-panel silhouette in
 * `<ProvinceView>` provides the destination.
 */
export function CountryView({ data, isPending, isError, metric, onSelect, locale }: CountryViewProps) {
    const t = useTranslations("OrdersMap");
    const [hoveredCode, setHoveredCode] = useState<string | null>(null);
    const pointerStore = usePointerStore();

    const valuesByCode = useMemo(() => {
        const map = new Map<string, { orders: number; revenue: number; customers: number; name: { fa: string; en: string } }>();
        if (!data) return map;
        for (const row of data.rows) {
            map.set(row.code, {
                orders: row.ordersCount,
                revenue: row.revenueMinor,
                customers: row.customersCount,
                name: row.name,
            });
        }
        return map;
    }, [data]);

    const palette = useMapPalette();
    const scale = useMemo(() => {
        if (!data) return buildHeatmapScale([], metric, palette);
        const values = data.rows.map((r) => metricValue(r, metric));
        return buildHeatmapScale(values, metric, palette);
    }, [data, metric, palette]);

    /**
     * Stable per data/metric: it is the only dependency of `MapSvg`'s label-contrast pass
     * (`getBBox` + `isPointInFill` per label), so a fresh closure per render re-ran that pass on
     * every hover change.
     */
    const fillForCode = useCallback(
        (code: string) => {
            const row = valuesByCode.get(code);
            if (!row) return scale.fillFor(0);
            return scale.fillFor(
                metricValue({ ordersCount: row.orders, revenueMinor: row.revenue, customersCount: row.customers }, metric),
            );
        },
        [valuesByCode, scale, metric],
    );

    const onPointerMove = useCallback(
        (event: React.PointerEvent<SVGSVGElement>) => pointerStore.set(event.clientX, event.clientY),
        [pointerStore],
    );

    const hovered = hoveredCode ? valuesByCode.get(hoveredCode) : null;

    return (
        <div className="flex flex-col gap-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <KpiTile
                    label={t("totalOrders")}
                    value={data?.totals.ordersCount ?? 0}
                    formatAs="number"
                    locale={locale}
                    isPending={isPending}
                    isError={isError}
                />
                <KpiTile
                    label={t("totalRevenue")}
                    value={data?.totals.revenueMinor ?? 0}
                    formatAs="money"
                    locale={locale}
                    isPending={isPending}
                    isError={isError}
                />
                <KpiTile
                    label={t("totalCustomers")}
                    value={data?.totals.customersCount ?? 0}
                    formatAs="number"
                    locale={locale}
                    isPending={isPending}
                    isError={isError}
                />
            </div>

            {/** One card for the map, its legend and the province ranking: three parts of one answer. */}
            <div className="grid grid-cols-1 items-stretch overflow-hidden rounded-lg border bg-card xl:grid-cols-3">
                <motion.div
                    key="country"
                    variants={svgVariants}
                    initial="initial"
                    animate="animate"
                    exit="exit"
                    transition={{ duration: SVG_CROSSFADE_DURATION }}
                    className="relative xl:col-span-2"
                >
                    {isPending ? (
                        <Skeleton className="aspect-[1.1/1] w-full md:aspect-auto md:h-[560px]" />
                    ) : (
                        <MapZoomWrapper className="aspect-[1.1/1] rounded-none border-0 bg-transparent md:aspect-auto md:h-[560px]">
                            <MapSvg
                                fillForCode={fillForCode}
                                hoveredCode={hoveredCode}
                                onHoverChange={setHoveredCode}
                                onPointerMove={onPointerMove}
                                onSelect={onSelect}
                                locale={locale}
                            />
                        </MapZoomWrapper>
                    )}
                </motion.div>

                <div className="flex h-[560px] flex-col gap-3 border-border border-t p-3 xl:border-t-0 xl:border-s">
                    <MapLegend scale={scale} metric={metric} locale={locale} />
                    <div className="-mx-3 border-border-subtle border-t" aria-hidden="true" />
                    <TopProvinceList data={data} metric={metric} locale={locale} onSelect={onSelect} />
                </div>
            </div>

            {hovered ? <ProvinceTooltip store={pointerStore} province={hovered} locale={locale} /> : null}
        </div>
    );
}

/**
 * The only part of the country view that follows the pointer, so it alone subscribes to the
 * frame-coalesced pointer store — the map, tiles, and list never re-render on mouse movement.
 */
function ProvinceTooltip({
    store,
    province,
    locale,
}: {
    store: PointerStore;
    province: { orders: number; revenue: number; customers: number; name: { fa: string; en: string } };
    locale: Locale;
}) {
    const t = useTranslations("OrdersMap");
    const pointer = usePointerPosition(store);
    if (pointer === null) return null;
    return (
        <MapTooltip position={pointer}>
            <div className="flex flex-col gap-0.5">
                <span className="font-medium">{province.name[locale]}</span>
                <span className="text-muted-foreground">
                    {t("totalOrders")}: {formatNumber(province.orders, locale)}
                </span>
                <span className="text-muted-foreground">
                    {t("totalRevenue")}: {formatMoney(province.revenue, locale)}
                </span>
                <span className="text-muted-foreground">
                    {t("totalCustomers")}: {formatNumber(province.customers, locale)}
                </span>
                <span className="text-muted-foreground italic">{t("tooltipHint")}</span>
            </div>
        </MapTooltip>
    );
}

/** Memoised: hover changes re-render the country view but never change this list's inputs. */
const TopProvinceList = memo(function TopProvinceList({
    data,
    metric,
    locale,
    onSelect,
}: {
    data: AdminRegionalCountry | undefined;
    metric: HeatmapMetric;
    locale: Locale;
    onSelect: (code: string) => void;
}) {
    const rows = useMemo(
        () => (data ? [...data.rows].sort((a, b) => metricValue(b, metric) - metricValue(a, metric)) : []),
        [data, metric],
    );
    if (!data) return null;
    const max = Math.max(...rows.map((r) => metricValue(r, metric)), 1);

    return (
        <div className="-mx-3 flex min-h-0 flex-1 flex-col overflow-hidden">
            <ScrollArea className="h-full">
                <motion.ul className="flex flex-col gap-2 p-3" variants={listVariants} initial="hidden" animate="show">
                    {rows.map((row) => {
                        const value = metricValue(row, metric);
                        const percent = (value / max) * 100;
                        const formatted = metric === "revenue" ? formatMoney(value, locale) : formatNumber(value, locale);
                        return (
                            <motion.li
                                key={row.code}
                                variants={itemVariants}
                                className="flex cursor-pointer flex-col gap-1 rounded p-1.5 transition-colors hover:bg-accent"
                                onClick={() => onSelect(row.code)}
                            >
                                <div className="flex items-center justify-between gap-2 text-meta">
                                    <span className="truncate font-medium">{row.name[locale]}</span>
                                    <span className="shrink-0 tabular-nums">{formatted}</span>
                                </div>
                                <div className="h-1 w-full overflow-hidden rounded-full bg-muted">
                                    <div className="h-full bg-chart-1" style={{ width: `${percent}%` }} />
                                </div>
                            </motion.li>
                        );
                    })}
                </motion.ul>
            </ScrollArea>
        </div>
    );
});
