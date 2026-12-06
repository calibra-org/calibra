import { SEARCH_DROP, SEARCH_FOLD } from "@raayti/links";
import type { AdminSchemas } from "@raayti/sdk";

import { shopStorageKey } from "#/lib/shop/shop-storage";

type Schemas = AdminSchemas["schemas"];

/**
 * The product picker's pure half: the row model over `GET /admin/products/picker`, its query
 * string, Persian-aware match highlighting (the same folding the API matches with), stock tones and
 * the recently picked ids. No React here; `components/business/product-picker` renders it.
 */

export type PickerStock = "in_stock" | "out_of_stock" | "on_backorder";
export type PickerMatch = "code" | "variation" | "name" | "other";

export interface PickerProduct {
    id: number;
    type: string;
    status: string;
    deleted: boolean;
    name: string;
    nameSecondary: string | null;
    sku: string | null;
    gtin: string | null;
    thumbnailUrl: string | null;
    regularPrice: number | null;
    salePrice: number | null;
    /** Live price; the cheapest version's for a variable product. */
    price: number | null;
    /** The dearest version's price when the versions differ. */
    priceMax: number | null;
    stock: PickerStock;
    stockQuantity: number | null;
    variationCount: number;
    brand: string | null;
    category: string | null;
    match: PickerMatch | null;
    matchedVariation: { id: number; sku: string | null } | null;
}

export interface PickerVariation {
    id: number;
    label: string | null;
    sku: string | null;
    gtin: string | null;
    status: string;
    thumbnailUrl: string | null;
    price: number | null;
    regularPrice: number | null;
    salePrice: number | null;
    stock: PickerStock;
    stockQuantity: number | null;
}

/** What an "add" picker hands its host: the product, and the version when one was chosen. */
export interface ProductPick {
    product: PickerProduct;
    variation: PickerVariation | null;
}

export type PickerStatusFilter = "any" | "publish";

export interface PickerFilters {
    status: PickerStatusFilter;
    inStock: boolean;
    categoryId: number | null;
}

export const DEFAULT_PICKER_FILTERS: PickerFilters = { status: "any", inStock: false, categoryId: null };

/** Rows per page: about three panel heights, so the next page is fetched well before the end. */
export const PICKER_PAGE_SIZE = 20;

function stockOf(value: string | null | undefined): PickerStock {
    return value === "out_of_stock" || value === "on_backorder" ? value : "in_stock";
}

export function toPickerProduct(row: Schemas["AdminPickerProduct"]): PickerProduct {
    return {
        id: Number(row.id),
        type: row.type,
        status: row.status,
        deleted: row.deleted,
        name: row.name,
        nameSecondary: row.name_secondary ?? null,
        sku: row.sku ?? null,
        gtin: row.gtin ?? null,
        thumbnailUrl: row.thumbnail_url ?? null,
        regularPrice: row.regular_price ?? null,
        salePrice: row.sale_price ?? null,
        price: row.price ?? null,
        priceMax: row.price_max ?? null,
        stock: stockOf(row.stock_status),
        stockQuantity: row.stock_quantity ?? null,
        variationCount: row.variation_count,
        brand: row.brand ?? null,
        category: row.category ?? null,
        match: (row.match ?? null) as PickerMatch | null,
        matchedVariation: row.matched_variation ?? null,
    };
}

export function toPickerVariation(row: Schemas["AdminPickerVariation"]): PickerVariation {
    return {
        id: Number(row.id),
        label: row.label ?? null,
        sku: row.sku ?? null,
        gtin: row.gtin ?? null,
        status: row.status,
        thumbnailUrl: row.thumbnail_url ?? null,
        price: row.price ?? null,
        regularPrice: row.regular_price ?? null,
        salePrice: row.sale_price ?? null,
        stock: stockOf(row.stock_status),
        stockQuantity: row.stock_quantity ?? null,
    };
}

/** The picker endpoint's query for one page. */
export function pickerQuery(query: string, filters: PickerFilters, page: number): Record<string, string | number | boolean> {
    const out: Record<string, string | number | boolean> = { page, limit: PICKER_PAGE_SIZE };
    const q = query.trim();
    if (q !== "") out.q = q;
    if (filters.status !== "any") out.status = filters.status;
    if (filters.inStock) out.in_stock = true;
    if (filters.categoryId !== null) out.category = filters.categoryId;
    return out;
}

export function activeFilterCount(filters: PickerFilters): number {
    return (filters.status !== "any" ? 1 : 0) + (filters.inStock ? 1 : 0) + (filters.categoryId !== null ? 1 : 0);
}

/** A product that can have versions picked (it has at least one). */
export function hasVersions(product: PickerProduct): boolean {
    return product.type === "variable" && product.variationCount > 0;
}

