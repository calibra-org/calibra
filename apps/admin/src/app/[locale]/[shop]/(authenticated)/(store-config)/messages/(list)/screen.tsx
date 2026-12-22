import { ClientMessages } from "#/lib/i18n/client-messages";
import { MessagesLog } from "#/views/messages/messages-log";

/** The whole page. `page.tsx` shows it, and `loading.tsx` shows the same one while the server answers, so nothing moves. */
export function MessagesScreen() {
    return (
        <ClientMessages namespaces={["Messages"]}>
            <MessagesLog />
        </ClientMessages>
    );
}
