import { createTableView } from "#lib/table_view/create_table_view";
import type { InferTableViewQuery } from "#lib/table_view/types";
import SupportTicket from "#models/support_ticket";
import { TICKET_PRIORITIES, TICKET_STATUSES } from "#services/support/ticket_rules";

/**
 * The console inbox (`docs/support.md` §3 "Inbox"). With no `sort[]` the list is SLA-first (the
 * nearest due, then priority: `console_tickets#orderBySla`, applied by the controller), never
 * creation time; a wire sort replaces it. The system `view`, saved `view_id`, folded `q` / `#number`,
 * tier, tag, SLA and assignee facets are controller extras.
 */
export const platformSupportTicketsView = createTableView({
    model: SupportTicket,
    columns: {
        id: { type: "bigint", filterable: true, orderable: true },
        number: { type: "bigint", filterable: true, orderable: true },
        tenant_id: { type: "bigint", filterable: true, orderable: false },
        status: { type: "enum", values: TICKET_STATUSES as unknown as readonly string[], filterable: true, orderable: false },
        priority: { type: "enum", values: TICKET_PRIORITIES as unknown as readonly string[], filterable: true, orderable: false },
        category_key: { type: "string", filterable: true, orderable: false },
        team_key: { type: "string", filterable: true, orderable: false },
        channel: { type: "string", filterable: true, orderable: false },
        created_at: { type: "datetime", filterable: true, orderable: true },
        last_message_at: { type: "datetime", filterable: true, orderable: true },
        last_customer_message_at: { type: "datetime", filterable: true, orderable: true },
    },
    defaultSort: [],
});

export type PlatformSupportTicketsViewQuery = InferTableViewQuery<typeof platformSupportTicketsView>;
