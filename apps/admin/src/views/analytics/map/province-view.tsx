"use client";

import type { Locale } from "@raayti/shared/i18n";
import { ChevronLeft } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useMemo, useState } from "react";

import { SegmentedControl, SegmentedControlItem } from "#/components/ui/segmented-control";
import { Skeleton } from "#/components/ui/skeleton";
import { formatMoney, formatNumber } from "#/lib/format";
import type { AdminRegionalCounty, AdminRegionalProvinceDetail } from "#/lib/types";

import { CountyList } from "./county-list";
import { countyKey, countyLabel } from "./county-names";
import { buildHeatmapScale, type HeatmapMetric, metricValue } from "./heatmap-scale";
import { KpiTile } from "./kpi-tile";
import { MapLegend } from "./map-legend";
import { useMapPalette } from "./map-theme";
import { MapTooltip } from "./map-tooltip";
import { MapZoomWrapper } from "./map-zoom-wrapper";
import { SVG_CROSSFADE_DURATION, svgVariants } from "./motion-variants";
import { type PointerStore, usePointerPosition, usePointerStore } from "./pointer-store";
import { ProvinceSvg } from "./province-svg";
import { TopProductsList } from "./top-products-list";

interface ProvinceViewProps {
    code: string;
    data: AdminRegionalProvinceDetail | undefined;
    isPending: boolean;
    isError: boolean;
    metric: HeatmapMetric;
    onBack: () => void;
    locale: Locale;
}

/** Which list sits beside the province map. */
type SidePanel = "counties" | "products";

/**
 * Province-mode panel: a large highlighted silhouette of the selected province (the destination
 * side of the country↔province `layoutId` morph), three KPI tiles, a top-products list, and the
 * top-cities mini-list with seeded/unmatched flagging.
 */
