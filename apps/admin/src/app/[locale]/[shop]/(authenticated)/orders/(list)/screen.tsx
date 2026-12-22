import { ClientMessages } from "#/lib/i18n/client-messages";
import { OrdersList } from "#/views/orders/list/orders-list";

/** The whole page. `page.tsx` shows it, and `loading.tsx` shows the same one while the server answers, so nothing moves. */
export function OrdersScreen() {
    return (
        <ClientMessages namespaces={["Orders.list", "Orders.pdf", "PdfExport"]}>
            <OrdersList />
        </ClientMessages>
    );
}
