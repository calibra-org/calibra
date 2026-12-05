import type { ScriptBeat } from "#/lib/in-view-script";

/**
 * Chapter 3's shipping script (craft §2.6 ۳٫۰), in ms after 40% of the shot is visible: a customer
 * books a delivery slot at checkout and the shop's SMS goes out. It holds on the booked slot and the
 * delivered message, so the still frame (reduced motion, the visual baselines) shows both claims.
 *
 * - `day` 400: Saturday's card takes the checked edge from Thursday, the first open day; the windows
 *   fade out with it;
 * - `windows` 600: Saturday's four windows rise back in, 60 ms apart; the evening one says it is full
 *   and the afternoon one that two seats are left;
 * - `pick` 1600: the noon window is booked (its radio fills in the shop's colour);
 * - `sms` 2300: the order confirmation lands on top of the messages log, «در صف»;
 * - `delivered` 3500: the operator's report comes back and the pill turns «تحویل‌شده».
 */
export const SHIPPING_BEATS: readonly ScriptBeat[] = [
    { step: "day", at: 400 },
    { step: "windows", at: 600 },
    { step: "pick", at: 1600 },
    { step: "sms", at: 2300 },
    { step: "delivered", at: 3500 },
];

/** The windows' entrance stagger (ms per window) and duration, from `windows`. */
export const WINDOW_STAGGER_MS = 60;
export const WINDOW_RISE_MS = 300;
