import { toEnglishDigits, toPersianDigits } from "@raayti/shared/digits";

/**
 * The lead form's phone rules, copied from the API's `apps/api/app/services/messaging/phone.ts`
 * (`normalizeIranianMobile`), which stays the authority: the server action checks a number here
 * first only so an obvious typo answers at once instead of costing a round trip. `phone.test.ts`
 * runs the three formats the PLAN's acceptance names («۰۹۱۲۱۲۳۴۵۶۷», «0912 123 4567»,
 * «+989121234567») plus the API's own cases.
 */

/**
 * The local `09xxxxxxxxx` form of an Iranian mobile typed any way (Persian, Arabic-Indic or Latin
 * digits; spaces, dashes, brackets; `+98`, `0098`, `98` or no prefix), or `null` when it is not one.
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

/**
 * A normalised mobile as the field shows it once the visitor leaves it: Persian digits in the
 * placeholder's grouping, `۰۹۱۲ ۱۲۳ ۴۵۶۷`. The field is `dir="ltr"`, so the groups read in order.
 */
export function formatMobileForField(local: string): string {
    return toPersianDigits(`${local.slice(0, 4)} ${local.slice(4, 7)} ${local.slice(7)}`);
}

/**
 * The API's masked receipt (`maskRecipient`: the first four digits, asterisks, the last three), the
 * only shape `/start?m=` accepts, so the result page never echoes arbitrary text from its URL.
 */
const MASKED = /^09\d{2}\*{1,8}\d{3}$/;

/** The masked number in Persian digits (`۰۹۱۲****۵۶۷`), or `null` when `value` is not a receipt. */
export function readMaskedPhone(value: string | null | undefined): string | null {
    if (typeof value !== "string") return null;
    const latin = toEnglishDigits(value.trim());
    return MASKED.test(latin) ? toPersianDigits(latin) : null;
}
