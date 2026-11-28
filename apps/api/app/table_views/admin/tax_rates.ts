import { createTableView } from "#lib/table_view/create_table_view";
import type { InferTableViewQuery } from "#lib/table_view/types";
import TaxRate from "#models/tax_rate";

/**
 * Admin tax-rates list view. Small per-tenant dataset; the default sort mirrors the order the tax
 * calculator evaluates rates in (`priority`, then `ordering`) so the table reads like the rate stack.
 */
export const adminTaxRatesView = createTableView({
    model: TaxRate,
    columns: {
        id: { type: "bigint", filterable: true, orderable: true },
        tax_class_id: { type: "bigint", filterable: true, orderable: true },
        country: { type: "string", filterable: true, orderable: true },
        region_id: { type: "bigint", filterable: true, orderable: true },
        label: { type: "string", filterable: true, orderable: true },
        priority: { type: "number", filterable: true, orderable: true },
        ordering: { type: "number", filterable: true, orderable: true },
        compound: { type: "boolean", filterable: true, orderable: true },
        applies_to_shipping: { type: "boolean", filterable: true, orderable: true },
    },
    defaultSort: [
        ["priority", "asc"],
        ["ordering", "asc"],
        ["id", "asc"],
    ],
});

export type AdminTaxRatesViewQuery = InferTableViewQuery<typeof adminTaxRatesView>;
