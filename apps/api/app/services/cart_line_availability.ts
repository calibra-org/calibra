import type Product from "#models/product";
import type ProductVariation from "#models/product_variation";
import { PUBLIC_LINE_QUANTITY_CAP } from "#services/catalog/public_stock";
import { dealQuantityLimit, loadDeals } from "#services/merchandising/deal_service";
import { resolvePrice } from "#services/price_resolver";
import { currentTrx } from "#services/tenant_context";

/** The slice of an `inventory_items` row the availability rules read. */
export interface InventoryRowLike {
    product_id: number | string | bigint;
    variation_id: number | string | bigint | null;
    stock_quantity: number;
    manage_stock: boolean;
    backorders: string;
    stock_status: string;
}

export type LineStockStatus = "in_stock" | "out_of_stock" | "on_backorder";

/** Live purchasability of one cart line, as the storefront shows it next to the captured snapshot. */
export interface LineAvailability {
    stockStatus: LineStockStatus;
    /** Most units one order may hold right now, or `null` when nothing caps it. */
    maxQuantity: number | null;
    /** Today's effective unit price, or `null` when the product no longer has one. */
    currentPrice: number | null;
    /** False when the product/variation was unpublished or deleted, or is out of stock. */
    purchasable: boolean;
    /**
     * While a deal prices the item: the most units one order may hold at the deal price — its
     * per-order limit or the units left under its cap, whichever is lower. `null` otherwise.
     */
    dealLimit: { quantity: number; reason: "per_order_limit" | "remaining" } | null;
}

/**
 * Collapse a product's (or variation's) inventory rows into one stock status and quantity cap.
 * No row means unmanaged stock (Woo semantics: always in stock, uncapped). Any in-stock row wins,
 * then backorder. The cap is the summed quantity of rows that track stock and refuse backorders —
 * a managed row still flagged in stock with a non-positive quantity is treated as uncapped rather
 * than as zero, so a status/quantity mismatch never blocks a sale the shop has marked available.
 * A tracked cap never exceeds {@link PUBLIC_LINE_QUANTITY_CAP}: the exact stock above it is private.
 * `sold_individually` caps every line at one.
 */
export function summarizeInventory(
    rows: InventoryRowLike[],
    soldIndividually = false,
): { stockStatus: LineStockStatus; maxQuantity: number | null } {
    const individualCap = soldIndividually ? 1 : null;
    if (rows.length === 0) return { stockStatus: "in_stock", maxQuantity: individualCap };

    const statuses = new Set(rows.map((row) => row.stock_status));
    const stockStatus: LineStockStatus = statuses.has("instock")
        ? "in_stock"
        : statuses.has("onbackorder")
          ? "on_backorder"
          : "out_of_stock";
    if (stockStatus === "out_of_stock") return { stockStatus, maxQuantity: 0 };

    const capped = rows.every((row) => row.manage_stock && row.backorders === "no");
    const quantity = rows.reduce((sum, row) => sum + Math.max(0, Number(row.stock_quantity) || 0), 0);
    const stockCap = capped && quantity > 0 ? Math.min(quantity, PUBLIC_LINE_QUANTITY_CAP) : null;
    if (stockCap === null) return { stockStatus, maxQuantity: individualCap };
    return { stockStatus, maxQuantity: individualCap === null ? stockCap : Math.min(stockCap, individualCap) };
}

function rowKey(productId: unknown, variationId: unknown): string {
    return `${Number(productId)}:${variationId === null || variationId === undefined ? "-" : Number(variationId)}`;
}

/** Inventory rows for a set of (product, variation) pairs, grouped by pair. */
async function inventoryRows(
    pairs: { productId: number; variationId: number | null }[],
): Promise<Map<string, InventoryRowLike[]>> {
    const grouped = new Map<string, InventoryRowLike[]>();
    if (pairs.length === 0) return grouped;
    const productIds = [...new Set(pairs.map((pair) => pair.productId))];
    const rows = (await currentTrx()
        .from("inventory_items")
        .whereIn("product_id", productIds)
        .select(
            "product_id",
            "variation_id",
            "stock_quantity",
            "manage_stock",
            "backorders",
            "stock_status",
        )) as InventoryRowLike[];
    for (const row of rows) {
        const key = rowKey(row.product_id, row.variation_id);
        grouped.set(key, [...(grouped.get(key) ?? []), row]);
    }
    return grouped;
}

/** Live availability for one product/variation pair (the add/update quantity guard). */
export async function availabilityFor(product: Product, variation: ProductVariation | null): Promise<LineAvailability> {
    await loadDeals(product);
    const variationId = variation === null ? null : Number(variation.id);
    const rows = await inventoryRows([{ productId: Number(product.id), variationId }]);
    return describe(product, variation, rows.get(rowKey(product.id, variationId)) ?? []);
}

function describe(
    product: Product | null | undefined,
    variation: ProductVariation | null | undefined,
    rows: InventoryRowLike[],
): LineAvailability {
    if (!product) return { stockStatus: "out_of_stock", maxQuantity: 0, currentPrice: null, purchasable: false, dealLimit: null };
    const { stockStatus, maxQuantity } = summarizeInventory(rows, product.soldIndividually);
    const resolved = resolvePrice(product, variation ?? null);
    const price = resolved.effectivePrice;
    const currentPrice = price === null || price === undefined ? null : Number(price);
    const published = product.status === "publish" && !product.deletedAt && (variation === undefined || !variation?.deletedAt);
    return {
        stockStatus,
        maxQuantity,
        currentPrice,
        purchasable: published && stockStatus !== "out_of_stock" && currentPrice !== null,
        dealLimit: dealQuantityLimit(resolved.deal),
    };
}

/** The slice of a cart line (or a saved-for-later row) the availability rules read. */
export interface AvailabilityLine {
    id: bigint | number;
    productId: bigint | number;
    variationId: bigint | number | null;
    product?: Product | null;
    variation?: ProductVariation | null;
}

/**
 * Live availability of every line in a cart (lines must have `product` / `variation` preloaded,
 * and the product's `deals` with `preloadDeals` so a live deal prices the line),
 * keyed by line id. One inventory query for the whole cart. Saved-for-later rows have the same
 * shape and go through the same rules.
 */
export async function availabilityForLines(items: AvailabilityLine[]): Promise<Map<number, LineAvailability>> {
    const rows = await inventoryRows(
        items.map((item) => ({
            productId: Number(item.productId),
            variationId: item.variationId === null ? null : Number(item.variationId),
        })),
    );
    const result = new Map<number, LineAvailability>();
    for (const item of items) {
        const variation = item.variationId === null ? null : (item.variation ?? undefined);
        const missingVariation = item.variationId !== null && !item.variation;
        const availability = describe(item.product, variation, rows.get(rowKey(item.productId, item.variationId)) ?? []);
        result.set(Number(item.id), missingVariation ? { ...availability, purchasable: false } : availability);
    }
    return result;
}
