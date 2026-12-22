import { ClientMessages } from "#/lib/i18n/client-messages";
import { CategoriesView } from "#/views/products/categories";

/** The whole page. `page.tsx` shows it, and `loading.tsx` shows the same one while the server answers, so nothing moves. */
export function ProductsCategoriesScreen() {
    return (
        <ClientMessages namespaces={["Categories"]}>
            <CategoriesView />
        </ClientMessages>
    );
}
