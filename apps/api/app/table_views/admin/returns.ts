import { createTableView } from "#lib/table_view/create_table_view";
import type { InferTableViewQuery } from "#lib/table_view/types";
import ReturnRequest from "#models/return_request";

/** Admin returns list (`GET /api/v1/admin/returns`); the status tab is an endpoint extra. */
export const adminReturnsView = createTableView({
    model: ReturnRequest,
    columns: {
        id: { type: "bigint", filterable: true, orderable: true },
        return_number: { type: "bigint", filterable: true, orderable: true },
        order_id: { type: "bigint", filterable: true, orderable: false },
        customer_id: { type: "bigint", filterable: true, orderable: false },
        status: { type: "string", filterable: true, orderable: false },
        reason: { type: "string", filterable: true, orderable: false },
        requested_at: { type: "datetime", filterable: true, orderable: true },
        refund_amount_minor: { type: "bigint", filterable: false, orderable: true },
    },
    defaultSort: [["requested_at", "desc"]],
});

export type AdminReturnsViewQuery = InferTableViewQuery<typeof adminReturnsView>;
