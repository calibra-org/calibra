import { BaseTransformer } from "@adonisjs/core/transformers";

import type Product from "#models/product";
import type ProductImage from "#models/product_image";
import type ProductReview from "#models/product_review";
import { pickVariantUrl } from "#services/media_variants";
import { pickTranslation } from "#transformers/i18n_helpers";

/** Moderation status as the shopper sees it — spam and trash both read as "rejected". */
export type ShopperReviewStatus = "pending" | "approved" | "rejected";

export function shopperReviewStatus(status: string): ShopperReviewStatus {
    if (status === "approved") return "approved";
    if (status === "pending") return "pending";
    return "rejected";
}

function stringList(value: unknown): string[] {
    return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
}

/**
 * Compact product card (name + slug in the request locale, first gallery thumbnail). The caller
 * preloads `translations` and `images.media`.
 */
export function productCard(product: Product | null | undefined, locale: string) {
    if (!product) return null;
    const translation = pickTranslation(product.translations ?? [], locale);
    const images = ((product.images ?? []) as ProductImage[]).slice().sort((a, b) => a.position - b.position);
    return {
        id: Number(product.id),
        name: translation?.name ?? "",
        slug: translation?.slug ?? null,
        image_url: pickVariantUrl(images[0]?.media, "thumbnail"),
    };
}

/** A review in the shopper's "my reviews" list: their text, rating, moderation status and product. */
export default class AccountReviewTransformer extends BaseTransformer<ProductReview> {
    constructor(
        resource: ProductReview,
        private readonly locale: string,
    ) {
        super(resource);
    }

    toObject() {
        const r = this.resource;
        const status = shopperReviewStatus(r.status);
        return {
            id: Number(r.id),
            product: productCard(r.$preloaded.product as Product | undefined, this.locale),
            rating: r.rating,
            title: r.title ?? null,
            body: r.body,
            pros: stringList(r.pros),
            cons: stringList(r.cons),
            recommended: r.recommended ?? null,
            status,
            editable: status === "pending",
            verified: r.verified,
            /** A draft reply (an AI app's, not yet published) is not shown to the shopper. */
            reply:
                r.replyBody === null || r.replyBody === undefined || r.replyDraft
                    ? null
                    : { body: r.replyBody, replied_at: r.repliedAt?.toUTC().toISO() ?? null },
            created_at: r.createdAt?.toISO() ?? null,
            updated_at: r.updatedAt?.toISO() ?? null,
        };
    }
}
