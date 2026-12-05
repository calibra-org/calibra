import { toEnglishDigits } from "./digits";

/**
 * The local `09xxxxxxxxx` form of an Iranian mobile typed any way (Persian, Arabic-Indic or Latin
 * digits; spaces, dashes, brackets; `+98`, `0098`, `98` or no prefix), or `null` when it is not one.
 * A copy of the API's `normalizeIranianMobile` (`apps/api/app/services/messaging/phone.ts`), which
 * stays the authority: front ends use this only to answer an obvious typo without a round trip and
 * to send one spelling.
 */
export function normalizeIranianMobile(input: string | null | undefined): string | null {
    if (typeof input !== "string") return null;
    let digits = toEnglishDigits(input).replace(/[\s\-().]/g, "");
    if (digits.startsWith("+")) digits = digits.slice(1);
    if (!/^\d+$/.test(digits)) return null;
    if (digits.startsWith("0098")) digits = digits.slice(4);
    else if (digits.startsWith("98") && digits.length === 12) digits = digits.slice(2);
    else if (digits.startsWith("0")) digits = digits.slice(1);
    if (!/^9\d{9}$/.test(digits)) return null;
    return `0${digits}`;
}
