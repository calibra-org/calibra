import vine from "@vinejs/vine";

export const createReviewValidator = vine.compile(
    vine.object({
        reviewer_name: vine.string().trim().minLength(1).maxLength(200),
        reviewer_email: vine.string().trim().email().maxLength(320),
        body: vine.string().trim().minLength(10).maxLength(5000),
        rating: vine.number().min(1).max(5),
    }),
);

/** `GET /products/:id/reviews` query: `sort=newest` (default) or `sort=helpful` (most "helpful" votes first). */
export const listReviewsValidator = vine.compile(
    vine.object({
        sort: vine.enum(["newest", "helpful"]).optional(),
    }),
);

/** `PUT /products/:id/reviews/:review_id/vote` body: `1` = helpful, `-1` = not helpful. */
export const reviewVoteValidator = vine.compile(
    vine.object({
        value: vine.enum([1, -1]),
    }),
);

export const moderateReviewValidator = vine.compile(
    vine.object({
        status: vine.enum(["pending", "approved", "spam", "trash"]),
    }),
);
