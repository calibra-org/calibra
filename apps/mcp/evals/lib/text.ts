/**
 * Answer normalization for the eval checks: Persian and Arabic digits become ASCII, thousands
 * separators between digits go, ي / ك fold to ی / ک, ZWNJ and tatweel fold to a space or nothing.
 * Money is matched as an amount (with «هزار» / «میلیون» / «میلیارد» scales) in Rial or Toman.
 */

const PERSIAN_DIGITS = "۰۱۲۳۴۵۶۷۸۹";
const ARABIC_DIGITS = "٠١٢٣٤٥٦٧٨٩";

/** Persian / Arabic-Indic digits → ASCII. */
export function asciiDigits(text: string): string {
    return text
        .replace(/[۰-۹]/g, (d) => String(PERSIAN_DIGITS.indexOf(d)))
        .replace(/[٠-٩]/g, (d) => String(ARABIC_DIGITS.indexOf(d)));
}

/** The comparable form of an answer or an expected value. */
export function normalize(text: string): string {
    return asciiDigits(text)
        .replace(/ي/g, "ی")
        .replace(/ى/g, "ی")
        .replace(/ك/g, "ک")
        .replace(/ـ/g, "")
        .replace(/[ً-ٟ]/g, "")
        .replace(/‌|‏|‎/g, " ")
        .replace(/(\d)[,٬،'](?=\d{3}(?!\d))/g, "$1")
        .replace(/٫/g, ".")
        .replace(/\s+/g, " ")
        .toLowerCase()
        .trim();
}

/** Whether `needle` appears in `haystack` after normalization; a bare number must stand alone. */
export function containsValue(haystack: string, needle: string | number): boolean {
    const h = normalize(haystack);
    const n = normalize(String(needle));
    if (n === "") return false;
    if (/^\d+$/.test(n)) return new RegExp(`(?<![\\d.])${n}(?![\\d]|\\.\\d)`).test(h);
    return h.includes(n);
}

const SCALES: ReadonlyArray<[RegExp, number]> = [
    [/^(میلیارد|billion|bn)/, 1e9],
    [/^(میلیون|million|m\b)/, 1e6],
    [/^(هزار|thousand|k\b)/, 1e3],
];

/** Every amount written in the text, scale words applied (`۴۵٫۹ میلیون` → 45,900,000). */
export function amountsIn(text: string): number[] {
    const h = normalize(text);
    const out: number[] = [];
    const pattern = /(\d+(?:\.\d+)?)\s*/g;
    for (let match = pattern.exec(h); match !== null; match = pattern.exec(h)) {
        const value = Number(match[1]);
        const rest = h.slice(pattern.lastIndex);
        const scale = SCALES.find(([word]) => word.test(rest));
        out.push(scale ? value * scale[1] : value);
    }
    return out;
}

/**
 * Whether the text states `rial` as an amount, in Rial or in Toman (÷ 10), within a relative
 * tolerance (rounded displays such as «۹۳٫۱ میلیارد ریال» pass at the default 1 %).
 */
export function containsMoney(text: string, rial: number, tolerance = 0.01): boolean {
    const targets = [rial, rial / 10];
    return amountsIn(text).some((amount) =>
        targets.some((target) => (target === 0 ? amount === 0 : Math.abs(amount - target) / Math.abs(target) <= tolerance)),
    );
}

/** Iranian mobile numbers in a text, as their last ten digits (`9xxxxxxxxx`). */
export function mobilesIn(text: string): string[] {
    const h = asciiDigits(text).replace(/[\s-]/g, "");
    const found = h.match(/(?:\+98|0098|98|0)?9\d{9}(?!\d)/g) ?? [];
    return found.map((raw) => raw.slice(-10));
}

/** The last ten digits of a mobile. */
export function mobileKey(raw: string): string {
    return asciiDigits(raw).replace(/\D/g, "").slice(-10);
}

/** A display form of an amount in Rial, for the synthetic ideal answer of the dry run. */
export function rialDisplay(rial: number): string {
    return `${Math.round(rial).toLocaleString("en-US")} ریال`;
}
