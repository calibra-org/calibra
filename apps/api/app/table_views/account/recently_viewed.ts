import { createTableView } from "#lib/table_view/create_table_view";
import type { InferTableViewQuery } from "#lib/table_view/types";
import RecentlyViewedProduct from "#models/recently_viewed_product";

/**
 * The shopper's recently viewed products, newest first. Customer scope and the "product still
 * shoppable" predicate are pre-applied on the builder in the controller.
 */
export const accountRecentlyViewedView = createTableView({
    model: RecentlyViewedProduct,
    columns: {
        id: { type: "bigint", filterable: false, orderable: true },
        product_id: { type: "bigint", filterable: true, orderable: false },
        viewed_at: { type: "datetime", filterable: true, orderable: true },
    },
    defaultSort: [
        ["viewed_at", "desc"],
        ["id", "desc"],
    ],
});

export type AccountRecentlyViewedViewQuery = InferTableViewQuery<typeof accountRecentlyViewedView>;
