import { ClientMessages } from "#/lib/i18n/client-messages";
import { ExportHistory } from "#/views/products/export/export-history";

/** The whole page. `page.tsx` shows it, and `loading.tsx` shows the same one while the server answers, so nothing moves. */
export function ProductsExportHistoryScreen() {
    return (
        <ClientMessages namespaces={["ProductsExport.done", "ProductsExport.history"]}>
            <ExportHistory />
        </ClientMessages>
    );
}
