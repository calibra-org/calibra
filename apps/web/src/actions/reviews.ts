"use server";

import { getTranslations } from "next-intl/server";
import { cookies } from "next/headers";

import { type ActionResult, fail, invalid, ok } from "#/actions/result";
import { apiServer } from "#/lib/api";
import type { ReviewVote, ReviewVoteState } from "#/lib/review-votes";

/**
 * "Was this review helpful?" votes. Members only: the API answers a guest with 401, so the client
 * sends guests to sign in instead, after remembering the tap in a short-lived httpOnly cookie
 * ({@link PENDING_REVIEW_VOTE_COOKIE}) that OTP sign-in applies (`verifyOtp` →
 * {@link applyPendingReviewVote}) — the same shape as the heart's pending favourite.
 */
const PENDING_REVIEW_VOTE_COOKIE = "calibra_pending_review_vote";

const positive = (n: number) => Number.isSafeInteger(n) && n > 0;

/** Set (`1` / `-1`) or clear (`null`) the shopper's vote; returns the review's saved counts and vote. */
export async function voteReview(productId: number, reviewId: number, vote: ReviewVote): Promise<ActionResult<ReviewVoteState>> {
    if (!positive(productId) || !positive(reviewId) || (vote !== null && vote !== 1 && vote !== -1)) {
        const t = await getTranslations("errors");
        return invalid(t("generic"), null, "E_VALIDATION");
    }
    try {
        const api = await apiServer();
        const params = { path: { id: productId, review_id: reviewId } };
        const { data } =
            vote === null
                ? await api.storefront.DELETE("/api/v1/products/{id}/reviews/{review_id}/vote", { params })
                : await api.storefront.PUT("/api/v1/products/{id}/reviews/{review_id}/vote", { params, body: { value: vote } });
        const review = data!.data;
        return ok({ likes: review.likes_count ?? 0, dislikes: review.dislikes_count ?? 0, mine: review.my_vote ?? null });
    } catch (error) {
        return fail(error, "account");
    }
}

/** A guest pressed a thumb: remember it for 15 minutes so sign-in can cast it. */
export async function rememberPendingReviewVote(productId: number, reviewId: number, vote: 1 | -1): Promise<void> {
    if (!positive(productId) || !positive(reviewId) || (vote !== 1 && vote !== -1)) return;
    const store = await cookies();
    store.set(PENDING_REVIEW_VOTE_COOKIE, `${productId}:${reviewId}:${vote}`, {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        maxAge: 15 * 60,
    });
}

/**
 * Cast (and forget) a vote a guest pressed before signing in. Never fails sign-in: a refused vote
 * (their own review, a review taken down meanwhile) is simply dropped.
 */
export async function applyPendingReviewVote(): Promise<boolean> {
    try {
        const store = await cookies();
        const raw = store.get(PENDING_REVIEW_VOTE_COOKIE)?.value;
        if (!raw) return false;
        store.delete(PENDING_REVIEW_VOTE_COOKIE);
        const [productId, reviewId, value] = raw.split(":").map(Number);
        if (!positive(productId) || !positive(reviewId) || (value !== 1 && value !== -1)) return false;
        const api = await apiServer();
        await api.storefront.PUT("/api/v1/products/{id}/reviews/{review_id}/vote", {
            params: { path: { id: productId, review_id: reviewId } },
            body: { value },
        });
        return true;
    } catch {
        return false;
    }
}
