import { createTableView } from "#lib/table_view/create_table_view";
import type { InferTableViewQuery } from "#lib/table_view/types";
import ShopPageVersion from "#models/shop_page_version";

/** One content page's published versions, newest first (the editor's Versions panel on a page). */
export const composerPageVersionsView = createTableView({
    model: ShopPageVersion,
    columns: {
        id: { type: "bigint", filterable: true, orderable: true },
        number: { type: "number", filterable: true, orderable: true },
        source: { type: "string", filterable: true, orderable: false },
        created_at: { type: "datetime", filterable: true, orderable: true },
    },
    defaultSort: [["number", "desc"]],
});

export type ComposerPageVersionsViewQuery = InferTableViewQuery<typeof composerPageVersionsView>;
