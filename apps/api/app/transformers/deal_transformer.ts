import { BaseTransformer } from "@adonisjs/core/transformers";
import { DateTime } from "luxon";

import type Deal from "#models/deal";
import { pickVariantUrl } from "#services/media_variants";
import { dealRemaining, dealSoldPercent, dealStatus, discountPercent } from "#services/merchandising/deal_rules";
import { resolvePrice } from "#services/price_resolver";
import { pickTranslation } from "#transformers/i18n_helpers";

/**
 * Admin deal row (Marketing → Deals). Expects `product` (translations, images.media) and
 * `variation` (translations) preloaded. `normal_price` is what the item costs without the deal
 * (live sale, else regular) — the strike-through price and the base of `discount_percent`.
 */
export default class DealTransformer extends BaseTransformer<Deal> {
    constructor(
        resource: Deal,
        protected locale: string = "fa",
        protected now: DateTime = DateTime.utc(),
        /** Variation id → its attribute terms in this locale ("Blue · 128GB"), from `variationLabels()`. */
        protected labels: ReadonlyMap<number, string> = new Map(),
    ) {
        super(resource);
    }

    toObject() {
        const deal = this.resource;
        const product = deal.product;
        const variation = deal.variationId === null ? null : (deal.variation ?? null);
        const images = (product?.images ?? []).slice().sort((a, b) => a.position - b.position);
        const normal = product ? resolvePrice(product, variation ?? undefined, this.now, []) : null;
        const regular = normal?.regularPrice === null || normal?.regularPrice === undefined ? null : Number(normal.regularPrice);
        const normalPrice =
            normal?.effectivePrice === null || normal?.effectivePrice === undefined ? null : Number(normal.effectivePrice);
        const dealPrice = Number(deal.dealPrice);
        return {
            id: Number(deal.id),
            product: {
                id: Number(deal.productId),
                name: pickTranslation(product?.translations, this.locale)?.name ?? null,
                sku: product?.sku ?? null,
                type: product?.type ?? "simple",
                image_url: pickVariantUrl(images[0]?.media, "thumbnail"),
            },
            variation:
                variation === null
                    ? null
                    : {
                          id: Number(variation.id),
                          sku: variation.sku ?? null,
                          label: this.labels.get(Number(variation.id)) ?? null,
                      },
            deal_price: dealPrice,
            regular_price: regular,
            normal_price: normalPrice,
            discount_percent: discountPercent(regular, dealPrice),
            starts_at: deal.startsAt.toUTC().toISO()!,
            ends_at: deal.endsAt.toUTC().toISO()!,
            quantity_cap: deal.quantityCap,
            quantity_sold: deal.quantitySold,
            sold_percent: dealSoldPercent(deal),
            remaining: dealRemaining(deal),
            per_order_limit: deal.perOrderLimit,
            is_active: deal.isActive,
            position: deal.position,
            status: dealStatus(deal, this.now),
            created_at: deal.createdAt?.toISO() ?? null,
            updated_at: deal.updatedAt?.toISO() ?? null,
        };
    }
}