const FOLD = new Map<string, string>();
for (let i = 0; i < SEARCH_FOLD.from.length; i += 1) FOLD.set(SEARCH_FOLD.from[i]!, SEARCH_FOLD.to[i]!);
const DROP = new Set(SEARCH_DROP);

/**
 * `text` folded like the search (`@raayti/links` `foldSearchText`: lower case, Persian letters,
 * ASCII digits, no ZWNJ / diacritics), with the index in `text` of every folded character, so a
 * match found in the folded string maps back onto what the merchant wrote.
 */
function foldWithMap(text: string): { folded: string; source: number[] } {
    let folded = "";
    const source: number[] = [];
    let index = 0;
    for (const char of text) {
        const lower = char.toLowerCase();
        if (!DROP.has(char) && !DROP.has(lower)) {
            const mapped = /\s/.test(lower) ? " " : (FOLD.get(lower) ?? lower);
            for (const unit of mapped) {
                folded += unit;
                source.push(index);
            }
        }
        index += char.length;
    }
    return { folded, source };
}

export type HighlightRange = readonly [start: number, end: number];

/**
 * Where the query's words appear in `text`, as `[start, end)` ranges of `text`, merged and in
 * order. Matching is the API's (Arabic yeh / kaf, Persian digits, ZWNJ and case all fold), so
 * «پلي» marks «پلی» and «۵» marks «5».
 */
export function highlightRanges(text: string, query: string): HighlightRange[] {
    if (text === "" || query.trim() === "") return [];
    const { folded, source } = foldWithMap(text);
    const words = [
        ...new Set(
            foldWithMap(query)
                .folded.split(" ")
                .filter((word) => word.length > 0),
        ),
    ];
    const hits: Array<[number, number]> = [];
    for (const word of words) {
        let from = folded.indexOf(word);
        while (from !== -1) {
            const last = source[from + word.length - 1]!;
            hits.push([source[from]!, last + (text.codePointAt(last)! > 0xffff ? 2 : 1)]);
            from = folded.indexOf(word, from + word.length);
        }
    }
    hits.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
    const merged: Array<[number, number]> = [];
    for (const hit of hits) {
        const last = merged.at(-1);
        if (last && hit[0] <= last[1]) last[1] = Math.max(last[1], hit[1]);
        else merged.push([...hit]);
    }
    return merged;
}

/** `text` cut into plain and highlighted pieces along `ranges`. */
export function highlightParts(text: string, ranges: readonly HighlightRange[]): Array<{ text: string; hit: boolean }> {
    const parts: Array<{ text: string; hit: boolean }> = [];
    let at = 0;
    for (const [start, end] of ranges) {
        if (start > at) parts.push({ text: text.slice(at, start), hit: false });
        parts.push({ text: text.slice(start, end), hit: true });
        at = end;
    }
    if (at < text.length) parts.push({ text: text.slice(at), hit: false });
    return parts;
}

/** localStorage key of the ids this browser picked most recently (newest first). */
export const PICKER_RECENTS_KEY = "raayti.admin.product-picker.recents";
export const MAX_PICKER_RECENTS = 6;

interface StorageLike {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
}

export function readPickerRecents(storage: StorageLike | null | undefined): number[] {
    try {
        const parsed = JSON.parse(storage?.getItem(shopStorageKey(PICKER_RECENTS_KEY)) ?? "[]") as unknown;
        if (!Array.isArray(parsed)) return [];
        return parsed.filter((id): id is number => Number.isSafeInteger(id) && id > 0).slice(0, MAX_PICKER_RECENTS);
    } catch {
        return [];
    }
}

export function pushPickerRecent(storage: StorageLike | null | undefined, id: number): number[] {
    const next = [id, ...readPickerRecents(storage).filter((entry) => entry !== id)].slice(0, MAX_PICKER_RECENTS);
    try {
        storage?.setItem(shopStorageKey(PICKER_RECENTS_KEY), JSON.stringify(next));
    } catch {
        /** Quota or privacy mode: recents are a convenience. */
    }
    return next;
}

/** A product's versions narrowed by what was typed in the versions step (label, SKU, GTIN; folded like the search). */
export function filterVariations(rows: readonly PickerVariation[], query: string): PickerVariation[] {
    const words = foldWithMap(query)
        .folded.split(" ")
        .filter((word) => word.length > 0);
    if (words.length === 0) return [...rows];
    return rows.filter((row) => {
        const text = foldWithMap([row.label, row.sku, row.gtin].filter(Boolean).join(" ")).folded;
        return words.every((word) => text.includes(word));
    });
}

/** Selection order helpers: add (once) at the end, remove, or toggle. */
export function toggleId(ids: readonly number[], id: number): number[] {
    return ids.includes(id) ? ids.filter((entry) => entry !== id) : [...ids, id];
}
