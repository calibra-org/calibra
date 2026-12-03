import { createTableView } from "#lib/table_view/create_table_view";
import type { InferTableViewQuery } from "#lib/table_view/types";
import MessageDelivery from "#models/message_delivery";

/**
 * Admin Messages log (`message_deliveries`). RLS scopes rows to the shop; `recipient` is
 * deliberately not filterable so the masked list can't be used to probe a full phone/email.
 */
export const adminMessageDeliveriesView = createTableView({
    model: MessageDelivery,
    columns: {
        id: { type: "bigint", filterable: true, orderable: true },
        channel: { type: "string", filterable: true, orderable: false },
        type: { type: "string", filterable: true, orderable: false },
        status: { type: "string", filterable: true, orderable: true },
        entity_kind: { type: "string", filterable: true, orderable: false },
        entity_id: { type: "bigint", filterable: true, orderable: false },
        created_at: { type: "datetime", filterable: true, orderable: true },
    },
    defaultSort: [["created_at", "desc"]],
});

export type AdminMessageDeliveriesViewQuery = InferTableViewQuery<typeof adminMessageDeliveriesView>;
