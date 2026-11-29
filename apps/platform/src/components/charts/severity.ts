import type { InfraLevel, InfraThreshold } from "#/lib/types";

/**
 * Pure severity math behind the console's threshold-aware charts. The bands themselves are never
 * defined here: every one arrives from the API (`thresholds` on a timeseries / usage payload, the
 * health `threshold`), which reads the single thresholds module the health pills use. This file
 * only answers "what level is this value", "where do the colour stops go" and "where does a breach
 * start", so the same rules drive the big charts, the facets and the sparklines.
 */

export type Severity = Exclude<InfraLevel, "unknown">;

/** Base colour of a graded series, and the reserved status tokens its breaching stretches take. */
export const SEVERITY_COLOR: Record<Severity, string> = {
    ok: "hsl(var(--chart-1))",
    warning: "hsl(var(--warning-h))",
    critical: "hsl(var(--danger-h))",
};

/** `above`: value ≥ critical → critical, ≥ warning → warning. `below` mirrors it (lower is worse). */
export function levelOf(value: number | null | undefined, band: InfraThreshold | undefined): InfraLevel {
    if (value === null || value === undefined || !Number.isFinite(value)) return "unknown";
    if (!band) return "ok";
    if (band.direction === "below") {
        if (value < band.critical) return "critical";
        if (value < band.warning) return "warning";
        return "ok";
    }
    if (value >= band.critical) return "critical";
    if (value >= band.warning) return "warning";
    return "ok";
}

const RANK: Record<InfraLevel, number> = { unknown: 0, ok: 1, warning: 2, critical: 3 };

/** The worse of two levels. */
export function worse(a: InfraLevel, b: InfraLevel): InfraLevel {
    return RANK[a] >= RANK[b] ? a : b;
}

/** The band for `key`, if the payload carries one. */
export function bandFor(thresholds: readonly InfraThreshold[] | undefined, key: string): InfraThreshold | undefined {
    return thresholds?.find((t) => t.key === key);
}

/** Same band, every number passed through `transform` (a chart that rescales its series). */
export function scaleBand(band: InfraThreshold | undefined, transform?: (v: number) => number): InfraThreshold | undefined {
    if (!band || !transform) return band;
    return { ...band, warning: transform(band.warning), critical: transform(band.critical) };
}

export interface GradientStop {
    /** 0 (top of the plot) → 1 (bottom). */
    offset: number;
    level: Severity;
}

/**
 * Hard colour stops for a vertical gradient spanning the plot, from pixel `top` to `bottom`, given
 * a value → pixel `scale`. The segment of the line that sits past a threshold takes that level's
 * colour; the rest keeps the base colour. Each level is a pair of stops at the same offset, so the
 * colour changes exactly where the line crosses the reference line (no blend).
 */
export function gradientStops(band: InfraThreshold, scale: (v: number) => number, top: number, bottom: number): GradientStop[] {
    const span = bottom - top;
    if (!(span > 0)) return [{ offset: 0, level: "ok" }];
    const at = (v: number) => Math.min(1, Math.max(0, (scale(v) - top) / span));
    const warn = at(band.warning);
    const crit = at(band.critical);
    if (band.direction === "below") {
        return [
            { offset: 0, level: "ok" },
            { offset: warn, level: "ok" },
            { offset: warn, level: "warning" },
            { offset: crit, level: "warning" },
            { offset: crit, level: "critical" },
            { offset: 1, level: "critical" },
        ];
    }
    return [
        { offset: 0, level: "critical" },
        { offset: crit, level: "critical" },
        { offset: crit, level: "warning" },
        { offset: warn, level: "warning" },
        { offset: warn, level: "ok" },
        { offset: 1, level: "ok" },
    ];
}

/** Consecutive ok samples needed before a new breach gets its own marker (flap suppression). */
const MIN_CALM = 2;

/**
 * Indices where a series ENTERS a worse level than the previous sample (a breach starting or
 * escalating). Markers go only there — one per incident, not one per point — so a chart that sat
 * in warning for an hour shows one marker at the moment it crossed, plus the coloured segment.
 * A gap (null) resets the run, so a breach after missing data is marked again; a value that dips
 * to ok for a single sample and straight back is one flapping incident, not two.
 */
export function breachStarts(values: ReadonlyArray<number | null | undefined>, band: InfraThreshold | undefined): number[] {
    if (!band) return [];
    const out: number[] = [];
    let previous: InfraLevel = "unknown";
    /** Samples back at ok since the last breach; a re-entry after a one-sample dip is the same flap. */
    let calm = Number.POSITIVE_INFINITY;
    values.forEach((value, index) => {
        const level = levelOf(value, band);
        const flagged = level === "warning" || level === "critical";
        if (flagged) {
            const escalated = previous === "warning" && level === "critical";
            const entered = previous !== "warning" && previous !== "critical" && calm >= MIN_CALM;
            if (escalated || entered) out.push(index);
            calm = 0;
        } else if (level === "ok") {
            calm += 1;
        } else {
            calm = Number.POSITIVE_INFINITY;
        }
        previous = level;
    });
    return out;
}

/** Worst level any sample reaches (the chart header's chip). */
export function worstOf(values: ReadonlyArray<number | null | undefined>, band: InfraThreshold | undefined): InfraLevel {
    let worst: InfraLevel = "unknown";
    for (const value of values) worst = worse(worst, levelOf(value, band));
    return worst;
}

/**
 * Top of the y-scale. A fixed `yMax` wins (ratios). Otherwise the data max, lifted to `yFloor`, and
 * — once the data reaches half the warning line — lifted past the warning line so the operator
 * sees the value approaching it. A series nowhere near its threshold keeps its own scale (the band
 * is then named in the legend with "off scale" instead of flattening the line).
 */
export function domainTop(dataMax: number, band: InfraThreshold | undefined, yMax?: number, yFloor?: number): number {
    if (yMax !== undefined) return yMax;
    let top = Math.max(dataMax, yFloor ?? 0);
    if (band && band.direction === "above" && dataMax >= band.warning * 0.5) top = Math.max(top, band.warning * 1.1);
    if (band && band.direction === "above" && dataMax >= band.critical) top = Math.max(top, band.critical * 1.05);
    return top > 0 ? niceCeil(top * 1.04) : 1;
}

/** Round up to a round step (1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8 × 10ⁿ), so the top tick is a round figure and the line never kisses the frame. */
export function niceCeil(value: number): number {
    if (!(value > 0)) return 1;
    const magnitude = 10 ** Math.floor(Math.log10(value));
    const step = [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((m) => m * magnitude >= value - 1e-12) ?? 10;
    return step * magnitude;
}

/** Whether a threshold value is drawn inside the plotted range. */
export function onScale(value: number, top: number): boolean {
    return value >= 0 && value <= top;
}
