import { ClientMessages } from "#/lib/i18n/client-messages";
import { ProductsList } from "#/views/products/list/products-list";

/** The whole page. `page.tsx` shows it, and `loading.tsx` shows the same one while the server answers, so nothing moves. */
export function ProductsScreen() {
    /** The quick edit sheet reuses the product page's price, stock, organisation and status fields. */
    return (
        <ClientMessages
            namespaces={[
                "Products.record.errors",
                "Products.record.organisation",
                "Products.record.pricing",
                "Products.record.statusCard",
                "Products.record.stock",
            ]}
        >
            <ProductsList />
        </ClientMessages>
    );
}
