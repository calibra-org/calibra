import { ClientMessages } from "#/lib/i18n/client-messages";
import { BrandsView } from "#/views/products/brands";

/** The whole page. `page.tsx` shows it, and `loading.tsx` shows the same one while the server answers, so nothing moves. */
export function ProductsBrandsScreen() {
    return (
        <ClientMessages namespaces={["Brands"]}>
            <BrandsView />
        </ClientMessages>
    );
}
