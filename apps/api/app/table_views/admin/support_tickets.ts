import { createTableView } from "#lib/table_view/create_table_view";
import type { InferTableViewQuery } from "#lib/table_view/types";
import SupportTicket from "#models/support_ticket";
import { TICKET_PRIORITIES } from "#services/support/ticket_rules";

/**
 * The shop's «پشتیبانی» list (`docs/support.md` §2). The tabs are the `tab` extra (they group the
 * internal statuses into the shop's labels), the folded search `q` and the `linked` record facet stay
 * controller-side; the topic and creator facets are `category_key` and `requester_user_id` filters.
 * Visibility (owner / admin all; staff own, CC'd and shared) is applied before the view runs.
 */
export const adminSupportTicketsView = createTableView({
    model: SupportTicket,
    columns: {
        id: { type: "bigint", filterable: true, orderable: true },
        number: { type: "bigint", filterable: true, orderable: true },
        category_key: { type: "string", filterable: true, orderable: false },
        requester_user_id: { type: "bigint", filterable: true, orderable: false },
        priority: { type: "enum", values: TICKET_PRIORITIES as unknown as readonly string[], filterable: true, orderable: false },
        shared_with_shop: { type: "boolean", filterable: true, orderable: false },
        created_at: { type: "datetime", filterable: true, orderable: true },
        last_message_at: { type: "datetime", filterable: true, orderable: true },
    },
    defaultSort: [["last_message_at", "desc"]],
});

export type AdminSupportTicketsViewQuery = InferTableViewQuery<typeof adminSupportTicketsView>;
