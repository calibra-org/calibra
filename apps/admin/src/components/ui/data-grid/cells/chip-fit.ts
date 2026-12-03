/**
 * How many whole chips of a list cell fit on its one line (CELLS.md kind 10). Pure, so the cell's
 * layout rule is testable without a browser: the cell measures, this decides, the cell renders
 * exactly the decision. A chip is either shown whole or not at all; the one exception is a first
 * chip too wide for the cell on its own, which ellipsizes (`squeeze`) ahead of the «+N» counter.
 */

export interface ChipFitInput {
    /** The cell's content width in px. */
    available: number;
    /** Each chip's natural (unclipped) width in px, in display order. */
    widths: readonly number[];
    /** The gap between chips (and before the counter) in px. */
    gap: number;
    /** The «+N» counter chip's width in px (measured at the widest N it can show). */
    counterWidth: number;
}

export interface ChipFit {
    /** How many chips render, from the start of the list. */
    shown: number;
    /** How many collapse into the «+N» counter (0: no counter). */
    hidden: number;
    /** The first chip must shrink and ellipsize: not even one whole chip fits. */
    squeeze: boolean;
}

/** Sub-pixel slack: measured widths are fractional, and a 0.3px "overflow" is not a clip. */
const EPSILON = 0.5;

export function fitChips({ available, widths, gap, counterWidth }: ChipFitInput): ChipFit {
    const count = widths.length;
    if (count === 0) return { shown: 0, hidden: 0, squeeze: false };
    const room = available + EPSILON;
    let run = 0;
    /** `prefix[k]` is the width of the first `k` chips with the gaps between them. */
    const prefix: number[] = [0];
    for (let index = 0; index < count; index += 1) {
        run += (index === 0 ? 0 : gap) + Math.max(0, widths[index] ?? 0);
        prefix.push(run);
    }
    if ((prefix[count] ?? 0) <= room) return { shown: count, hidden: 0, squeeze: false };
    for (let shown = count - 1; shown >= 1; shown -= 1) {
        if ((prefix[shown] ?? 0) + gap + counterWidth <= room) return { shown, hidden: count - shown, squeeze: false };
    }
    return { shown: 1, hidden: count - 1, squeeze: true };
}

/** Two fits are the same layout (skips a re-render when a resize changes nothing visible). */
export function sameChipFit(a: ChipFit, b: ChipFit): boolean {
    return a.shown === b.shown && a.hidden === b.hidden && a.squeeze === b.squeeze;
}
