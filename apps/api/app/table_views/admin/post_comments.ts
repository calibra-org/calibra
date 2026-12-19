import { createTableView } from "#lib/table_view/create_table_view";
import type { InferTableViewQuery } from "#lib/table_view/types";
import ShopPostComment from "#models/shop_post_comment";

/**
 * The admin blog comments list «دیدگاه‌ها» (moderation queue). The status tabs are a `status`
 * filter (like reviews); the folded search `q` (body + author name) stays controller-side.
 */
export const adminPostCommentsView = createTableView({
    model: ShopPostComment,
    columns: {
        id: { type: "bigint", filterable: true, orderable: true },
        post_id: { type: "bigint", filterable: true, orderable: false },
        parent_id: { type: "bigint", filterable: true, orderable: false },
        customer_id: { type: "bigint", filterable: true, orderable: false },
        status: { type: "string", filterable: true, orderable: false },
        is_shop_reply: { type: "boolean", filterable: true, orderable: false },
        likes_count: { type: "number", filterable: false, orderable: true },
        created_at: { type: "datetime", filterable: true, orderable: true },
    },
    defaultSort: [["created_at", "desc"]],
});

export type AdminPostCommentsViewQuery = InferTableViewQuery<typeof adminPostCommentsView>;