export function ProvinceView({ code, data, isPending, isError, metric, onBack, locale }: ProvinceViewProps) {
    const t = useTranslations("OrdersMap");
    const [side, setSide] = useState<SidePanel>("counties");
    const tCommon = useTranslations("Common");
    const reduce = useReducedMotion();

    useEffect(() => {
        function onKey(e: KeyboardEvent) {
            if (e.key === "Escape") onBack();
        }
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [onBack]);

    const palette = useMapPalette();
    const scale = useMemo(() => {
        if (!data) return buildHeatmapScale([], metric, palette);
        const values = data.counties.map((c) => metricValue(c, metric));
        return buildHeatmapScale(values, metric, palette);
    }, [data, metric, palette]);

    const [hoveredCounty, setHoveredCounty] = useState<AdminRegionalCounty | null>(null);
    const pointerStore = usePointerStore();

    /**
     * Stable counties array for `ProvinceSvg` — only changes when `data.counties` does.
     * Without this, every parent re-render (e.g. from `setPointer`) creates a new array
     * reference, which cascades through `ProvinceSvg`'s `useMemo`s and triggers a render loop
     * with the contrast-pass `useEffect`.
     */
    const childCounties = useMemo(
        () =>
            (data?.counties ?? []).map((c) => ({
                name: c.name.fa,
                ordersCount: c.ordersCount,
                revenueMinor: c.revenueMinor,
                customersCount: c.customersCount,
                matched: c.matched,
            })),
        [data?.counties],
    );

    /**
     * Pointer moves go to a frame-coalesced store that only the tooltip subscribes to, so the
     * province view (tiles, silhouette, lists) never re-renders on mouse movement.
     */
    const onPointerMove = useCallback(
        (event: React.PointerEvent<SVGSVGElement>) => pointerStore.set(event.clientX, event.clientY),
        [pointerStore],
    );

    return (
        <motion.div
            key={`province-${code}`}
            variants={svgVariants}
            initial="initial"
            animate="animate"
            exit="exit"
            transition={{ duration: SVG_CROSSFADE_DURATION }}
            className="flex flex-col gap-4"
        >
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <KpiTile
                    label={t("totalOrders")}
                    value={data?.ordersCount ?? 0}
                    formatAs="number"
                    locale={locale}
                    isPending={isPending}
                    isError={isError}
                />
                <KpiTile
                    label={t("totalRevenue")}
                    value={data?.revenueMinor ?? 0}
                    formatAs="money"
                    locale={locale}
                    isPending={isPending}
                    isError={isError}
                />
                <KpiTile
                    label={t("totalCustomers")}
                    value={data?.customersCount ?? 0}
                    formatAs="number"
                    locale={locale}
                    isPending={isPending}
                    isError={isError}
                />
            </div>

            {/** The same single card as the country view: the province map, its legend and the county ranking. */}
            <div className="grid grid-cols-1 items-stretch overflow-hidden rounded-lg border bg-card xl:grid-cols-3">
                <div className="relative xl:col-span-2">
                    {isPending ? (
                        <Skeleton className="aspect-[1.1/1] w-full md:aspect-auto md:h-[560px]" />
                    ) : (
                        <MapZoomWrapper className="aspect-[1.1/1] rounded-none border-0 bg-transparent md:aspect-auto md:h-[560px]">
                            <ProvinceSvg
                                code={code}
                                counties={childCounties}
                                metric={metric}
                                locale={locale}
                                onCountyHover={(marker) => {
                                    if (marker === null) {
                                        setHoveredCounty(null);
                                        return;
                                    }
                                    const original = data?.counties.find((c) => countyKey(c.name.fa) === countyKey(marker.name));
                                    setHoveredCounty(original ?? null);
                                }}
                                onPointerMove={onPointerMove}
                            />
                        </MapZoomWrapper>
                    )}
                    <motion.button
                        type="button"
                        onClick={onBack}
                        whileTap={reduce ? undefined : { scale: 0.97 }}
                        className="absolute start-3 top-3 z-10 inline-flex items-center gap-1.5 rounded-md border bg-card/90 px-2.5 py-1 text-ui backdrop-blur-sm transition-colors hover:bg-accent"
                        aria-label={t("backToCountry")}
                        title={t("backToCountry")}
                    >
                        <ChevronLeft className="size-3.5 shrink-0 rtl:-scale-x-100" aria-hidden="true" />
                        <span className="whitespace-nowrap font-semibold text-foreground">{t("backToCountry")}</span>
                    </motion.button>
                    <div className="pointer-events-none absolute inset-x-0 top-3 z-10 flex justify-center">
                        <span className="rounded-md border bg-card/90 px-3 py-1 font-semibold text-foreground text-ui backdrop-blur-sm">
                            {data?.name[locale] ?? code}
                        </span>
                    </div>
                    {hoveredCounty !== null ? (
                        <CountyTooltip store={pointerStore} county={hoveredCounty} locale={locale} />
                    ) : null}
                </div>

                <div className="flex h-[560px] flex-col gap-3 border-border border-t p-3 xl:border-t-0 xl:border-s">
                    <MapLegend scale={scale} metric={metric} locale={locale} />
                    <div className="-mx-3 border-border-subtle border-t" aria-hidden="true" />
                    {/** One list beside the map at a time: where in the province, or what sells there. */}
                    <SegmentedControl
                        size="sm"
                        aria-label={t("sidePanelLabel")}
                        value={side}
                        onValueChange={(next) => setSide(next as SidePanel)}
                        className="self-start"
                    >
                        <SegmentedControlItem value="counties">{t("sideCounties")}</SegmentedControlItem>
                        <SegmentedControlItem value="products">{t("sideTopProducts")}</SegmentedControlItem>
                    </SegmentedControl>
                    {isPending ? (
                        <Skeleton className="flex min-h-0 flex-1 rounded-lg" />
                    ) : isError ? (
                        <div className="flex min-h-0 flex-1 items-center justify-center">
                            <p className="text-muted-foreground text-meta">{tCommon("errorLoading")}</p>
                        </div>
                    ) : side === "counties" ? (
                        <CountyList counties={data?.counties ?? []} metric={metric} locale={locale} />
                    ) : (
                        <TopProductsList products={data?.topProducts ?? []} locale={locale} />
                    )}
                </div>
            </div>
        </motion.div>
    );
}

/** The only part of the province view that follows the pointer — it alone subscribes to the pointer store. */
function CountyTooltip({ store, county, locale }: { store: PointerStore; county: AdminRegionalCounty; locale: Locale }) {
    const t = useTranslations("OrdersMap");
    const pointer = usePointerPosition(store);
    if (pointer === null) return null;
    return (
        <MapTooltip position={pointer}>
            <div className="flex flex-col gap-0.5">
                <span className="font-medium">{countyLabel(county.name, locale)}</span>
                <span className="text-muted-foreground">
                    {t("totalOrders")}: {formatNumber(county.ordersCount, locale)}
                </span>
                <span className="text-muted-foreground">
                    {t("totalRevenue")}: {formatMoney(county.revenueMinor, locale)}
                </span>
                <span className="text-muted-foreground">
                    {t("totalCustomers")}: {formatNumber(county.customersCount, locale)}
                </span>
                {!county.matched ? <span className="text-muted-foreground italic">{t("unmatchedCounty")}</span> : null}
            </div>
        </MapTooltip>
    );
}
