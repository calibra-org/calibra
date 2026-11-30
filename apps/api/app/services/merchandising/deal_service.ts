import type { TransactionClientContract } from "@adonisjs/lucid/types/database";
import { DateTime } from "luxon";

import { CartRuleException } from "#exceptions/domain_exceptions";
import type Order from "#models/order";
import OrderLineItem from "#models/order_line_item";
import type Product from "#models/product";
import type ProductVariation from "#models/product_variation";
import { type DealLike, dealRemaining, preloadDeals } from "#services/merchandising/deal_rules";
import { resolvePrice } from "#services/price_resolver";

/**
 * The deal side of the money paths: the per-order limit the cart enforces, and the cap counter an
 * order reserves when it is placed and releases when it is cancelled or its payment fails.
 *
 * The counter is moved with one conditional `UPDATE … WHERE quantity_sold + n <= quantity_cap`
 * on the request transaction: Postgres row-locks the deal for the rest of the transaction and
 * re-checks the condition after a concurrent writer commits, so two orders racing for the last
 * units can never push `quantity_sold` past the cap (the table CHECK is the backstop).
 */

/** Why a quantity is refused at the deal price. */
export interface DealLimitViolation {
    code: "E_DEAL_ORDER_LIMIT" | "E_DEAL_REMAINING";
    limit: number;
}

/** Loads the not-yet-over deals onto `product` (no-op when they are already loaded). */
export async function loadDeals(product: Product): Promise<Product> {
    if (Array.isArray((product as { deals?: unknown }).deals)) return product;
    await product.load("deals", preloadDeals);
    return product;
}

/**
 * The most units one order may hold of this product / variation while its deal is live:
 * `per_order_limit`, and the units left under the cap. `null` when no deal is live or nothing
 * limits it.
 */
export function dealQuantityLimit(deal: DealLike | null): { quantity: number; reason: "per_order_limit" | "remaining" } | null {
    if (!deal) return null;
    const remaining = dealRemaining(deal);
    const perOrder = deal.perOrderLimit;
    if (perOrder === null && remaining === null) return null;
    if (remaining !== null && (perOrder === null || remaining < perOrder)) return { quantity: remaining, reason: "remaining" };
    return { quantity: perOrder!, reason: "per_order_limit" };
}

/** Whether `quantity` breaks the live deal's per-order limit or remaining allocation. */
export function dealLimitViolation(
    product: Product,
    variation: ProductVariation | null,
    quantity: number,
    now: DateTime = DateTime.utc(),
): DealLimitViolation | null {
    const { deal } = resolvePrice(product, variation, now);
    const limit = dealQuantityLimit(deal);
    if (!limit || quantity <= limit.quantity) return null;
    return { code: limit.reason === "remaining" ? "E_DEAL_REMAINING" : "E_DEAL_ORDER_LIMIT", limit: limit.quantity };
}

/** Thrown when an order cannot reserve its deal units (the cap ran out, or the limit dropped). */
export class DealUnavailableException extends CartRuleException {
    constructor(productId: number, remaining: number | null) {
        super("E_DEAL_SOLD_OUT", "The deal price is no longer available for this quantity", 409, {
            product_id: productId,
            remaining,
        });
    }
}

/**
 * Stamps each line of a placed order with the deal it was priced against (`order_line_items.deal_id`),
 * so the reservation and a later release count exactly those units.
 */
export async function stampOrderDeals(
    order: Order,
    lines: readonly { productId: number; variationId: number | null; dealId: number | null }[],
    trx: TransactionClientContract,
): Promise<void> {
    for (const line of lines) {
        const query = OrderLineItem.query({ client: trx })
            .where("order_id", Number(order.id))
            .where("product_id", line.productId);
        if (line.variationId === null) query.whereNull("variation_id");
        else query.where("variation_id", line.variationId);
        await query.update({ deal_id: line.dealId });
    }
}

/**
 * Reserves every deal-priced line of `order` against its deal's cap and re-checks the per-order
 * limit. Returns the product ids whose deal counters moved (their cached payloads changed).
 */
export async function reserveOrderDeals(order: Order, trx: TransactionClientContract): Promise<number[]> {
    const lines = await OrderLineItem.query({ client: trx }).where("order_id", Number(order.id)).whereNotNull("deal_id");
    const touched: number[] = [];
    for (const line of lines) {
        const dealId = Number(line.dealId);
        const quantity = line.quantity;
        const result = await trx.rawQuery(
            `UPDATE deals
                SET quantity_sold = quantity_sold + ?, updated_at = now()
              WHERE id = ?
                AND (quantity_cap IS NULL OR quantity_sold + ? <= quantity_cap)
                AND (per_order_limit IS NULL OR ? <= per_order_limit)
          RETURNING quantity_cap, quantity_sold`,
            [quantity, dealId, quantity, quantity],
        );
        if ((result.rows ?? []).length === 0) {
            const current = await trx.from("deals").where("id", dealId).select("quantity_cap", "quantity_sold").first();
            const remaining =
                current && current.quantity_cap !== null
                    ? Math.max(0, Number(current.quantity_cap) - Number(current.quantity_sold))
                    : null;
            throw new DealUnavailableException(Number(line.productId), remaining);
        }
        touched.push(Number(line.productId));
    }
    return touched;
}

/** Gives back the units `order` reserved (cancel, failed or expired payment). Never goes below zero. */
export async function releaseOrderDeals(order: Order, trx: TransactionClientContract): Promise<number[]> {
    const lines = await OrderLineItem.query({ client: trx }).where("order_id", Number(order.id)).whereNotNull("deal_id");
    const touched: number[] = [];
    for (const line of lines) {
        await trx.rawQuery(`UPDATE deals SET quantity_sold = GREATEST(0, quantity_sold - ?), updated_at = now() WHERE id = ?`, [
            line.quantity,
            Number(line.dealId),
        ]);
        touched.push(Number(line.productId));
    }
    return touched;
}
