import { CATALOG_SORTS, type CatalogParams, type CatalogSort, FILTER_KEYS, type FilterKey } from "#/lib/catalog-query";
import { formatNumber } from "#/lib/format";

import { foldText } from "./category-tree";

/**
 * The bazaar listing's filter model: one pure translation between the catalog URL
 * (`CatalogParams`, the source of truth), the filter UI (a draft the mobile sheet edits, chips,
 * counts) and the client query (`/api/products` params). Built on `lib/catalog-query.ts`, so the
 * server render, the infinite list and the "show N results" probe all read one vocabulary.
 */

/** One brand option of the brand facet. */
export interface FacetBrand {
    /** URL value (`brand=`): the brand slug, else its id. */
    value: string;
    label: string;
}

/** One term of an attribute facet. */
export interface FacetTerm {
    slug: string;
    label: string;
    /** A CSS colour for swatch attributes (`color_hex`), else `null`. */
    color: string | null;
}

/** One attribute facet (single-select: the API filters one `attribute` + `attribute_term` at a time). */
export interface FacetAttribute {
    code: string;
    name: string;
    terms: FacetTerm[];
}

/** Everything the filter UI can offer for a listing. */
export interface Facets {
    brands: FacetBrand[];
    attributes: FacetAttribute[];
    /** The listing's price span in display-currency major units (`null` when unknown or flat). */
    price: { min: number; max: number } | null;
}

/** Params a page pins (a category page's category, the deals page's `on_sale`): never shown as removable. */
export type FixedParams = Partial<Pick<CatalogParams, "category" | "on_sale" | "featured" | "brand" | "deal" | "collection">>;

/** The narrowing filters the shopper edits (the mobile sheet's draft). */
export type FilterDraft = Partial<Record<FilterKey, string>>;

/** The toggle filters (switch rows / quick chips). */
export const TOGGLE_KEYS = ["on_sale", "in_stock", "featured"] as const;
export type ToggleKey = (typeof TOGGLE_KEYS)[number];

/** The value a toggle filter carries in the URL. */
export const TOGGLE_ON = "1";

/** The sort options in display order; `null` is the shop's own order (no `sort` param). */
export const SORT_OPTIONS: readonly (null | CatalogSort)[] = [
    null,
    "popularity",
    "newest",
    "price_asc",
    "price_desc",
    "discount",
];

/** The sort the URL asks for, or `null` (shop order) when absent or unknown. */
export function currentSort(params: CatalogParams): CatalogSort | null {
    return CATALOG_SORTS.includes(params.sort as CatalogSort) ? (params.sort as CatalogSort) : null;
}

/** The draft the filter sheet starts from: the URL's narrowing filters, minus the page's fixed ones. */
export function draftFromParams(params: CatalogParams, fixed: FixedParams = {}): FilterDraft {
    const draft: FilterDraft = {};
    for (const key of FILTER_KEYS) {
        if (key in fixed) continue;
        const value = params[key];
        if (value !== undefined && value !== "") draft[key] = value;
    }
    return draft;
}

/** The URL change set that applies a draft (every filter key set or removed; page resets). */
export function draftChanges(draft: FilterDraft, fixed: FixedParams = {}): Partial<Record<FilterKey, string | null>> {
    const changes: Partial<Record<FilterKey, string | null>> = {};
    for (const key of FILTER_KEYS) {
        if (key in fixed) continue;
        const value = draft[key];
        changes[key] = value === undefined || value === "" ? null : value;
    }
    return changes;
}

/** How many filters are active (price counts once), ignoring the page's fixed ones. */
export function activeFilterCount(params: CatalogParams | FilterDraft, fixed: FixedParams = {}): number {
    let count = 0;
    for (const key of FILTER_KEYS) {
        if (key in fixed || key === "max") continue;
        if (key === "min") {
            if (params.min || params.max) count += 1;
            continue;
        }
        if (params[key]) count += 1;
    }
    return count;
}

/**
 * The client query for a listing: the URL's params with the page's fixed params on top, `page`
 * dropped (the infinite list owns paging). Exactly what `/api/products` and the query keys take.
 */
