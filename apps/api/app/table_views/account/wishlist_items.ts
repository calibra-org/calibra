import { createTableView } from "#lib/table_view/create_table_view";
import type { InferTableViewQuery } from "#lib/table_view/types";
import WishlistItem from "#models/wishlist_item";

/**
 * Items of one of the shopper's lists. The list-ownership scope and the "product still shoppable"
 * predicate are pre-applied on the builder in the controller, so the wire `filter[]` can never reach
 * another customer's list.
 */
export const accountWishlistItemsView = createTableView({
    model: WishlistItem,
    columns: {
        id: { type: "bigint", filterable: true, orderable: true },
        product_id: { type: "bigint", filterable: true, orderable: false },
        created_at: { type: "datetime", filterable: true, orderable: true },
    },
    defaultSort: [
        ["created_at", "desc"],
        ["id", "desc"],
    ],
});

export type AccountWishlistItemsViewQuery = InferTableViewQuery<typeof accountWishlistItemsView>;
