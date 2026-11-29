import vine from "@vinejs/vine";

import { accountReviewsView } from "#table_views/account/reviews";

const pointList = () => vine.array(vine.string().trim().minLength(1).maxLength(120)).maxLength(10);

const reviewFields = {
    rating: vine.number().withoutDecimals().min(1).max(5),
    title: vine.string().trim().maxLength(200).optional().nullable(),
    body: vine.string().trim().minLength(10).maxLength(5000),
    pros: pointList().optional(),
    cons: pointList().optional(),
    recommended: vine.boolean().optional().nullable(),
};

/** `POST /api/v1/account/reviews` — a signed-in shopper's review of a product. */
export const accountReviewCreateValidator = vine.compile(
    vine.object({
        product_id: vine.number().withoutDecimals().positive(),
        ...reviewFields,
    }),
);

/** `PATCH /api/v1/account/reviews/:id` — edit while the review still awaits moderation. */
export const accountReviewUpdateValidator = vine.compile(
    vine.object({
        rating: reviewFields.rating.optional(),
        title: vine.string().trim().maxLength(200).optional().nullable(),
        body: vine.string().trim().minLength(10).maxLength(5000).optional(),
        pros: pointList().optional(),
        cons: pointList().optional(),
        recommended: vine.boolean().optional().nullable(),
    }),
);

/** TableView grammar plus the moderation tab the shopper filters by. */
export const accountReviewListValidator = vine.compile(
    vine.object({
        ...accountReviewsView.schema.getProperties(),
        tab: vine.enum(["pending", "approved", "rejected"]).optional(),
    }),
);
