import type { ScriptBeat } from "#/lib/in-view-script";

/**
 * Chapter 2's orders script (craft §2.6 ۲٫۰), in ms after 40% of the shot is visible: a partial
 * refund through the gateway, from the list, in three moves. It holds on the filled dialog, the
 * decision a shop owner makes, so the still frame (reduced motion, the visual baselines, a phone
 * that skips it) shows the chapter's floating card with its amount, not an empty list.
 *
 * - `select` 300: order #۱۰۴۶ takes the selected tint;
 * - `open` 700: the refund dialog rises 8px and fades in (`--ease-overlay`, 260 ms);
 * - `pick` 1500: one pair of earbuds is picked (0 → 1); restock turns on with it, as in the admin;
 *   the amount counts ۰ → ۷۲۰٬۰۰۰ تومان over 900 ms and the confirm button names it.
 */
export const ORDERS_BEATS: readonly ScriptBeat[] = [
    { step: "select", at: 300 },
    { step: "open", at: 700 },
    { step: "pick", at: 1500 },
];

/** How long the refund amount counts up (ms), from `pick`. */
export const REFUND_COUNT_MS = 900;
