import { ClientMessages } from "#/lib/i18n/client-messages";
import { TagsView } from "#/views/products/tags";

/** The whole page. `page.tsx` shows it, and `loading.tsx` shows the same one while the server answers, so nothing moves. */
export function ProductsTagsScreen() {
    return (
        <ClientMessages namespaces={["Tags"]}>
            <TagsView />
        </ClientMessages>
    );
}
