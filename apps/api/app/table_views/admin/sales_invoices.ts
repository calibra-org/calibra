import { createTableView } from "#lib/table_view/create_table_view";
import type { InferTableViewQuery } from "#lib/table_view/types";
import SalesInvoice from "#models/sales_invoice";
import { SALES_INVOICE_CREATED_VIA, SALES_INVOICE_KINDS } from "#services/sales_invoices/invoice_rules";

/**
 * The shop's «فاکتورها» list (`docs/invoices.md` §5.1, §6.2). The tabs are the `tab` extra (they
 * combine the stored status with the expiry), and the search `q` (number, buyer name, phone digits)
 * stays controller-side. `number` sorts by the invoice number, else the proforma number.
 */
export const adminSalesInvoicesView = createTableView({
    model: SalesInvoice,
    columns: {
        id: { type: "bigint", filterable: true, orderable: false },
        kind: { type: "enum", values: SALES_INVOICE_KINDS as unknown as readonly string[], filterable: true, orderable: false },
        customer_id: { type: "bigint", filterable: true, orderable: false },
        created_by_user_id: { type: "bigint", filterable: true, orderable: false },
        created_via: {
            type: "enum",
            values: SALES_INVOICE_CREATED_VIA as unknown as readonly string[],
            filterable: true,
            orderable: false,
        },
        created_at: { type: "datetime", filterable: true, orderable: true },
        expires_at: { type: "datetime", filterable: true, orderable: true },
        grand_total: { type: "bigint", filterable: true, orderable: true },
        number: {
            type: "bigint",
            filterable: false,
            orderable: true,
            sortRaw: (dir) => `coalesce(sales_invoices.invoice_number, sales_invoices.proforma_number) ${dir} nulls last`,
        },
    },
    defaultSort: [["created_at", "desc"]],
});

export type AdminSalesInvoicesViewQuery = InferTableViewQuery<typeof adminSalesInvoicesView>;
