import { createTableView } from "#lib/table_view/create_table_view";
import type { InferTableViewQuery } from "#lib/table_view/types";
import ProductReview from "#models/product_review";

/** The shopper's own reviews (`GET /api/v1/account/reviews`); the customer scope stays in the controller. */
export const accountReviewsView = createTableView({
    model: ProductReview,
    columns: {
        id: { type: "bigint", filterable: true, orderable: true },
        product_id: { type: "bigint", filterable: true, orderable: false },
        rating: { type: "number", filterable: true, orderable: true },
        created_at: { type: "datetime", filterable: true, orderable: true },
    },
    defaultSort: [["created_at", "desc"]],
});

export type AccountReviewsViewQuery = InferTableViewQuery<typeof accountReviewsView>;
