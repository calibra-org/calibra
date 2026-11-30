import type { HttpContext } from "@adonisjs/core/http";

import { AccountRuleException } from "#exceptions/domain_exceptions";
import Product from "#models/product";
import ProductReview from "#models/product_review";
import { numericParam, requireShopper } from "#services/account/shopper";
import { notifyAdmins } from "#services/notifications/admin_notifier";
import { castReviewVote, type ReviewVoteValue, votesByCustomer } from "#services/review_votes";
import { optionalCustomer } from "#services/shopper_context";
import { resource } from "#transformers/api_envelope";
import ProductReviewTransformer from "#transformers/product_review_transformer";
import { createReviewValidator, listReviewsValidator, reviewVoteValidator } from "#validators/catalog/review_validator";

export default class ReviewsController {
    /**
     * `GET /api/v1/products/:id/reviews` — public list of approved reviews, newest first or
     * (`?sort=helpful`) most "helpful" votes first. Each review carries the viewer's own `my_vote`.
     */
    async index(ctx: HttpContext) {
        const productId = ctx.params.id;
        const product = await Product.find(productId);
        if (!product) {
            return ctx.response.status(404).json({ error: "product_not_found" });
        }
        const { sort } = await listReviewsValidator.validate(ctx.request.qs());
        const query = ProductReview.query().where("product_id", String(product.id)).where("status", "approved");
        if (sort === "helpful") {
            query.orderBy("likes_count", "desc").orderBy("dislikes_count", "asc");
        }
        const reviews = await query.orderBy("created_at", "desc").orderBy("id", "desc");
        /** A signed-in shopper sees which thumb is theirs; guests get `my_vote: null` everywhere. */
        const customer = await optionalCustomer(ctx);
        const mine = customer
            ? await votesByCustomer(
                  Number(customer.id),
                  reviews.map((review) => Number(review.id)),
              )
            : new Map<number, ReviewVoteValue>();
        return {
            data: reviews.map((review) =>
                new ProductReviewTransformer(review, mine.get(Number(review.id)) ?? null).forStorefront(),
            ),
        };
    }

    /**
     * `PUT /api/v1/products/:id/reviews/:review_id/vote` — "helpful" (`1`) / "not helpful" (`-1`).
     * Members only (the route is behind `auth`): a vote belongs to the shopper's customer row. Sets,
     * switches, or (same value again) leaves the vote as it is — a same-value request writes nothing.
     */
    async vote(ctx: HttpContext) {
        const { value } = await ctx.request.validateUsing(reviewVoteValidator);
        return this.applyVote(ctx, value as ReviewVoteValue);
    }

    /** `DELETE /api/v1/products/:id/reviews/:review_id/vote` — take the vote back (no vote: no-op). */
    async unvote(ctx: HttpContext) {
        return this.applyVote(ctx, null);
    }

    /**
     * Only approved reviews of a live product can be voted on (anything else is a 404, exactly as
     * the public list hides it), and never the shopper's own review (403).
     */
    private async applyVote(ctx: HttpContext, value: ReviewVoteValue | null) {
        const { customer } = await requireShopper(ctx);
        const productId = numericParam(ctx.params.id, "Review not found");
        const reviewId = numericParam(ctx.params.review_id, "Review not found");
        const review = await ProductReview.query()
            .where("id", reviewId)
            .where("product_id", productId)
            .where("status", "approved")
            .whereHas("product", (product) => product.whereNull("deleted_at"))
            .first();
        if (!review) throw new AccountRuleException("E_REVIEW_NOT_FOUND", "Review not found", 404);
        if (review.customerId !== null && Number(review.customerId) === Number(customer.id)) {
            throw new AccountRuleException("E_REVIEW_VOTE_OWN", "You can't vote on your own review", 403);
        }
        const result = await castReviewVote(reviewId, Number(customer.id), value);
        return { data: new ProductReviewTransformer(result.review, result.myVote).forStorefront() };
    }

    /**
     * `POST /api/v1/products/:id/reviews` — submit a review. Lands as `pending` regardless of the
     * submitter; a moderator approves it later. `customer_id` is currently always written as
     * `null` — even when the request carries a session token, this endpoint snapshots only the
     * caller-supplied `reviewer_name` / `reviewer_email`. Wiring it to `ctx.auth.user?.customer.id`
     * is purely additive.
     */
    async store(ctx: HttpContext) {
        const productId = ctx.params.id;
        const product = await Product.find(productId);
        if (!product) {
            return ctx.response.status(404).json({ error: "product_not_found" });
        }
        if (!product.reviewsAllowed) {
            return ctx.response.status(403).json({ error: "reviews_disabled" });
        }
        const payload = await ctx.request.validateUsing(createReviewValidator);
        const review = await ProductReview.create({
            productId: product.id,
            customerId: null,
            reviewerName: payload.reviewer_name,
            reviewerEmail: payload.reviewer_email,
            body: payload.body,
            rating: payload.rating,
            status: "pending",
            verified: false,
        });
        /** Every new review waits for moderation — put it in the admins' bell. */
        await notifyAdmins({
            type: "review.pending",
            titleKey: "notifications.review_pending.title",
            bodyKey: "notifications.review_pending.body",
            params: { reviewer: review.reviewerName, rating: review.rating },
            entityKind: "review",
            entityId: review.id,
        });
        ctx.response.status(201);
        return resource(ProductReviewTransformer.transform(review));
    }
}
