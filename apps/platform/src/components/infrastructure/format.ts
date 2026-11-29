import { formatNumber, localizeDigits, percentSign } from "#/lib/format";

/**
 * Number formatting specific to the Infrastructure section (ratios, durations, rates). Persian
 * digits and the Arabic-script percent sign under `fa`, like the rest of the console.
 */

/** `0.423` → `42%` / `۴۲٪`. `digits` decimals for small values (cache hit ratio, error rate). */
export function formatPercent(ratio: number | null | undefined, locale: string, digits = 0): string {
    if (ratio === null || ratio === undefined || !Number.isFinite(ratio)) return "—";
    const value = (ratio * 100).toFixed(digits);
    const localized = locale === "fa" ? localizeDigits(value, locale).replace(".", "٫") : value;
    return locale === "fa" ? `${localized}${percentSign(locale)}` : `${localized}%`;
}

/** A decimal with up to `digits` fraction digits, localized. */
export function formatDecimal(n: number | null | undefined, locale: string, digits = 1): string {
    if (n === null || n === undefined || !Number.isFinite(n)) return "—";
    return new Intl.NumberFormat(locale === "fa" ? "fa-IR" : "en-US", { maximumFractionDigits: digits }).format(n);
}

const UNITS = {
    en: { d: "d", h: "h", m: "m", s: "s", sep: " " },
    fa: { d: " روز", h: " ساعت", m: " دقیقه", s: " ثانیه", sep: " و " },
} as const;

/** Coarse duration: the two largest non-zero units (`3d 4h`, `۳ روز و ۴ ساعت`, `45s`). */
export function formatDuration(seconds: number | null | undefined, locale: string): string {
    if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return "—";
    const u = UNITS[locale === "fa" ? "fa" : "en"];
    const total = Math.max(0, Math.round(seconds));
    const parts: Array<[number, string]> = [
        [Math.floor(total / 86_400), u.d],
        [Math.floor((total % 86_400) / 3600), u.h],
        [Math.floor((total % 3600) / 60), u.m],
        [total % 60, u.s],
    ];
    const first = parts.findIndex(([v]) => v > 0);
    if (first === -1) return `${formatNumber(0, locale)}${u.s}`;
    return parts
        .slice(first, first + 2)
        .filter(([v]) => v > 0)
        .map(([v, unit]) => `${formatNumber(v, locale)}${unit}`)
        .join(u.sep);
}

/** Milliseconds as `120 ms` / `1.2 s`, localized digits. */
export function formatMs(ms: number | null | undefined, locale: string): string {
    if (ms === null || ms === undefined || !Number.isFinite(ms)) return "—";
    if (ms >= 1000) return `${formatDecimal(ms / 1000, locale, 1)} s`;
    return `${formatDecimal(ms, locale, 0)} ms`;
}
