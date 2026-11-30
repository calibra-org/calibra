import { createTableView } from "#lib/table_view/create_table_view";
import type { InferTableViewQuery } from "#lib/table_view/types";
import StorefrontDesignVersion from "#models/storefront_design_version";

/** The Composer's published versions, newest first (the editor's Versions panel). */
export const composerVersionsView = createTableView({
    model: StorefrontDesignVersion,
    columns: {
        id: { type: "bigint", filterable: true, orderable: true },
        number: { type: "number", filterable: true, orderable: true },
        source: { type: "string", filterable: true, orderable: false },
        created_at: { type: "datetime", filterable: true, orderable: true },
    },
    defaultSort: [["number", "desc"]],
});

export type ComposerVersionsViewQuery = InferTableViewQuery<typeof composerVersionsView>;
