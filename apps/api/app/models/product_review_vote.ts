import { belongsTo } from "@adonisjs/lucid/orm";
import type { BelongsTo } from "@adonisjs/lucid/types/relations";

import { ProductReviewVoteSchema } from "#database/schema";
import ProductReview from "#models/product_review";

/** A customer's "helpful" (`1`) / "not helpful" (`-1`) vote on a review — one per (review, customer). */
export default class ProductReviewVote extends ProductReviewVoteSchema {
    static table = "product_review_votes";

    @belongsTo(() => ProductReview, { foreignKey: "reviewId" })
    declare review: BelongsTo<typeof ProductReview>;
}
