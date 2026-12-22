import { ClientMessages } from "#/lib/i18n/client-messages";
import { PagesList } from "#/views/pages/list/pages-list";

/** The whole page. `page.tsx` shows it, and `loading.tsx` shows the same one while the server answers, so nothing moves. */
export function PagesScreen() {
    return (
        <ClientMessages namespaces={["Pages"]}>
            <PagesList />
        </ClientMessages>
    );
}
