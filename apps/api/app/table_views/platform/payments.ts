import { createTableView } from "#lib/table_view/create_table_view";
import type { InferTableViewQuery } from "#lib/table_view/types";
import Payment from "#models/payment";

/** Billing hub → Payments ledger. `q` (reference / shop / invoice number) is applied controller-side. */
export const platformPaymentsView = createTableView({
    model: Payment,
    columns: {
        id: { type: "bigint", filterable: true, orderable: true },
        method: {
            type: "enum",
            filterable: true,
            orderable: true,
            values: ["card_to_card", "bank_transfer", "cash", "other", "gateway"],
        },
        paid_on: { type: "date", filterable: true, orderable: true },
        tenant_id: { type: "bigint", filterable: true, orderable: false },
        invoice_id: { type: "bigint", filterable: true, orderable: false },
        status: { type: "enum", filterable: true, orderable: true, values: ["recorded", "reversed"] },
        amount: { type: "bigint", filterable: true, orderable: true },
        created_at: { type: "datetime", filterable: true, orderable: true },
    },
    defaultSort: [
        ["paid_on", "desc"],
        ["id", "desc"],
    ],
});

export type PlatformPaymentsViewQuery = InferTableViewQuery<typeof platformPaymentsView>;
