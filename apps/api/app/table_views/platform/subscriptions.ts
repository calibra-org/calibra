import { createTableView } from "#lib/table_view/create_table_view";
import type { InferTableViewQuery } from "#lib/table_view/types";
import Subscription from "#models/subscription";

/**
 * Billing hub → Subscriptions tab. Per-column filters/sorts via the TableView grammar; the `q` (shop
 * name / slug) and `tab` extras are applied controller-side on the `postgres_admin` builder.
 */
export const platformSubscriptionsView = createTableView({
    model: Subscription,
    columns: {
        id: { type: "bigint", filterable: true, orderable: true },
        tenant_id: { type: "bigint", filterable: true, orderable: false },
        status: { type: "enum", filterable: true, orderable: true, values: ["trialing", "active", "past_due", "canceled"] },
        plan_id: { type: "bigint", filterable: true, orderable: false },
        billing_cycle: { type: "enum", filterable: true, orderable: true, values: ["monthly", "yearly"] },
        current_period_end: { type: "date", filterable: true, orderable: true },
        trial_ends_at: { type: "date", filterable: true, orderable: true },
        auto_invoice: { type: "boolean", filterable: true, orderable: false },
        created_at: { type: "datetime", filterable: true, orderable: true },
    },
    defaultSort: [
        ["current_period_end", "asc"],
        ["id", "asc"],
    ],
});

export type PlatformSubscriptionsViewQuery = InferTableViewQuery<typeof platformSubscriptionsView>;
