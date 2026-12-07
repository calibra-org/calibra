import { BaseTransformer } from "@adonisjs/core/transformers";

import type ProductReview from "#models/product_review";
import type { ProductSummary } from "#services/catalog/product_summaries";
import type { ReviewVoteValue } from "#services/review_votes";

/** A jsonb string list (pros / cons); anything else reads as empty. */
function stringList(value: unknown): string[] {
    return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
}

export default class ProductReviewTransformer extends BaseTransformer<ProductReview> {
    /**
     * @param myVote the signed-in shopper's own vote on this review (`null`: none, or a guest) —
     *   only {@link forStorefront} reads it.
     */
    constructor(
        resource: ProductReview,
        private readonly myVote: ReviewVoteValue | null = null,
    ) {
        super(resource);
    }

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
            /**
             * The shop's public reply, threaded under the review on the storefront. An AI app's reply
             * stays hidden until a person publishes it (`reply_draft`, `docs/mcp.md` §3.4).
             */
            reply:
                r.replyBody === null || r.replyBody === undefined || r.replyDraft
                    ? null
                    : { body: r.replyBody, replied_at: r.repliedAt?.toUTC().toISO() ?? null },
        };
    }

    /** The storefront list / vote response: the review plus the viewer's own vote (`my_vote`). */
    forStorefront() {
        return { ...this.toObject(), my_vote: this.myVote };
    }

    forAdmin() {
        const r = this.resource;
        const base = this.toObject();
        return {
            ...base,
            reviewer_email: r.reviewerEmail,
            updated_at: r.updatedAt?.toISO(),
            /** The list embeds its product (`productSummaries`); single-row responses leave it out. */
            ...(r.$extras.product === undefined ? {} : { product: r.$extras.product as ProductSummary | null }),
            /** The admin sees a draft reply too, flagged `draft` until a person publishes it. */
            reply:
                r.replyBody === null || r.replyBody === undefined
                    ? null
                    : {
                          body: r.replyBody,
                          replied_at: r.repliedAt?.toUTC().toISO() ?? null,
                          author_user_id: r.replyAuthorUserId === null ? null : Number(r.replyAuthorUserId),
                          draft: Boolean(r.replyDraft),
                      },
        };
    }
}
