import { ClientMessages } from "#/lib/i18n/client-messages";
import { SupportList } from "#/views/support/list/support-list";

/** The whole page. `page.tsx` shows it, and `loading.tsx` shows the same one while the server answers, so nothing moves. */
export function SupportScreen() {
    return (
        <ClientMessages namespaces={["Support"]}>
            <SupportList />
        </ClientMessages>
    );
}
