import { createTableView } from "#lib/table_view/create_table_view";
import type { InferTableViewQuery } from "#lib/table_view/types";
import Invoice from "#models/invoice";

/**
 * Billing hub → Invoices (and the per-shop invoice list). TableView grammar over the stored columns;
 * the `q` (number / shop) and derived-state `tab` extras are applied controller-side.
 */
export const platformInvoicesView = createTableView({
    model: Invoice,
    columns: {
        id: { type: "bigint", filterable: true, orderable: true },
        status: { type: "enum", filterable: true, orderable: true, values: ["draft", "open", "paid", "void", "uncollectible"] },
        kind: { type: "enum", filterable: true, orderable: true, values: ["subscription", "setup", "manual"] },
        tenant_id: { type: "bigint", filterable: true, orderable: false },
        issued_at: { type: "datetime", filterable: true, orderable: true },
        due_at: { type: "date", filterable: true, orderable: true },
        total: { type: "bigint", filterable: true, orderable: true },
        amount_due: { type: "bigint", filterable: true, orderable: true },
        created_at: { type: "datetime", filterable: true, orderable: true },
    },
    defaultSort: [
        ["created_at", "desc"],
        ["id", "desc"],
    ],
});

export type PlatformInvoicesViewQuery = InferTableViewQuery<typeof platformInvoicesView>;
