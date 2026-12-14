import { createTableView } from "#lib/table_view/create_table_view";
import type { InferTableViewQuery } from "#lib/table_view/types";
import ShopPostVersion from "#models/shop_post_version";

/** One post's published versions, newest first (the editor's Versions sheet, blog spec §3.2.2). */
export const adminPostVersionsView = createTableView({
    model: ShopPostVersion,
    columns: {
        id: { type: "bigint", filterable: true, orderable: true },
        number: { type: "number", filterable: true, orderable: true },
        source: { type: "string", filterable: true, orderable: false },
        created_at: { type: "datetime", filterable: true, orderable: true },
    },
    defaultSort: [["number", "desc"]],
});

export type AdminPostVersionsViewQuery = InferTableViewQuery<typeof adminPostVersionsView>;
