import db from "@adonisjs/lucid/services/db";

import type Product from "#models/product";
import { DEFAULT_LOW_STOCK_THRESHOLD } from "#services/settings_groups";
import SettingsService from "#services/settings_service";

/**
 * The one definition of stock availability. The database owns it (migration
 * `1750032000000_derived_stock_status`):
 *
 * - **Row** (`inventory_items.stock_status`): a row that tracks stock is `instock` while its quantity
 *   is above zero, else `onbackorder` when backorders are allowed, else `outofstock`, stamped by a
 *   trigger on every write (`calibra_inventory_stock_status`). An untracked row keeps the owner's status.
 * - **Product** (`products.stock_status`): any `instock` row → `instock`; else any `onbackorder` row →
 *   `onbackorder`; else `outofstock`; no rows (unmanaged) → `instock`. Re-stamped by triggers whenever a
 *   row's status changes (`calibra_product_stock_status`).
 *
 * Every filter, facet count, export, search document and listing reads the product column; code
 * that already holds rows in memory (a variation's rows, a cart line's rows) applies the same rule
 * with {@link summarizeStockStatuses}. Nothing writes a status for a managed row.
 */
export const STOCK_STATUSES = ["instock", "outofstock", "onbackorder"] as const;
export type StockStatus = (typeof STOCK_STATUSES)[number];

/** Storefront vocabulary for the same three states. */
export type StorefrontStockStatus = "in_stock" | "out_of_stock" | "on_backorder";

const TO_STOREFRONT: Record<StockStatus, StorefrontStockStatus> = {
    instock: "in_stock",
    outofstock: "out_of_stock",
    onbackorder: "on_backorder",
};

export function isStockStatus(value: unknown): value is StockStatus {
    return typeof value === "string" && (STOCK_STATUSES as readonly string[]).includes(value);
}

export function toStorefrontStockStatus(status: StockStatus): StorefrontStockStatus {
    return TO_STOREFRONT[status];
}

/**
 * The product-level rule over a set of row statuses (the SQL `calibra_product_stock_status`, for rows
 * already in memory). An empty set is unmanaged stock and always available.
 */
export function summarizeStockStatuses(statuses: Iterable<string | null | undefined>): StockStatus {
    const seen = new Set(statuses);
    if (seen.size === 0 || seen.has("instock")) return "instock";
    if (seen.has("onbackorder")) return "onbackorder";
    return "outofstock";
}

type ProductQuery = ReturnType<typeof Product.query>;

/** Narrow a product query to the given product-level statuses (each product is in exactly one). */
export function whereProductStockStatus(query: ProductQuery, statuses: readonly StockStatus[]): void {
    if (statuses.length === 0) return;
    query.whereIn("products.stock_status", [...statuses]);
}

/**
 * "Low stock" for one inventory row: it tracks stock, still has some, and is at or under its own
 * threshold, or the shop's default when the row has none. A product is low when any row is, which
 * also means it is in stock. Used by the admin list filter and badge, the export and the stock report.
 */
export interface LowStockRow {
    manageStock: boolean;
    stockQuantity: number | null;
    lowStockThreshold: number | null;
}

export function isLowStockRow(row: LowStockRow, defaultThreshold: number): boolean {
    if (!row.manageStock) return false;
    const quantity = Number(row.stockQuantity ?? 0);
    return quantity > 0 && quantity <= (row.lowStockThreshold ?? defaultThreshold);
}

/**
 * The same predicate in SQL for an `inventory_items` alias. `placeholder` is the binding slot for
 * the threshold (`?`, or a named `:binding` in a raw query), never an inlined value. With
 * `explicit`, the bound threshold replaces the per-row one (the export's own threshold field).
 */
export function lowStockRowSql(alias: string, placeholder = "?", explicit = false): string {
    const threshold = explicit ? placeholder : `COALESCE(${alias}.low_stock_threshold, ${placeholder})`;
    return `${alias}.manage_stock AND ${alias}.stock_quantity > 0 AND ${alias}.stock_quantity <= ${threshold}`;
}

/** Narrow a product query to products with at least one low-stock row. */
export function whereLowStock(query: ProductQuery, threshold: number, override?: number): void {
    query.whereExists((sub) =>
        sub
            .from("inventory_items as ii")
            .whereRaw("ii.product_id = products.id")
            .whereRaw(lowStockRowSql("ii", "?", override !== undefined), [override ?? threshold])
            .select(db.raw("1")),
    );
}

/** The shop's default low-stock threshold (`inventory.low_stock_threshold_default`). */
export async function defaultLowStockThreshold(): Promise<number> {
    const value = await new SettingsService().get<number>(
        "inventory",
        "low_stock_threshold_default",
        DEFAULT_LOW_STOCK_THRESHOLD,
    );
    const threshold = Number(value);
    return Number.isFinite(threshold) && threshold >= 0 ? threshold : DEFAULT_LOW_STOCK_THRESHOLD;
}
