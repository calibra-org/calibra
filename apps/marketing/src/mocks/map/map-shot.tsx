import { formatPercent } from "@raayti/shared/format";
import type { CSSProperties, ReactNode } from "react";

import { HeroIcon } from "#/hero/hero-icon";
import { adminString, type AdminStringKey } from "#/mocks/admin-strings";
import { money, num } from "#/mocks/dashboard-format";
import { provinceNames, provinceOrders } from "#/mocks/demo-shop";

import geometry from "../../../public/data/iran-provinces.json";

import { MapCanvas } from "./map-canvas";
import { heatBands, incomingProvince, mapTotals, provinceFills, topProvinces } from "./map-data";

/** `603 539` → the box's aspect ratio and the percentage a centroid sits at. */
const [, , VIEW_W = 1, VIEW_H = 1] = geometry.viewBox.split(" ").map(Number);

/** Where a province's centroid sits in the map box, in percent (`--x`, `--y`). */
function centroidAt(code: string): CSSProperties {
    const [x = 0, y = 0] = geometry.provinces.find((province) => province.id === code)?.c ?? [];
    return { "--x": `${(x / VIEW_W) * 100}%`, "--y": `${(y / VIEW_H) * 100}%` } as CSSProperties;
}

/** Where Tehran sits: the pin and the tooltip point at it. */
const pinAt = centroidAt(incomingProvince.code);

/**
 * The ranked provinces after Tehran, named on the map itself (the admin names every province; the
 * mock names the three the side list ranks, so the map and the list answer each other). Tehran's
 * name is the tooltip's.
 */
const mapLabels = topProvinces.filter((province) => province.code !== incomingProvince.code);

/**
 * A name moved off its centroid, in px (physical: the map is geography, never mirrored). Isfahan's
 * centroid sits under Tehran's tooltip, so its name goes to the province's open north-west, beside the card.
 */
const LABEL_NUDGE: Readonly<Record<string, readonly [number, number]>> = { "IR-11": [-34, -2] };

function labelAt(code: string): CSSProperties {
    const [dx = 0, dy = 0] = LABEL_NUDGE[code] ?? [];
    return { ...centroidAt(code), "--dx": `${dx}px`, "--dy": `${dy}px` } as CSSProperties;
}

/** A value the script changes, both renderings stacked in one cell (`map.css` `.map-swap`). */
function Swap({ before, after }: { before: ReactNode; after: ReactNode }) {
    return (
        <span className="map-swap grid">
            <span>{before}</span>
            <span>{after}</span>
        </span>
    );
}

/**
 * A compact KPI tile (`views/analytics/map/kpi-tile.tsx`): the label over the figure. The label is
 * the tile's `::before` (`data-label`), one element less per tile.
 */
function KpiTile({ label, children }: { label: AdminStringKey; children: ReactNode }) {
    return (
        <div className="map-kpi font-semibold text-foreground-heading text-heading tabular-nums" data-label={adminString(label)}>
            {children}
        </div>
    );
}

/** A legend band's label (`map-legend.tsx`): one figure, or «from – to». */
const bandLabel = (from: number, to: number) => (from === to ? num(from) : `${num(from)} – ${num(to)}`);

/**
 * Chapter 4's shot (PLAN §3.1 row 8, craft §2.6 ۴٫۰): the admin's orders map
 * (`views/analytics/map/country-view.tsx`) for «دانه و دم». Three KPI tiles over one card: Iran's 31
 * provinces on the sequential violet ramp (an activity scale inside the product), the quantile
 * legend and the provinces ranked by orders with their bars. The paths come from the map island
 * (`map-canvas.tsx`, fetched near the viewport); everything else is server markup. Order #1048
 * lands in Tehran during the script, and a tooltip pins there (`beats.ts`, `map.css`). From 1024 up
 * the map well also carries the admin's zoom control (`map-zoom-wrapper.tsx`, at rest at ۱۰۰٪) at its
 * top-end corner and the names of the side list's other three provinces, which fill in with the map.
 *
 * The content fills the panel at every width (the stage keeps its fades to a narrow edge band), so
 * the list is never cropped. Under 768 it is one card: the map over its legend.
 */
export function MapShot() {
    const tehranRow = provinceOrders[incomingProvince.code];
    return (
        <div data-admin-mock="" className="map flex h-full w-full flex-col gap-4 bg-card px-8 pt-7 max-md:px-4 max-md:pt-4">
            <div className="map-kpis grid grid-cols-3 gap-4">
                <KpiTile label="OrdersMap.totalOrders">
                    <Swap before={num(mapTotals.orders.before)} after={num(mapTotals.orders.after)} />
                </KpiTile>
                <KpiTile label="OrdersMap.totalRevenue">
                    <Swap before={money(mapTotals.revenue.before)} after={money(mapTotals.revenue.after)} />
                </KpiTile>
                <KpiTile label="OrdersMap.totalCustomers">{num(mapTotals.customers)}</KpiTile>
            </div>

            <div className="map-card grid rounded-lg border border-border">
                <div className="map-area relative">
                    <div className="map-box relative" style={{ aspectRatio: `${VIEW_W} / ${VIEW_H}` }}>
                        <MapCanvas fills={provinceFills} viewBox={geometry.viewBox} />
                        {mapLabels.map((province) => (
                            <span key={province.code} className="map-label" style={labelAt(province.code)}>
                                {province.name}
                            </span>
                        ))}
                        <span className="map-pin" style={pinAt} />
                        <span
                            className="map-tip"
                            style={pinAt}
                            data-orders={`${adminString("OrdersMap.totalOrders")}: ${num(incomingProvince.after)}`}
                            data-revenue={`${adminString("OrdersMap.totalRevenue")}: ${money(tehranRow?.revenue ?? 0)}`}
                        >
                            {provinceNames[incomingProvince.code]}
                        </span>
                    </div>
                    <span className="map-zoom absolute end-2 top-2 flex h-9 items-center gap-1 rounded-md border border-border bg-background p-1 text-muted-foreground">
                        <HeroIcon name="minus" className="mx-1.5 size-3.5" />
                        <span className="px-2 text-micro tabular-nums">{formatPercent(100, "fa", 0)}</span>
                        <HeroIcon name="plus" className="mx-1.5 size-3.5" />
                    </span>
                </div>

                <div className="map-side flex flex-col gap-3 border-border border-s p-3">
                    <p className="font-medium text-meta text-card-foreground">{adminString("OrdersMap.legendTitle")}</p>
                    <ul className="map-legend flex flex-col gap-1">
                        {heatBands.map((band) => (
                            <li key={band.step} data-step={band.step}>
                                {bandLabel(band.from, band.to)}
                            </li>
                        ))}
                        <li data-step={0}>{adminString("OrdersMap.emptyProvince")}</li>
                    </ul>
                    <ul className="map-list flex flex-col gap-2 border-border-subtle border-t pt-3">
                        {topProvinces.map((province) => (
                            <li key={province.code} style={{ "--share": province.share } as CSSProperties}>
                                <span className="truncate font-medium">{province.name}</span>
                                {province.code === incomingProvince.code ? (
                                    <Swap before={num(incomingProvince.before)} after={num(incomingProvince.after)} />
                                ) : (
                                    <span>{num(province.orders)}</span>
                                )}
                            </li>
                        ))}
                    </ul>
                </div>
            </div>
        </div>
    );
}
