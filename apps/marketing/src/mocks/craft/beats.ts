import type { ScriptBeat } from "#/lib/in-view-script";

/**
 * The craft band's three scripts (PLAN §3.1 row 9, §3.5), each ≤ {@link CRAFT_MAX_MS} after 40% of
 * its card is visible, once per page view, ending on a held state.
 */

/** Longest a craft card's script may run (PLAN §3.1 row 9: ≤ 3 s). */
export const CRAFT_MAX_MS = 3000;

/** The settle window of the admin's `useSettleMutation` (AGENTS.md "Settle-then-persist"), in ms. */
export const SETTLE_MS = 1200;

/**
 * «روشن و خاموش، بی‌دکمهٔ ذخیره»: the switch goes on, off and on again; «به‌زودی ذخیره می‌شود…» shows while the
 * operator fiddles, and «ذخیره شد» appears once, {@link SETTLE_MS} after the last flip (one write,
 * not three).
 */
export const AUTOSAVE_BEATS: readonly ScriptBeat[] = [
    { step: "on", at: 300 },
    { step: "off", at: 650 },
    { step: "again", at: 1000 },
    { step: "saved", at: 1000 + SETTLE_MS },
];

/** «تاریخ را فارسی بنویسید»: «هفتهٔ» is typed, then «پیش», then the field resolves it to a Jalali range. */
export const DATE_BEATS: readonly ScriptBeat[] = [
    { step: "word1", at: 300 },
    { step: "word2", at: 700 },
    { step: "resolved", at: 1200 },
];

/** «تا موجود شد، خبرش می‌رسد»: the smartwatch is restocked, the back-in-stock SMS is queued, then delivered. */
export const RESTOCK_BEATS: readonly ScriptBeat[] = [
    { step: "stock", at: 400 },
    { step: "sms", at: 1100 },
    { step: "delivered", at: 2300 },
];
