/** The slice of a cart the header badge and summaries need. */
export interface CartCountable {
    items: { quantity: number }[];
}

/** Total units in the cart (the header badge). */
export function cartItemCount(cart: CartCountable | null | undefined): number {
    if (!cart) return 0;
    return cart.items.reduce((sum, line) => sum + Math.max(0, line.quantity), 0);
}

/**
 * Human-readable option labels captured on a cart/order line (`attributes_snapshot`), e.g.
 * `["Color: Red", "Size: M"]`. The snapshot is free-form JSON, so only string/number leaves are used.
 */
export function snapshotLabels(snapshot: Record<string, unknown> | null | undefined): string[] {
    if (!snapshot) return [];
    const labels: string[] = [];
    for (const [key, value] of Object.entries(snapshot)) {
        if (typeof value === "string" || typeof value === "number") labels.push(`${key}: ${value}`);
        else if (value && typeof value === "object" && "name" in value && "value" in value) {
            const pair = value as { name: unknown; value: unknown };
            if (typeof pair.name === "string" && (typeof pair.value === "string" || typeof pair.value === "number")) {
                labels.push(`${pair.name}: ${pair.value}`);
            }
        }
    }
    return labels;
}

/** Clamp a requested quantity into the range the cart accepts (1 … 99, or 1 when sold individually). */
export function clampQuantity(requested: number, soldIndividually = false): number {
    if (!Number.isFinite(requested)) return 1;
    const max = soldIndividually ? 1 : 99;
    return Math.min(max, Math.max(1, Math.trunc(requested)));
}

/**
 * The display rows of a cart/order total box, straight from the API's computed totals. The rows add
 * up to `grand_total` by the API's own formula (items + shipping + tax − discount − discount tax);
 * nothing is recomputed here, rows are only selected and labelled.
 */
export interface TotalsLike {
    items_total: number;
    shipping_total: number;
    discount_total: number;
    discount_tax_total?: number;
    tax_total: number;
    grand_total: number;
}

export type TotalRow = { key: "subtotal" | "discount" | "shipping" | "tax" | "total"; amount: number };

export function totalRows(totals: TotalsLike, options: { showShipping: boolean }): TotalRow[] {
    const rows: TotalRow[] = [{ key: "subtotal", amount: totals.items_total }];
    const discount = totals.discount_total + (totals.discount_tax_total ?? 0);
    if (discount > 0) rows.push({ key: "discount", amount: -discount });
    if (options.showShipping) rows.push({ key: "shipping", amount: totals.shipping_total });
    if (totals.tax_total > 0) rows.push({ key: "tax", amount: totals.tax_total });
    rows.push({ key: "total", amount: totals.grand_total });
    return rows;
}
