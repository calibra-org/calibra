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

/** Most units the storefront ever offers in one step when the API reports no cap. */
export const UNCAPPED_LIMIT = 99;

/** The slice of a cart line the stock / price rules read (live fields are optional for older APIs). */
export interface LineStateLike {
    quantity: number;
    price: number;
    max_quantity?: number | null;
    current_price?: number | null;
    purchasable?: boolean;
    stock_status?: string | null;
    /** While a deal prices the line: the most units at the deal price (per-order limit or what is left). */
    deal_limit?: { quantity: number; reason: "per_order_limit" | "remaining" } | null;
}

/**
 * The highest quantity the stepper allows for a line: the API's live stock cap and the live deal's
 * limit, whichever is lower, else {@link UNCAPPED_LIMIT}.
 */
export function lineLimit(line: Pick<LineStateLike, "max_quantity" | "deal_limit">): number {
    const caps = [line.max_quantity, line.deal_limit?.quantity].filter((cap): cap is number => typeof cap === "number");
    if (caps.length === 0) return UNCAPPED_LIMIT;
    return Math.max(0, Math.min(...caps, UNCAPPED_LIMIT));
}

/** Clamp a stepper value into 1 … the line's limit (never below 1; removing is a separate action). */
export function clampToLimit(requested: number, line: Pick<LineStateLike, "max_quantity" | "deal_limit">): number {
    if (!Number.isFinite(requested)) return 1;
    return Math.max(1, Math.min(Math.trunc(requested), Math.max(1, lineLimit(line))));
}

export type LineIssue =
    | { kind: "outOfStock" }
    | { kind: "unavailable" }
    | { kind: "overStock"; available: number }
    | { kind: "dealLimit"; limit: number; reason: "per_order_limit" | "remaining" }
    | { kind: "priceChanged"; from: number; to: number };

/**
 * What is wrong with a line right now, by the API's live fields, most severe first. Every issue
 * blocks checkout until the shopper resolves it (remove, lower the quantity, or accept the price).
 */
export function lineIssues(line: LineStateLike): LineIssue[] {
    if (line.stock_status === "out_of_stock" || line.max_quantity === 0) return [{ kind: "outOfStock" }];
    if (line.purchasable === false) return [{ kind: "unavailable" }];
    const issues: LineIssue[] = [];
    if (line.max_quantity !== null && line.max_quantity !== undefined && line.quantity > line.max_quantity) {
        issues.push({ kind: "overStock", available: line.max_quantity });
    }
    if (line.deal_limit && line.quantity > line.deal_limit.quantity && line.current_price === line.price) {
        issues.push({ kind: "dealLimit", limit: line.deal_limit.quantity, reason: line.deal_limit.reason });
    }
    if (line.current_price !== null && line.current_price !== undefined && line.current_price !== line.price) {
        issues.push({ kind: "priceChanged", from: line.price, to: line.current_price });
    }
    return issues;
}

/** Lines that block checkout, with their issues. */
export function cartBlockers<T extends LineStateLike>(lines: T[]): { line: T; issues: LineIssue[] }[] {
    return lines.map((line) => ({ line, issues: lineIssues(line) })).filter((entry) => entry.issues.length > 0);
}

/**
 * Merge several products' related-id lists into one suggestion list: ids related to more of the
 * cart's products rank first, ties keep first-seen order; `exclude` (already in the cart) is dropped.
 */
export function rankRelated(lists: readonly (readonly number[])[], exclude: ReadonlySet<number>, limit: number): number[] {
    const score = new Map<number, number>();
    const order: number[] = [];
    for (const list of lists) {
        for (const id of list) {
            if (exclude.has(id)) continue;
            if (!score.has(id)) order.push(id);
            score.set(id, (score.get(id) ?? 0) + 1);
        }
    }
    return order
        .map((id, index) => ({ id, index, score: score.get(id)! }))
        .sort((a, b) => b.score - a.score || a.index - b.index)
        .slice(0, limit)
        .map((entry) => entry.id);
}
