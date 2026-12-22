import { ClientMessages } from "#/lib/i18n/client-messages";
import { InvoicesList } from "#/views/sales-invoices/list/invoices-list";

/** The whole page. `page.tsx` shows it, and `loading.tsx` shows the same one while the server answers, so nothing moves. */
export function InvoicesScreen() {
    return (
        <ClientMessages namespaces={["SalesInvoices"]}>
            <InvoicesList />
        </ClientMessages>
    );
}
