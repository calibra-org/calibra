import ProductReview from "#models/product_review";
import ProductReviewVote from "#models/product_review_vote";
import { withTenantTransaction } from "#services/tenant_context";

/** `1` = "helpful", `-1` = "not helpful". */
export type ReviewVoteValue = 1 | -1;

/** Narrows a stored vote value to {@link ReviewVoteValue} (anything else reads as no vote). */
export function asVoteValue(value: unknown): ReviewVoteValue | null {
    const n = Number(value);
    if (n === 1) return 1;
    if (n === -1) return -1;
    return null;
}

/**
 * The given customer's vote on each of `reviewIds` (reviews they haven't voted on are absent). One
 * query for a whole list, so the review list can say which thumb is "mine" on every card.
 */
export async function votesByCustomer(customerId: number, reviewIds: number[]): Promise<Map<number, ReviewVoteValue>> {
    const result = new Map<number, ReviewVoteValue>();
    if (reviewIds.length === 0) return result;
    const rows = await ProductReviewVote.query().where("customer_id", customerId).whereIn("review_id", reviewIds);
    for (const row of rows) {
        const value = asVoteValue(row.value);
        if (value !== null) result.set(Number(row.reviewId), value);
    }
    return result;
}

/** How a vote change moves the two counters: `next` minus `current`, per side. */
export function voteDelta(current: ReviewVoteValue | null, next: ReviewVoteValue | null): { likes: number; dislikes: number } {
    const side = (value: ReviewVoteValue | null, wanted: ReviewVoteValue) => (value === wanted ? 1 : 0);
    return {
        likes: side(next, 1) - side(current, 1),
        dislikes: side(next, -1) - side(current, -1),
    };
}

/**
 * Sets (`1` / `-1`), switches, or clears (`null`) `customerId`'s vote on `reviewId`, and moves the
 * review's denormalized `likes_count` / `dislikes_count` by the same delta in the same transaction.
 *
 * The review row is locked first, so concurrent votes on one review (including a double tap from
 * the same shopper) serialize: each sees the previous one's vote row and counters. A request that
 * asks for the vote the customer already has is a no-op — no row write, no counter write — and
 * returns the current state. The review's own `updated_at` is never touched: a vote is not an edit.
 */
export async function castReviewVote(
    reviewId: number,
    customerId: number,
    next: ReviewVoteValue | null,
): Promise<{ review: ProductReview; myVote: ReviewVoteValue | null }> {
    return withTenantTransaction(async (trx) => {
        const review = await ProductReview.query({ client: trx }).where("id", reviewId).forUpdate().firstOrFail();
        const existing = await ProductReviewVote.query({ client: trx })
            .where("review_id", reviewId)
            .where("customer_id", customerId)
            .first();
        const current = existing ? asVoteValue(existing.value) : null;
        if (current === next) return { review, myVote: current };

        if (next === null) {
            await existing!.useTransaction(trx).delete();
        } else if (existing) {
            existing.value = next;
            await existing.useTransaction(trx).save();
        } else {
            await ProductReviewVote.create({ reviewId, customerId, value: next }, { client: trx });
        }

        const delta = voteDelta(current, next);
        await trx
            .from("product_reviews")
            .where("id", reviewId)
            .update({
                likes_count: trx.raw("likes_count + ?", [delta.likes]),
                dislikes_count: trx.raw("dislikes_count + ?", [delta.dislikes]),
            });
        review.likesCount = (review.likesCount ?? 0) + delta.likes;
        review.dislikesCount = (review.dislikesCount ?? 0) + delta.dislikes;
        return { review, myVote: next };
    });
}
