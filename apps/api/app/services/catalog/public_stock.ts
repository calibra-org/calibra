/**
 * What the public storefront may learn about stock. Exact quantities stay private (competitors and
 * scrapers read them); a shopper sees the purchasable state plus an "only N left" count once a
 * managed item is down to {@link LOW_STOCK_PUBLIC_THRESHOLD} units or fewer.
 */
export const LOW_STOCK_PUBLIC_THRESHOLD = 5;

interface StockRow {
    manageStock: boolean;
    stockQuantity: number | null;
}

/**
 * "Only N left" for a set of inventory rows (a simple product's rows, or one variation's): the summed
 * managed quantity when it is between 1 and the public threshold, else `null` (plenty, sold out,
 * unmanaged, or no rows).
 */
export function lowStockRemaining(rows: readonly StockRow[] | undefined): number | null {
    if (!rows || rows.length === 0) return null;
    const managed = rows.filter((row) => row.manageStock);
    if (managed.length === 0 || managed.length !== rows.length) return null;
    const total = managed.reduce((sum, row) => sum + Math.max(0, Number(row.stockQuantity ?? 0)), 0);
    return total > 0 && total <= LOW_STOCK_PUBLIC_THRESHOLD ? total : null;
}

/**
 * The most units of one managed-stock item a cart line may hold. The cart's `max_quantity` and the
 * add / update guard both stop here, so a shopper (or a script adding N units until it is refused)
 * learns at most "20 or more", never the exact stock above it. Unmanaged / backorderable items have no
 * stock to hide and stay uncapped.
 */
export const PUBLIC_LINE_QUANTITY_CAP = 20;

/** Whether a quantity is inside the publicly visible band (so moving to or from it changes a payload). */
export function isPubliclyVisibleQuantity(quantity: number): boolean {
    return quantity > 0 && quantity <= LOW_STOCK_PUBLIC_THRESHOLD;
}
