/**
 * Iranian mobile normalisation for outbound SMS. Shoppers type numbers every possible way —
 * `۰۹۱۲ ۱۲۳ ۴۵۶۷`, `+98 912…`, `0098912…`, `98912…`, `912…` — while every Iranian gateway wants
 * the same 11-digit local form (`09121234567`). This module is the single place that mapping
 * happens, so providers never see anything else.
 */

const PERSIAN_ZERO = 0x06f0;
const ARABIC_ZERO = 0x0660;

/** Persian (۰-۹) and Arabic-Indic (٠-٩) digits → ASCII. Other characters pass through. */
export function toLatinDigits(input: string): string {
    let out = "";
    for (const char of input) {
        const code = char.charCodeAt(0);
        if (code >= PERSIAN_ZERO && code <= PERSIAN_ZERO + 9) out += String(code - PERSIAN_ZERO);
        else if (code >= ARABIC_ZERO && code <= ARABIC_ZERO + 9) out += String(code - ARABIC_ZERO);
        else out += char;
    }
    return out;
}

/**
 * Returns the local `09xxxxxxxxx` form, or `null` when the input is not an Iranian mobile number
 * (landlines and foreign numbers are rejected — Iranian gateways only deliver to `9xx` mobiles).
 */
export function normalizeIranianMobile(input: string | null | undefined): string | null {
    if (typeof input !== "string") return null;
    let digits = toLatinDigits(input).replace(/[\s\-().]/g, "");
    if (digits.startsWith("+")) digits = digits.slice(1);
    if (!/^\d+$/.test(digits)) return null;
    if (digits.startsWith("0098")) digits = digits.slice(4);
    else if (digits.startsWith("98") && digits.length === 12) digits = digits.slice(2);
    else if (digits.startsWith("0")) digits = digits.slice(1);
    if (!/^9\d{9}$/.test(digits)) return null;
    return `0${digits}`;
}

/** `09121234567` → `+989121234567`. */
export function toE164(localMobile: string): string {
    return `+98${localMobile.slice(1)}`;
}

/** Masks the middle of a phone or the local part of an email for logs and admin lists. */
export function maskRecipient(recipient: string): string {
    if (recipient.includes("@")) {
        const [local, domain] = recipient.split("@");
        const head = local.slice(0, Math.min(2, local.length));
        return `${head}${"*".repeat(Math.max(1, local.length - head.length))}@${domain}`;
    }
    if (recipient.length <= 6) return "*".repeat(recipient.length);
    return `${recipient.slice(0, 4)}${"*".repeat(recipient.length - 7)}${recipient.slice(-3)}`;
}
