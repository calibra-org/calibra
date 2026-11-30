/**
 * `srcSet` trimming for `next/image` with a `sizes` attribute. Next lists EVERY configured width
 * whenever `sizes` is set (13 here), even for a 64px thumbnail, and each entry repeats the full
 * optimizer URL: on a card-heavy page that was ~260 KB of HTML. The browser only ever picks a
 * width between the smallest slot at 1x and the largest slot at the device pixel ratio, so the
 * rest can go. Pure.
 */

/** The viewport widths a `sizes` media list is evaluated over by default (phone → large desktop). */
const VIEWPORT = { min: 320, max: 1920 };

/** The viewport band an image can be shown in (an art-directed `<source>` narrows it). */
export interface Viewport {
    min: number;
    max: number;
}

interface SlotRange {
    min: number;
    max: number;
}

/**
 * A `sizes` length (`64px`, `22vw`, `calc(100vw - 48px)`) as CSS pixels at both ends of
 * `[lo, hi]`, or `null` if unsupported.
 */
function lengthRange(length: string, lo: number, hi: number): SlotRange | null {
    const calc = /^calc\(\s*(\d+(?:\.\d+)?)vw\s*-\s*(\d+(?:\.\d+)?)px\s*\)$/.exec(length);
    if (calc) {
        const [vw, px] = [Number(calc[1]), Number(calc[2])];
        return { min: Math.max(0, (lo * vw) / 100 - px), max: Math.max(0, (hi * vw) / 100 - px) };
    }
    const px = /^(\d+(?:\.\d+)?)px$/.exec(length);
    if (px) return { min: Number(px[1]), max: Number(px[1]) };
    const vw = /^(\d+(?:\.\d+)?)vw$/.exec(length);
    if (vw) return { min: (lo * Number(vw[1])) / 100, max: (hi * Number(vw[1])) / 100 };
    return null;
}

/**
 * The smallest and largest slot (CSS px) a `sizes` value can produce across phone → desktop, or
 * `null` when it uses something this does not model (`max-width`, a `calc()` other than
 * `vw - px`, `em`, …): the caller then keeps the full list. Entries are matched in order, like the
 * browser does; `viewport` narrows the band (an art-directed `<source media>`).
 */
export function slotRange(sizes: string, viewport: Viewport = VIEWPORT): SlotRange | null {
    let hi = viewport.max;
    let out: SlotRange | null = null;
    const add = (range: SlotRange) => {
        out = out ? { min: Math.min(out.min, range.min), max: Math.max(out.max, range.max) } : range;
    };
    const entries = sizes
        .split(",")
        .map((entry) => entry.trim())
        .filter(Boolean);
    for (const [index, entry] of entries.entries()) {
        const conditional = /^\(\s*min-width:\s*(\d+)px\s*\)\s+(\S+)$/.exec(entry);
        if (conditional) {
            const from = Number(conditional[1]);
            if (from < hi && hi >= viewport.min) {
                const range = lengthRange(conditional[2]!, Math.max(from, viewport.min), hi);
                if (!range) return null;
                add(range);
                hi = from;
            }
            continue;
        }
        if (index !== entries.length - 1 || (entry.includes("(") && !entry.startsWith("calc("))) return null;
        if (hi < viewport.min) continue;
        const range = lengthRange(entry, viewport.min, hi);
        if (!range) return null;
        add(range);
    }
    return out;
}

/**
 * `srcSet` keeping only the widths a browser can choose for `sizes`: from the first candidate that
 * covers the smallest slot at 1x up to the first that covers the largest slot at `maxDpr`. An
 * unmodelled `sizes` or a srcSet without `w` descriptors comes back unchanged.
 */
export function trimSrcSet(
    srcSet: string | undefined,
    sizes: string | undefined,
    maxDpr = 2,
    viewport: Viewport = VIEWPORT,
): string | undefined {
    if (!srcSet || !sizes) return srcSet;
    const range = slotRange(sizes, viewport);
    if (!range) return srcSet;
    const candidates = srcSet.split(", ").map((entry) => {
        const match = /\s(\d+)w$/.exec(entry);
        return { entry, width: match ? Number(match[1]) : Number.NaN };
    });
    if (candidates.some((candidate) => !Number.isFinite(candidate.width))) return srcSet;
    const widths = candidates.map((candidate) => candidate.width);
    const at = (target: number) => {
        const hit = widths.find((width) => width >= target);
        return hit ?? widths[widths.length - 1]!;
    };
    const from = at(range.min);
    const to = at(range.max * maxDpr);
    return candidates
        .filter((candidate) => candidate.width >= from && candidate.width <= to)
        .map((candidate) => candidate.entry)
        .join(", ");
}
