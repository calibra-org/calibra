import { createTableView } from "#lib/table_view/create_table_view";
import type { InferTableViewQuery } from "#lib/table_view/types";
import PlatformLead, { LEAD_STATUSES } from "#models/platform_lead";

/**
 * Console → Leads. Per-column filters / sorts via the TableView grammar; the `q` (phone or shop
 * name) and `status` extras are applied controller-side on the `postgres_admin` builder.
 */
export const platformLeadsView = createTableView({
    model: PlatformLead,
    columns: {
        id: { type: "bigint", filterable: true, orderable: true },
        status: { type: "enum", filterable: true, orderable: true, values: [...LEAD_STATUSES] },
        source_ref: { type: "string", filterable: true, orderable: false },
        submit_count: { type: "number", filterable: true, orderable: true },
        created_at: { type: "datetime", filterable: true, orderable: true },
        last_submitted_at: { type: "datetime", filterable: true, orderable: true },
        contacted_at: { type: "datetime", filterable: true, orderable: true },
    },
    defaultSort: [
        ["created_at", "desc"],
        ["id", "desc"],
    ],
});

export type PlatformLeadsViewQuery = InferTableViewQuery<typeof platformLeadsView>;
