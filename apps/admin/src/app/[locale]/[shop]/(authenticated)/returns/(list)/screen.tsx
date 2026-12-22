import { ClientMessages } from "#/lib/i18n/client-messages";
import { ReturnsList } from "#/views/returns/returns-list";

/** The whole page. `page.tsx` shows it, and `loading.tsx` shows the same one while the server answers, so nothing moves. */
export function ReturnsScreen() {
    return (
        <ClientMessages namespaces={["Returns"]}>
            <ReturnsList />
        </ClientMessages>
    );
}