export function listingQuery(
    params: CatalogParams | FilterDraft,
    fixed: FixedParams = {},
    base: CatalogParams = {},
): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries({ ...base, ...params, ...fixed })) {
        if (key === "page" || value === undefined || value === "") continue;
        out[key] = value;
    }
    return out;
}

/** One removable active-filter chip. */
export type FilterChip =
    | { key: ToggleKey; remove: Partial<Record<FilterKey, null>> }
    | { key: "brand"; label: string; remove: Partial<Record<FilterKey, null>> }
    | { key: "attr"; name: string; label: string; remove: Partial<Record<FilterKey, null>> }
    | { key: "price"; min: number | null; max: number | null; remove: Partial<Record<FilterKey, null>> };

/** Parse a URL price (major units, Persian/Latin digits, separators) to a number, or `null`. */
export function parsePrice(raw: string | undefined): number | null {
    if (raw === undefined) return null;
    const ascii = raw
        .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
        .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
        .replace(/[\s,٬']/g, "");
    if (ascii === "" || !/^\d+(\.\d+)?$/.test(ascii)) return null;
    return Number(ascii);
}

/**
 * The active filters as chips, in a stable order (toggles, brand, attribute, price), labelled from
 * the facets (unknown values fall back to the raw URL value so a shared link still explains itself).
 */
export function activeFilterChips(
    params: CatalogParams,
    facets: Pick<Facets, "brands" | "attributes">,
    fixed: FixedParams = {},
): FilterChip[] {
    const chips: FilterChip[] = [];
    for (const key of TOGGLE_KEYS) {
        if (params[key] && !(key in fixed)) chips.push({ key, remove: { [key]: null } });
    }
    if (params.brand && !("brand" in fixed)) {
        const label = facets.brands.find((b) => b.value === params.brand)?.label ?? params.brand;
        chips.push({ key: "brand", label, remove: { brand: null } });
    }
    if (params.attr) {
        const [code, slug] = params.attr.split(":", 2);
        const attribute = facets.attributes.find((a) => a.code === code);
        const term = attribute?.terms.find((x) => x.slug === slug);
        chips.push({
            key: "attr",
            name: attribute?.name ?? code ?? "",
            label: term?.label ?? slug ?? params.attr,
            remove: { attr: null },
        });
    }
    const min = parsePrice(params.min);
    const max = parsePrice(params.max);
    if (min !== null || max !== null) chips.push({ key: "price", min, max, remove: { min: null, max: null } });
    return chips;
}

/** A step that keeps a price slider to ~100 stops, rounded to a 1/2/5 × 10ⁿ value. */
export function priceStep(span: number): number {
    if (!Number.isFinite(span) || span <= 0) return 1;
    const raw = span / 100;
    const magnitude = 10 ** Math.floor(Math.log10(raw));
    const normalized = raw / magnitude;
    const nice = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10;
    return nice * magnitude;
}

/** Round to two significant digits (a friendly bucket edge: 1,234,567 → 1,200,000). */
export function niceRound(value: number): number {
    if (!Number.isFinite(value) || value <= 0) return 0;
    const magnitude = 10 ** Math.max(0, Math.floor(Math.log10(value)) - 1);
    return Math.round(value / magnitude) * magnitude;
}

/** One price shortcut tile: `min`/`max` are major units (an open end is `null`). */
export interface PriceBucket {
    min: number | null;
    max: number | null;
}

/**
 * Three price shortcuts over a listing's span ("under A", "A to B", "over B"), with friendly edges
 * at the thirds. Empty when the span is unknown, flat, or too narrow for distinct edges.
 */
export function priceBuckets(span: { min: number; max: number } | null): PriceBucket[] {
    if (!span || !(span.max > span.min)) return [];
    const width = span.max - span.min;
    const first = niceRound(span.min + width / 3);
    const second = niceRound(span.min + (2 * width) / 3);
    if (!(first > span.min) || !(second > first) || !(span.max > second)) return [];
    return [
        { min: null, max: first },
        { min: first, max: second },
        { min: second, max: null },
    ];
}

/** Whether an attribute's terms are colours (render swatches instead of plain rows). */
export function isSwatchFacet(attribute: Pick<FacetAttribute, "terms">): boolean {
    return attribute.terms.length > 0 && attribute.terms.every((term) => term.color !== null);
}

/** A major-unit amount in the locale's digits with the currency label (`۱۲٬۵۰۰٬۰۰۰ تومان`). */
export function amountLabel(value: number, locale: string, currency: string): string {
    return `${formatNumber(Math.round(value), locale)} ${currency}`;
}

/** Persian, Arabic-Indic or Latin digits (one character). */
const DIGIT = /[0-9۰-۹٠-٩]/;

/** The most digits an amount field keeps (well past any real price; stops runaway pastes). */
export const AMOUNT_MAX_DIGITS = 13;

/**
 * What an amount field shows for whatever was typed or pasted: its digits (any script; separators
 * and stray characters dropped, leading zeros trimmed) in the locale's digits with thousands
 * separators (`1250000` → `۱٬۲۵۰٬۰۰۰`). No digits → `""`.
 */
export function amountInputText(raw: string, locale: string): string {
    const digits = [...raw]
        .filter((char) => DIGIT.test(char))
        .map((char) => String(parsePrice(char)))
        .join("")
        .replace(/^0+(?=\d)/, "")
        .slice(0, AMOUNT_MAX_DIGITS);
    return digits === "" ? "" : formatNumber(Number(digits), locale);
}

/**
 * The caret index right after the `digits`-th digit of `text` — so reformatting a field (separators
 * added or removed) keeps the caret beside the digit the shopper just typed.
 */
export function caretAfterDigits(text: string, digits: number): number {
    if (digits <= 0) return 0;
    let seen = 0;
    for (let index = 0; index < text.length; index += 1) {
        if (DIGIT.test(text.charAt(index))) seen += 1;
        if (seen === digits) return index + 1;
    }
    return text.length;
}

/** How many digits (any script) a string holds. */
export function countDigits(text: string): number {
    let count = 0;
    for (const char of text) if (DIGIT.test(char)) count += 1;
    return count;
}

/**
 * The options a collapsed facet list shows: the first `limit`, plus the selected one when it sits
 * past the cut (a chosen value never hides). `hidden` is how many "show more" reveals. Expanded
 * lists, and lists only one past the limit (a "show 1 more" row is no saving), show everything.
 */
export function collapsedOptions<T>(
    options: readonly T[],
    limit: number,
    expanded: boolean,
    isSelected: (option: T) => boolean,
): { shown: T[]; hidden: number } {
    if (expanded || options.length <= limit + 1) return { shown: [...options], hidden: 0 };
    const head = options.slice(0, limit);
    const selected = options.slice(limit).find(isSelected);
    const shown = selected === undefined ? head : [...head, selected];
    return { shown, hidden: options.length - shown.length };
}

/**
 * The sidebar's open sections after the applied filters change: whatever is open stays open (the
 * shopper's own choices are never reset), and a section whose filter just became active opens too.
 */
export function openWithNewlyActive(
    open: readonly string[],
    previousActive: readonly string[],
    active: readonly string[],
): string[] {
    const added = active.filter((section) => !previousActive.includes(section) && !open.includes(section));
    return added.length === 0 ? [...open] : [...open, ...added];
}

/**
 * The height a sticky panel may take so its bottom stays on screen: the viewport below its current
 * top (never above the viewport's own top), less a bottom gap, floored at `min` so a panel parked
 * far down the page still renders something usable.
 */
export function fitHeight(viewportHeight: number, top: number, gap: number, min = 240): number {
    return Math.max(min, Math.floor(viewportHeight - Math.max(0, top) - gap));
}

/** Brands whose name contains the query (folded like category matching), at most `limit`. */
export function matchBrands<T extends { label: string }>(brands: readonly T[], query: string, limit = 6): T[] {
    const needle = foldText(query);
    if (needle.length < 2) return [];
    return brands.filter((brand) => foldText(brand.label).includes(needle)).slice(0, limit);
}
