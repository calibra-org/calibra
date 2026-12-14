import {
    POST_DEFAULTS,
    POST_GRID_MAX,
    POST_GRID_MIN,
    PRODUCT_CARD_LAYOUTS,
    PRODUCT_GRID_COLUMNS,
    PRODUCT_GRID_SOURCES,
    type ProductCardLayout,
    type ProductGridColumns,
    type ProductGridSource,
} from "./post-model";

/**
 * The product card's and product grid's pure attribute rules (no tiptap import): reading stored or
 * copied values, the grid's id list, and what keeps a block from being saved.
 */

function isPositiveId(value: unknown): value is number {
    return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

/** A positive id from a number or a copied `data-*` string; `null` otherwise. */
export function readId(raw: unknown): number | null {
    const value = typeof raw === "string" && /^\d+$/.test(raw) ? Number(raw) : raw;
    return isPositiveId(value) ? value : null;
}

export function readCardLayout(raw: unknown): ProductCardLayout {
    return (PRODUCT_CARD_LAYOUTS as readonly unknown[]).includes(raw)
        ? (raw as ProductCardLayout)
        : POST_DEFAULTS.productCardLayout;
}

export function readGridSource(raw: unknown): ProductGridSource {
    return (PRODUCT_GRID_SOURCES as readonly unknown[]).includes(raw) ? (raw as ProductGridSource) : "manual";
}

export function readGridColumns(raw: unknown): ProductGridColumns {
    const value = typeof raw === "string" ? Number(raw) : raw;
    return (PRODUCT_GRID_COLUMNS as readonly unknown[]).includes(value)
        ? (value as ProductGridColumns)
        : POST_DEFAULTS.productGridColumns;
}

/** How many products a collection grid shows: {@link POST_GRID_MIN}–{@link POST_GRID_MAX}, the default otherwise. */
export function readGridLimit(raw: unknown): number {
    const value = typeof raw === "string" ? Number(raw) : raw;
    return typeof value === "number" && Number.isInteger(value) && value >= POST_GRID_MIN && value <= POST_GRID_MAX
        ? value
        : POST_DEFAULTS.productGridLimit;
}

/** A hand-picked id list: positive ids, each once (a grid never shows a product twice), at most {@link POST_GRID_MAX}. */
export function readProductIds(raw: unknown): number[] {
    if (!Array.isArray(raw)) return [];
    const ids: number[] = [];
    for (const value of raw) {
        if (ids.length === POST_GRID_MAX) break;
        if (isPositiveId(value) && !ids.includes(value)) ids.push(value);
    }
    return ids;
}

/** `product_ids` read from a copied element's `data-product-ids` JSON. */
export function parseProductIdsData(data: string | null): number[] {
    if (data === null) return [];
    try {
        return readProductIds(JSON.parse(data));
    } catch {
        return [];
    }
}

export interface ProductGridState {
    source: ProductGridSource;
    productIds: readonly number[];
    collectionId: number | null;
}

/**
 * Why a product grid cannot be saved yet: a hand-picked grid with fewer than {@link POST_GRID_MIN}
 * products, a collection grid without its collection. `stripEditorOnly` leaves such a grid out of
 * the stored post (the server refuses it). `null` when it can.
 */
export function productGridProblem(grid: ProductGridState): "tooFew" | "noCollection" | null {
    if (grid.source === "collection") return grid.collectionId === null ? "noCollection" : null;
    return grid.productIds.length < POST_GRID_MIN ? "tooFew" : null;
}

/** Whether the picker may add another product to a hand-picked grid. */
export function gridHasRoom(productIds: readonly number[]): boolean {
    return productIds.length < POST_GRID_MAX;
}
