import { DateTime } from "luxon";

import type Coupon from "#models/coupon";
import type Product from "#models/product";
import type ProductVariation from "#models/product_variation";
import { type DiscountChange, lowestEffectivePrice, type PriceChange } from "#services/ai/budget_service";
import type { DealLike } from "#services/merchandising/deal_rules";
import { resolvePrice } from "#services/price_resolver";

/**
 * What a coupon or deal write means for the AI budgets (`docs/mcp.md` §7.4): the discount it sets
 * (`coupon_max_percent`, `coupon_max_fixed_rial`) and, for a deal, the change to its target's
 * effective selling price (`price_drift_max_pct`). The write controllers check these at execution
 * time; the plans service renders the same values for an `over_budget` plan's dry run.
 */

/** A coupon write's discount fields, as the request body or the stored coupon gives them. */
export interface CouponDiscountFields {
    discount_type?: string;
    amount_minor?: number | null;
    amount_percent?: number | null;
    product_constraints?: ReadonlyArray<{ product_id: number; mode: string }>;
    category_constraints?: ReadonlyArray<{ category_id: number; mode: string }>;
}

/** The coupon as it will be after the write, reduced to what the budgets read. */
export interface CouponDiscountTarget {
    type: string | undefined;
    amountMinor: number | null;
    amountPercent: number | null;
    productIds: number[];
    categoryIds: number[];
}

function included<T extends { mode: string }>(list: readonly T[], id: (row: T) => number): number[] {
    return list.filter((row) => row.mode === "include").map(id);
}

/**
 * Merges a coupon write's body over the stored coupon (`null` on create). Load the coupon's
 * `productConstraints` and `categoryConstraints` first.
 */
export function couponDiscountTarget(payload: CouponDiscountFields, coupon: Coupon | null): CouponDiscountTarget {
    const storedPercent =
        coupon?.amountPercent === null || coupon?.amountPercent === undefined ? null : Number(coupon.amountPercent);
    const storedMinor = coupon?.amountMinor === null || coupon?.amountMinor === undefined ? null : Number(coupon.amountMinor);
    return {
        type: payload.discount_type ?? coupon?.discountType,
        amountMinor: payload.amount_minor !== undefined ? payload.amount_minor : storedMinor,
        amountPercent: payload.amount_percent !== undefined ? payload.amount_percent : storedPercent,
        productIds:
            payload.product_constraints !== undefined
                ? included(payload.product_constraints, (row) => row.product_id)
                : included(coupon?.productConstraints ?? [], (row) => Number(row.productId)),
        categoryIds:
            payload.category_constraints !== undefined
                ? included(payload.category_constraints, (row) => row.category_id)
                : included(coupon?.categoryConstraints ?? [], (row) => Number(row.categoryId)),
    };
}

/**
 * The discount a coupon sets, or `null` when it sets none the budgets cap (`free_shipping`). A
 * `fixed_product` amount also carries the lowest effective price it applies to, so it is capped as a
 * percent too.
 */
export async function couponDiscountChange(target: CouponDiscountTarget): Promise<DiscountChange | null> {
    if (target.type === "percent") return { percent: target.amountPercent, fixedRial: null, lowestPriceRial: null };
    if (target.type !== "fixed_cart" && target.type !== "fixed_product") return null;
    const lowest = target.type === "fixed_product" ? await lowestEffectivePrice(target.productIds, target.categoryIds) : null;
    return { percent: null, fixedRial: target.amountMinor, lowestPriceRial: lowest };
}

/** A deal's discount against its target's regular price: percent off and Rial off. */
export function dealDiscountChange(regularRial: number, dealPriceRial: number): DiscountChange {
    const off = regularRial - dealPriceRial;
    return {
        percent: Math.round((off * 10_000) / regularRial) / 100,
        fixedRial: off,
        lowestPriceRial: null,
    };
}

/** A deal as it will be after a write, for {@link dealPriceChange}. */
export interface WrittenDeal {
    /** The stored deal's id, `null` for a new deal. */
    id: number | null;
    variationId: number | null;
    dealPriceRial: number;
    isActive: boolean;
}

/**
 * The change a deal write makes to its target's effective selling price, for the price-drift budget:
 * today's effective price against the price the target sells at while the written deal runs. The
 * written deal's window is treated as live now, so a scheduled deal is held to today's baseline when
 * it is written rather than slipping past the budget when it starts; its cap is ignored. Switching a
 * deal off counts as the change back to the price without it. Load the product's deals first
 * (`loadProductDeals`).
 */
export function dealPriceChange(
    product: Product,
    variation: ProductVariation | null,
    written: WrittenDeal,
    now: DateTime = DateTime.utc(),
): PriceChange {
    const deals = ((product as { deals?: readonly DealLike[] }).deals ?? []).filter(
        (deal) => written.id === null || Number(deal.id) !== written.id,
    );
    const live: DealLike[] = written.isActive
        ? [
              {
                  id: written.id ?? 0,
                  productId: product.id,
                  variationId: written.variationId,
                  dealPrice: written.dealPriceRial,
                  startsAt: now.minus({ minutes: 1 }),
                  endsAt: now.plus({ days: 1 }),
                  quantityCap: null,
                  quantitySold: 0,
                  perOrderLimit: null,
                  isActive: true,
              },
          ]
        : [];
    const before = resolvePrice(product as never, variation, now).effectivePrice;
    const after = resolvePrice(product as never, variation, now, [...deals, ...live]).effectivePrice;
    return {
        kind: variation === null ? "product" : "variation",
        id: Number(variation === null ? product.id : variation.id),
        before: before === null ? null : Number(before),
        after: after === null ? null : Number(after),
    };
}
