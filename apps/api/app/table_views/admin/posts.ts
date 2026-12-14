import { createTableView } from "#lib/table_view/create_table_view";
import type { InferTableViewQuery } from "#lib/table_view/types";
import ShopPost from "#models/shop_post";

/**
 * The admin Posts list (blog spec §3.3). Simple filters + sort + pagination flow through
 * TableView; the status tab, the folded search `q` and the `category_id` / `tag_id` / `author_id`
 * narrowing stay controller-side. `title` sorts by the Persian draft title; `pin_position` is the
 * pinned tab's order (set only by drag-and-drop pin reorder).
 */
export const adminPostsView = createTableView({
    model: ShopPost,
    columns: {
        id: { type: "bigint", filterable: true, orderable: true },
        slug: { type: "string", filterable: true, orderable: true },
        visible: { type: "boolean", filterable: true, orderable: false },
        noindex: { type: "boolean", filterable: true, orderable: false },
        pinned: { type: "boolean", filterable: true, orderable: false },
        title: {
            type: "string",
            filterable: false,
            orderable: true,
            sortRaw: (dir) =>
                `(SELECT t.title FROM shop_post_translations t WHERE t.post_id = shop_posts.id AND t.locale = 'fa') ${dir}`,
        },
        pin_position: { type: "number", filterable: false, orderable: true },
        published_at: { type: "datetime", filterable: true, orderable: true },
        created_at: { type: "datetime", filterable: true, orderable: true },
        updated_at: { type: "datetime", filterable: true, orderable: true },
    },
    defaultSort: [["updated_at", "desc"]],
});

export type AdminPostsViewQuery = InferTableViewQuery<typeof adminPostsView>;
