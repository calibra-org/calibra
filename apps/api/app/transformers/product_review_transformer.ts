import { BaseTransformer } from "@adonisjs/core/transformers";

import type ProductReview from "#models/product_review";

/** A jsonb string list (pros / cons); anything else reads as empty. */
function stringList(value: unknown): string[] {
    return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
}

export default class ProductReviewTransformer extends BaseTransformer<ProductReview> {
    toObject() {
        const r = this.resource;
        return {
            id: Number(r.id),
            product_id: Number(r.productId),
            customer_id: r.customerId === null ? null : Number(r.customerId),
            reviewer_name: r.reviewerName,
            body: r.body,
            rating: r.rating,
            status: r.status,
            verified: r.verified,
            title: r.title ?? null,
            pros: stringList(r.pros),
            cons: stringList(r.cons),
            recommended: r.recommended ?? null,
            likes_count: r.likesCount ?? 0,
            dislikes_count: r.dislikesCount ?? 0,
            created_at: r.createdAt?.toISO(),
            /** The shop's public reply, threaded under the review on the storefront. */
            reply:
                r.replyBody === null || r.replyBody === undefined
                    ? null
                    : { body: r.replyBody, replied_at: r.repliedAt?.toUTC().toISO() ?? null },
        };
    }

    forAdmin() {
        const r = this.resource;
        const base = this.toObject();
        return {
            ...base,
            reviewer_email: r.reviewerEmail,
            updated_at: r.updatedAt?.toISO(),
            reply:
                base.reply === null
                    ? null
                    : {
                          ...base.reply,
                          author_user_id: r.replyAuthorUserId === null ? null : Number(r.replyAuthorUserId),
                      },
        };
    }
}
