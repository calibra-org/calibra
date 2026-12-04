/**
 * Chart geometry for the hand-drawn SVGs, ported from `apps/admin/src/views/dashboard/dashboard-lib.ts`
 * (`niceScale`, `sparklinePoints`) and `sales-trend-chart.tsx` (`linePath`). One change: a sparkline
 * here takes an explicit value domain, so its "before" and "after" lines share one scale and the
 * after line differs only in its last segment, the way the real tile looks a second later.
 */

export type Point = [number, number];

/**
 * A "nice" axis maximum and step for values up to `max` with about `ticks` gridlines: 1, 2, 2.5 or 5
 * times a power of ten, so the labels read as round numbers.
 */
export function niceScale(max: number, ticks = 4): { max: number; step: number } {
    if (!(max > 0)) return { max: 1, step: 1 };
    const rough = max / ticks;
    const power = 10 ** Math.floor(Math.log10(rough));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((candidate) => candidate >= rough) ?? 10 * power;
    return { max: Math.ceil(max / step) * step, step };
}

/** Points of a sparkline in a `width × height` box (y grows down) over `domain`; mid-height when flat. */
export function sparklinePoints(
    values: readonly number[],
    width: number,
    height: number,
    domain: { min: number; max: number },
    inset = 2,
): Point[] {
    const span = domain.max - domain.min;
    const stepX = values.length > 1 ? (width - inset * 2) / (values.length - 1) : 0;
    return values.map((value, index) => [
        inset + index * stepX,
        span === 0 ? height / 2 : inset + (1 - (value - domain.min) / span) * (height - inset * 2),
    ]);
}

/** The value domain covering every series given (min and max over all of them). */
export function domainOf(...series: (readonly number[])[]): { min: number; max: number } {
    const all = series.flat();
    return { min: Math.min(...all), max: Math.max(...all) };
}

/** `M x,y L x,y …` with one decimal. */
export function linePath(points: readonly Point[]): string {
    return points.map(([x, y], index) => `${index === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
}

/** A polyline's `points` attribute with one decimal. */
export function polylinePoints(points: readonly Point[]): string {
    return points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
}
