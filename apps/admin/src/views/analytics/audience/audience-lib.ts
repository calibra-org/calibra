import type { ComponentType, SVGProps } from "react";

import { Mail, Monitor, MousePointerClick, Search, Smartphone, Store, Tablet, Users, Link2 } from "#/icons";

/**
 * Pure helpers + fixed encodings for the Audience report. Series colours follow the entity, never
 * its rank (dataviz rule): mobile is always the `--chart-device-mobile` blue, whatever its share.
 */

export type DeviceKey = "mobile" | "desktop" | "tablet";

/** Fixed display order: the share bar, legend, trend bands and tables all read mobile → desktop → tablet. */
export const DEVICE_ORDER: DeviceKey[] = ["mobile", "desktop", "tablet"];

export const DEVICE_COLOR: Record<DeviceKey, string> = {
    mobile: "hsl(var(--chart-device-mobile))",
    desktop: "hsl(var(--chart-device-desktop))",
    tablet: "hsl(var(--chart-device-tablet))",
};

export const DEVICE_ICON: Record<DeviceKey, ComponentType<SVGProps<SVGSVGElement>>> = {
    mobile: Smartphone,
    desktop: Monitor,
    tablet: Tablet,
};

export const AUDIENCE_COLOR = { member: "hsl(var(--chart-audience-member))", guest: "hsl(var(--chart-audience-guest))" } as const;
export const VISITOR_COLOR = { new: "hsl(var(--chart-visitor-new))", returning: "hsl(var(--chart-visitor-returning))" } as const;

export const SOURCE_ICON: Record<string, ComponentType<SVGProps<SVGSVGElement>>> = {
    direct: MousePointerClick,
    search: Search,
    social: Users,
    marketplace: Store,
    campaign: Mail,
    referral: Link2,
};

export function isDeviceKey(value: string): value is DeviceKey {
    return value === "mobile" || value === "desktop" || value === "tablet";
}

/** A share (`0..1`) as percent units for `formatPercent`. */
export const pct = (share: number) => share * 100;

/**
 * Split a whole into segments whose rounded percents add up to exactly 100 (largest remainder),
 * so the labels on a share bar never read 81% + 15% + 5% = 101%.
 */
export function roundedShares(values: number[]): number[] {
    const total = values.reduce((sum, value) => sum + value, 0);
    if (total <= 0) return values.map(() => 0);
    const exact = values.map((value) => (value / total) * 100);
    const floors = exact.map(Math.floor);
    let remaining = 100 - floors.reduce((sum, value) => sum + value, 0);
    const order = exact.map((value, index) => ({ index, rest: value - Math.floor(value) })).sort((a, b) => b.rest - a.rest);
    for (const { index } of order) {
        if (remaining <= 0) break;
        floors[index] = floors[index]! + 1;
        remaining -= 1;
    }
    return floors;
}

/** Interval points → per-period device shares (`0..1`) for the 100% stacked trend. */
export function deviceShareSeries(
    points: Array<{ date: string; date_end?: string; mobile: number; desktop: number; tablet: number; sessions: number }>,
): Array<{ date: string; date_end?: string; sessions: number; mobile: number; desktop: number; tablet: number }> {
    return points.map((point) => {
        const total = point.mobile + point.desktop + point.tablet;
        const share = (value: number) => (total > 0 ? value / total : 0);
        return {
            date: point.date,
            date_end: point.date_end,
            sessions: total,
            mobile: share(point.mobile),
            desktop: share(point.desktop),
            tablet: share(point.tablet),
        };
    });
}

/** A storefront path for display: `/` is the home page, everything else as stored (already decoded). */
export function displayPath(path: string, homeLabel: string): string {
    return path === "/" ? homeLabel : path;
}

/** Relative change in percent for a KPI delta, or `undefined` when there is no comparison. */
export function percentDelta(current: number, prior: number | undefined): number | undefined {
    if (prior === undefined) return undefined;
    if (prior === 0) return current === 0 ? 0 : 100;
    return Math.round(((current - prior) / prior) * 1000) / 10;
}
