import { type CatalogParams, FILTER_KEYS, type FilterKey } from "#/lib/catalog-query";
import { formatNumber } from "#/lib/format";
import { foldText } from "#/lib/search-text";

/**
 * Pure helpers behind the starter template's filter panel (`components/catalog/*`): price input
 * parsing and formatting, the price slider's step, brand search, per-section active counts, the
 * "show N products" probe query, and the checkmark ink on a colour swatch.
 */

/** The filters the panel edits: the narrowing URL params, as a partial record. */
export type FilterDraft = Partial<Record<FilterKey, string>>;

/** The draft a panel starts from: the URL's narrowing filters. */
export function draftFromParams(params: CatalogParams): FilterDraft {
    const draft: FilterDraft = {};
    for (const key of FILTER_KEYS) {
        const value = params[key];
        if (value !== undefined && value !== "") draft[key] = value;
    }
    return draft;
}

/** The URL change set that makes the URL's narrowing filters exactly `draft`. */
export function draftChanges(draft: FilterDraft): Partial<Record<FilterKey, string | null>> {
    const changes: Partial<Record<FilterKey, string | null>> = {};
    for (const key of FILTER_KEYS) changes[key] = draft[key] ?? null;
    return changes;
}

/** Whether two drafts filter the same way (blank values count as absent). */
export function sameDraft(a: FilterDraft, b: FilterDraft): boolean {
    return FILTER_KEYS.every((key) => (a[key] || undefined) === (b[key] || undefined));
}

/** How many narrowing filters a draft or URL applies (a price range counts once). */
export function activeFilterCount(source: CatalogParams | FilterDraft): number {
    let count = 0;
    for (const key of ["in_stock", "on_sale", "featured", "brand", "attr"] as const) if (source[key]) count += 1;
    if (source.min || source.max) count += 1;
    return count;
}

/** Western digits of a typed amount (Persian / Arabic-Indic digits folded, everything else dropped). */
export function priceDigits(raw: string | undefined | null): string {
    if (!raw) return "";
    return raw
        .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
        .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
        .replace(/\D/g, "")
        .replace(/^0+(?=\d)/, "");
}

/** A typed or URL amount as a whole number, or `null` when blank. */
export function parsePriceInput(raw: string | undefined | null): number | null {
    const digits = priceDigits(raw);
    if (digits === "") return null;
    const value = Number(digits);
    return Number.isSafeInteger(value) ? value : null;
}

/** An amount as the price field shows it: grouped, in the locale's digits (`۱۲۰٬۰۰۰`); blank stays blank. */
export function formatPriceInput(raw: string | undefined | null, locale: string): string {
    const value = parsePriceInput(raw);
    return value === null ? "" : formatNumber(value, locale);
}

/** A slider step that keeps a price span to ~100 stops, rounded to a 1 / 2 / 5 × 10ⁿ value. */
export function priceStep(span: number): number {
    if (!Number.isFinite(span) || span <= 0) return 1;
    const raw = span / 100;
    const magnitude = 10 ** Math.floor(Math.log10(raw));
    const normalized = raw / magnitude;
    const nice = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10;
    return Math.max(1, nice * magnitude);
}

/** Where `value` sits on `[min, max]`, as a 0–100 percentage (clamped). */
export function spanPercent(value: number, min: number, max: number): number {
    if (!(max > min)) return 0;
    return Math.min(100, Math.max(0, ((value - min) / (max - min)) * 100));
}

/** Options whose label contains the (folded) query; a blank query keeps every option. */
export function searchOptions<T extends { label: string }>(options: readonly T[], query: string): T[] {
    const needle = foldText(query);
    if (needle === "") return [...options];
    return options.filter((option) => foldText(option.label).includes(needle));
}

/**
 * The `/api/products` query string that counts what `draft` would show (`limit=1`, only the total
 * is read): the listing's own non-filter params (`q`, …) and the page's fixed scope on top.
 */
export function probeQuery(
    params: CatalogParams,
    draft: FilterDraft,
    fixed: Partial<Pick<CatalogParams, "category" | "collection">>,
    locale: string,
): string {
    const query: Record<string, string> = {};
    for (const [key, value] of Object.entries(params)) {
        if (value === undefined || key === "page" || key === "sort") continue;
        if ((FILTER_KEYS as readonly string[]).includes(key)) continue;
        query[key] = value;
    }
    for (const key of FILTER_KEYS) {
        const value = key === "min" || key === "max" ? priceDigits(draft[key]) : draft[key];
        if (value) query[key] = value;
    }
    for (const [key, value] of Object.entries(fixed)) if (value) query[key] = value;
    query.limit = "1";
    query.locale = locale;
    return new URLSearchParams(query).toString();
}

/** sRGB channels of a `#rgb` / `#rrggbb` (alpha ignored) or `rgb()` colour, else `null`. */
export function parseColor(color: string): [number, number, number] | null {
    const value = color.trim().toLowerCase();
    const hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(value);
    if (hex) {
        const digits = hex[1]!;
        const full = digits.length <= 4 ? Array.from(digits.slice(0, 3), (d) => d + d).join("") : digits.slice(0, 6);
        return [0, 2, 4].map((i) => Number.parseInt(full.slice(i, i + 2), 16)) as [number, number, number];
    }
    const rgb = /^rgba?\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})/.exec(value);
    if (rgb) return [rgb[1], rgb[2], rgb[3]].map((n) => Math.min(255, Number(n))) as [number, number, number];
    return null;
}

/** WCAG relative luminance (0 black … 1 white). */
function luminance([r, g, b]: readonly [number, number, number]): number {
    const linear = (channel: number) => {
        const c = channel / 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

/**
 * The checkmark ink on a colour swatch: white or near-black, whichever contrasts more with the
 * merchant's colour (an unparseable colour gets near-black). `light` also tells the swatch to draw
 * a hairline so a white or pale swatch does not vanish into the panel.
 */
export function swatchInk(color: string): { ink: "light" | "dark"; light: boolean } {
    const rgb = parseColor(color);
    if (!rgb) return { ink: "dark", light: true };
    const lum = luminance(rgb);
    const onWhite = 1.05 / (lum + 0.05);
    const onDark = (lum + 0.05) / (luminance([0x11, 0x14, 0x18]) + 0.05);
    return { ink: onWhite >= onDark ? "light" : "dark", light: lum > 0.8 };
}
