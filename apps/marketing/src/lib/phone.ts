import { toEnglishDigits, toPersianDigits } from "@raayti/shared/digits";

/**
 * The lead form's phone rules, following the API's `apps/api/app/services/messaging/phone.ts`
 * (`normalizeIranianMobile`), which stays the authority: the server action checks a number here
 * first only so an obvious typo answers at once instead of costing a round trip. `phone.test.ts`
 * runs the three formats the PLAN's acceptance names («۰۹۱۲۱۲۳۴۵۶۷», «0912 123 4567»,
 * «+989121234567») plus the API's own cases.
 */

/** The shared copy of the API's rule (`@raayti/shared/phone`). */
export { normalizeIranianMobile } from "@raayti/shared/phone";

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
