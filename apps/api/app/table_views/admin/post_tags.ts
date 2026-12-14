import { createTableView } from "#lib/table_view/create_table_view";
import type { InferTableViewQuery } from "#lib/table_view/types";
import ShopPostTag from "#models/shop_post_tag";

/**
 * The admin post tags list (blog spec §3.3, §5.5). `name` sorts by the Persian name, `post_count`
 * by the tag's posts outside the trash; the folded search `q` stays controller-side.
 */
export const adminPostTagsView = createTableView({
    model: ShopPostTag,
    columns: {
        id: { type: "bigint", filterable: true, orderable: true },
        slug: { type: "string", filterable: true, orderable: true },
        name: {
            type: "string",
            filterable: false,
            orderable: true,
            sortRaw: (dir) =>
                `(SELECT t.name FROM shop_post_tag_translations t WHERE t.tag_id = shop_post_tags.id AND t.locale = 'fa') ${dir}`,
        },
        post_count: {
            type: "number",
            filterable: false,
            orderable: true,
            sortRaw: (dir) =>
                `(SELECT COUNT(*) FROM shop_post_tag_links l JOIN shop_posts p ON p.id = l.post_id AND p.deleted_at IS NULL WHERE l.tag_id = shop_post_tags.id) ${dir}`,
        },
        created_at: { type: "datetime", filterable: true, orderable: true },
        updated_at: { type: "datetime", filterable: true, orderable: true },
    },
    defaultSort: [
        ["name", "asc"],
        ["id", "asc"],
    ],
});

export type AdminPostTagsViewQuery = InferTableViewQuery<typeof adminPostTagsView>;
