import { createTableView } from "#lib/table_view/create_table_view";
import type { InferTableViewQuery } from "#lib/table_view/types";
import ShopPage from "#models/shop_page";

/**
 * The admin Pages list. Simple filters + sort + pagination flow through TableView; the status tab
 * (`status=all|published|hidden|draft|trash`) and the free-text `q` (titles + slug) stay
 * controller-side. Lists have no manual order.
 */
export const adminPagesView = createTableView({
    model: ShopPage,
    columns: {
        id: { type: "bigint", filterable: true, orderable: true },
        slug: { type: "string", filterable: true, orderable: true },
        visible: { type: "boolean", filterable: true, orderable: false },
        noindex: { type: "boolean", filterable: true, orderable: false },
        preset: { type: "string", filterable: true, orderable: false },
        published_at: { type: "datetime", filterable: true, orderable: true },
        created_at: { type: "datetime", filterable: true, orderable: true },
        updated_at: { type: "datetime", filterable: true, orderable: true },
    },
    defaultSort: [["updated_at", "desc"]],
});

export type AdminPagesViewQuery = InferTableViewQuery<typeof adminPagesView>;
