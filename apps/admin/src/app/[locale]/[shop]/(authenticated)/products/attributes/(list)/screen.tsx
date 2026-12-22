import { ClientMessages } from "#/lib/i18n/client-messages";
import { AttributesView } from "#/views/products/attributes";

/** The whole page. `page.tsx` shows it, and `loading.tsx` shows the same one while the server answers, so nothing moves. */
export function ProductsAttributesScreen() {
    return (
        <ClientMessages namespaces={["Attributes"]}>
            <AttributesView />
        </ClientMessages>
    );
}
