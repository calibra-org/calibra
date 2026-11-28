/** One step of the stair: how much of each buried layer stays visible beyond the layer above it. */
export const SHEET_PEEK_OFFSET = "1.5rem";

/** `none` (a full-width preset) can't enter `calc()`; treat it as the viewport width. */
function cssWidth(width: string): string {
    return width === "none" ? "100vw" : width;
}

/**
 * The `--sheet-peek` resting offset for a buried layer. Stacked hosts are SIBLING Base UI dialogs, so
 * Base UI sees no nesting; the stack computes the stair itself:
 *
 *     peek = levelsAbove × 1.5rem − (thisWidth − topWidth), clamped at 0
 *
 * Subtracting the width difference means a wider buried panel (36rem under 28rem) still shows exactly
 * one step, not a fat strip. Disabled below the `md` breakpoint, where panels run full-bleed and any
 * translate would just open a gap at the viewport edge.
 */
export function computeSheetPeek(levelsAbove: number, width: string, topWidth: string): string | undefined {
    if (levelsAbove <= 0) return undefined;
    return `max(0rem, calc(${levelsAbove} * ${SHEET_PEEK_OFFSET} - (${cssWidth(width)} - ${cssWidth(topWidth)})))`;
}
