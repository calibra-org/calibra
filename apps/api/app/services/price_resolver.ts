import { DateTime } from "luxon";

import type Product from "#models/product";
import type ProductVariation from "#models/product_variation";
import { type DealLike, pickDeal } from "#services/merchandising/deal_rules";

export interface ResolvedPrice {
    regularPrice: bigint | number | null;
    /** The price the customer pays: the live deal price, else the live sale price, else regular. */
    effectivePrice: bigint | number | null;
    /** True when a deal or a sale price is currently active (a deal counts as a sale item). */
    onSale: boolean;
    /** The live deal that set `effectivePrice`, or `null` when no deal applies. */
    deal: DealLike | null;
}

type PriceFields = Pick<Product, "regularPrice" | "salePrice" | "saleStartsAt" | "saleEndsAt">;

/**
 * Resolve the effective price for a product or variation at a given instant — the single price
 * rule every money path (cart, order, coupons, transformers) goes through. Precedence:
 *
 * 1. **Live deal** — a curated deal inside its `[starts_at, ends_at)` window, switched on, with
 *    its cap not used up. Deals come from `deals` or, when omitted, the product's preloaded `deals`
 *    relation (`preloadDeals`). A variation's own deal beats the product-wide deal.
 * 2. **Live sale** — `sale_price` with (a) `sale_starts_at` null or past, (b) `sale_ends_at` null
 *    or future.
 * 3. **Regular price.**
 *
 * A variation's own price always overrides the parent product's when present; only fields the
 * variation leaves null fall back to the product. `variation` undefined prices the product as a
 * card (its headline deal: product-wide, else the cheapest live variation deal); `null` prices a
 * simple product line (product-wide deal only).
 */
export function resolvePrice(
    product: PriceFields & { deals?: readonly DealLike[] },
    variation?:
        | (Pick<ProductVariation, "regularPrice" | "salePrice" | "saleStartsAt" | "saleEndsAt"> &
              Partial<Pick<ProductVariation, "id">>)
        | null,
    now: DateTime = DateTime.utc(),
    deals?: readonly DealLike[] | null,
): ResolvedPrice {
    const regular = variation?.regularPrice ?? product.regularPrice;
    const sale = variation?.salePrice ?? product.salePrice;
    const startsAt = variation?.saleStartsAt ?? product.saleStartsAt;
    const endsAt = variation?.saleEndsAt ?? product.saleEndsAt;

    const target = dealTarget(variation);
    const deal = pickDeal(deals ?? product.deals ?? null, target, now);
    if (deal) {
        return { regularPrice: regular ?? null, effectivePrice: deal.dealPrice, onSale: true, deal };
    }

    const saleActive = sale !== null && sale !== undefined && withinWindow(now, startsAt, endsAt);
    return {
        regularPrice: regular ?? null,
        effectivePrice: saleActive ? sale : (regular ?? null),
        onSale: saleActive,
        deal: null,
    };
}

/** Which deal may price the target: the headline deal for a card, else the line's variation (or product-wide). */
function dealTarget(variation: { id?: bigint | number } | null | undefined): number | null | "any" {
    if (variation === undefined) return "any";
    if (variation === null || variation.id === undefined) return null;
    return Number(variation.id);
}

function withinWindow(now: DateTime, startsAt: DateTime | null, endsAt: DateTime | null): boolean {
    if (startsAt && now < startsAt) return false;
    if (endsAt && now > endsAt) return false;
    return true;
}
