/**
 * Contact values a merchant types (support phones, a support email): normalized once on write so
 * renderers only format, never parse. Persian and Arabic-Indic digits are read as ASCII.
 */

/** Persian (۰–۹) and Arabic-Indic (٠–٩) digits → ASCII. */
export function asciiDigits(raw: string): string {
    return raw
        .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
        .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
}

/** Separators people type inside a phone number. */
const PHONE_SEPARATORS = /[\s\-().‌‏‎ /]/g;

/** Longest raw phone input looked at (anything longer is refused before any work). */
const MAX_PHONE_INPUT = 32;

/**
 * A phone number as dialable digits: `09121234567`, `02161930000`, a short service number
 * (`1690`, 4–8 digits), or an international `+<country><number>` (Iranian `+98…` / `0098…` folded to
 * the national `0…` form). Returns `null` for anything else (letters, too short, too long).
 */
export function normalizePhone(raw: unknown): string | null {
    if (typeof raw !== "string" || raw.length > MAX_PHONE_INPUT) return null;
    let value = asciiDigits(raw.trim()).replace(PHONE_SEPARATORS, "");
    if (value.startsWith("00")) value = `+${value.slice(2)}`;
    if (value.startsWith("+98")) value = `0${value.slice(3)}`;
    if (/^\+[1-9]\d{6,14}$/.test(value)) return value;
    if (!/^\d+$/.test(value)) return null;
    if (/^9\d{9}$/.test(value)) return `0${value}`;
    if (/^0\d{10}$/.test(value)) return value;
    if (/^[1-9]\d{3,7}$/.test(value)) return value;
    return null;
}

/**
 * How a normalized phone reads: mobiles `0912 123 4567`, landlines `021-6193 0000`, everything else
 * as is. Digits stay ASCII; the renderer localizes them.
 */
export function formatPhone(phone: string): string {
    if (/^09\d{9}$/.test(phone)) return `${phone.slice(0, 4)} ${phone.slice(4, 7)} ${phone.slice(7)}`;
    if (/^0\d{10}$/.test(phone)) return `${phone.slice(0, 3)}-${phone.slice(3, 7)} ${phone.slice(7)}`;
    return phone;
}

/** The `tel:` URI of a normalized phone. */
export function phoneHref(phone: string): string {
    return `tel:${phone}`;
}

/** Longest email accepted (RFC 5321 path limit). */
const MAX_EMAIL = 254;

/**
 * A support email: one `local@domain.tld`, no spaces, no quotes, no comments, a domain with a dot
 * and only LDH labels. The domain is lower-cased. Returns `null` for anything else.
 */
export function normalizeEmail(raw: unknown): string | null {
    if (typeof raw !== "string") return null;
    const value = raw.trim();
    if (value.length === 0 || value.length > MAX_EMAIL) return null;
    const at = value.lastIndexOf("@");
    if (at <= 0 || at !== value.indexOf("@")) return null;
    const local = value.slice(0, at);
    const domain = value.slice(at + 1).toLowerCase();
    if (local.length > 64 || !/^[A-Za-z0-9!#$%&'*+/=?^_`{|}~.-]+$/.test(local)) return null;
    if (local.startsWith(".") || local.endsWith(".") || local.includes("..")) return null;
    const labels = domain.split(".");
    if (labels.length < 2) return null;
    if (!labels.every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) return null;
    if (!/^[a-z]{2,63}$/.test(labels.at(-1)!)) return null;
    return `${local}@${domain}`;
}
