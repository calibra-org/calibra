import { ClientMessages } from "#/lib/i18n/client-messages";
import { ImportHistory } from "#/views/products/import/import-history";

/** The whole page. `page.tsx` shows it, and `loading.tsx` shows the same one while the server answers, so nothing moves. */
export function ProductsImportHistoryScreen() {
    return (
        <ClientMessages namespaces={["ProductsImport.done", "ProductsImport.history"]}>
            <ImportHistory />
        </ClientMessages>
    );
}
