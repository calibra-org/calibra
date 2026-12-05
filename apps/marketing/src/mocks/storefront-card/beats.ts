import type { ScriptBeat } from "#/lib/in-view-script";

/**
 * The DM card's script (PLAN §3.1 row 4, trust §5), in ms after 40% of the card is visible. It ends
 * on «سفارش #۱۰۴۸ ثبت شد», the same order the hero just received, within 4.5 s (the last beat's
 * sheet settles at 3900 + 415 ms). Each step names what the visitor sees:
 *
 * - `tap` 600: «افزودن به سبد» is pressed (a press and a ripple);
 * - `cart` 900: the button confirms and the cart badge pops ۱ → ۳ (the French press was already in
 *   the cart; two bags of coffee join it, order #1048's lines);
 * - `checkout` 1600: the screen moves on to checkout;
 * - `otp` 2200: the six-digit code fills in, 80 ms a digit (the storefront's OTP is six digits);
 * - `verified` 2900: the number is confirmed;
 * - `pay` 3400: «پرداخت با زرین‌پال» is pressed;
 * - `done` 3900: the success sheet rises.
 */
export const DM_BEATS: readonly ScriptBeat[] = [
    { step: "tap", at: 600 },
    { step: "cart", at: 900 },
    { step: "checkout", at: 1600 },
    { step: "otp", at: 2200 },
    { step: "verified", at: 2900 },
    { step: "pay", at: 3400 },
    { step: "done", at: 3900 },
];

/** The demo checkout's code, as the storefront sends it (six digits, `otp_service.ts`). */
export const DM_OTP = "482193";

/** Sara's number on the checkout (the hero masks it as `۰۹۱۲****۵۶۷`), read left to right. */
export const DM_PHONE = "0912 345 4567";
