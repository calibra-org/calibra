import type { ScriptBeat } from "#/lib/in-view-script";

/**
 * Chapter 4's map script (craft §2.6 ۴٫۰), in ms after 40% of the shot is visible. It holds on the
 * filled map with Tehran's tooltip pinned, so the still frame shows the heat, the legend and a
 * province's numbers at once.
 *
 * - `fill` 300: the provinces with orders fill from `--map-zero` to their ramp step, smallest count
 *   first and Tehran last, {@link FILL_STAGGER_MS} apart, {@link FILL_MS} each;
 * - `order` 1700: order #1048 lands in Tehran: a ring pulses once over the city, Tehran's row in the
 *   side list ticks ۲۱ → ۲۲ and the totals take the order;
 * - `tip` 2500: the tooltip pins over Tehran.
 */
export const MAP_BEATS: readonly ScriptBeat[] = [
    { step: "fill", at: 300 },
    { step: "order", at: 1700 },
    { step: "tip", at: 2500 },
];

export const FILL_STAGGER_MS = 25;
export const FILL_MS = 400;
/** The pulse ring's single run, from `order`. */
export const PULSE_MS = 1200;
