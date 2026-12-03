import { createTableView } from "#lib/table_view/create_table_view";
import type { InferTableViewQuery } from "#lib/table_view/types";
import ReturnRequest from "#models/return_request";

/**
 * Storefront account returns list. The customer scope stays in the controller — a security
 * invariant the URL can never widen.
 */
export const accountReturnsView = createTableView({
    model: ReturnRequest,
    columns: {
        id: { type: "bigint", filterable: true, orderable: true },
        return_number: { type: "bigint", filterable: true, orderable: true },
        order_id: { type: "bigint", filterable: true, orderable: false },
        status: { type: "string", filterable: true, orderable: false },
        requested_at: { type: "datetime", filterable: true, orderable: true },
    },
    defaultSort: [["requested_at", "desc"]],
});

export type AccountReturnsViewQuery = InferTableViewQuery<typeof accountReturnsView>;
