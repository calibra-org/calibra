import { QUANTITY_SCALE } from "./limits";

const FRACTION_DIGITS = 3;

/**
 * Formats a milli-unit quantity for people: up to three decimals with trailing zeros dropped, the
 * locale's digits, grouping and decimal separator (`fa`: «۲٫۵», «۱٬۲۵۰»; `en`: "2.5", "1,250").
 * Exact for every integer input: the fraction is printed digit by digit, never through a float.
 */
export function formatQuantity(milli: number, locale: string): string {
    if (!Number.isSafeInteger(milli) || milli < 0) {
        throw new RangeError(`formatQuantity: ${milli} is not a non-negative safe integer`);
    }
    const whole = Math.floor(milli / QUANTITY_SCALE);
    const fraction = String(milli % QUANTITY_SCALE)
        .padStart(FRACTION_DIGITS, "0")
        .replace(/0+$/, "");
    const format = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });
    const digit = new Intl.NumberFormat(locale, { useGrouping: false });
    let text = format.format(whole);
    if (fraction) {
        const separator =
            new Intl.NumberFormat(locale, { minimumFractionDigits: 1 }).formatToParts(1.5).find((part) => part.type === "decimal")
                ?.value ?? ".";
        text += separator + [...fraction].map((char) => digit.format(Number(char))).join("");
    }
    return text;
}

const DIGIT_MAP: Record<string, string> = {};
"۰۱۲۳۴۵۶۷۸۹".split("").forEach((char, index) => (DIGIT_MAP[char] = String(index)));
"٠١٢٣٤٥٦٧٨٩".split("").forEach((char, index) => (DIGIT_MAP[char] = String(index)));

/**
 * Reads a typed quantity into milli-units: Persian, Arabic-Indic or ASCII digits, «٫», «.» or «/»
 * as the decimal separator, grouping marks («٬», «,») and spaces ignored. At most three decimals.
 * Answers `null` for anything else (empty, negative, letters, two separators, a fourth decimal).
 * Range checks are {@link validateInvoiceInput}'s job.
 */
export function parseQuantity(text: string): number | null {
    let normalized = "";
    for (const char of text.trim()) {
        if (DIGIT_MAP[char] !== undefined) normalized += DIGIT_MAP[char];
        else if (char === "٫" || char === "/" || char === ".") normalized += ".";
        else if (char === "٬" || char === "," || /\s/.test(char)) continue;
        else normalized += char;
    }
    const match = /^(\d+)(?:\.(\d{0,3}))?$/.exec(normalized);
    if (!match || match[1]!.length > 12) return null;
    const whole = Number(match[1]);
    const fraction = Number((match[2] ?? "").padEnd(FRACTION_DIGITS, "0"));
    const milli = whole * QUANTITY_SCALE + fraction;
    return Number.isSafeInteger(milli) ? milli : null;
}
