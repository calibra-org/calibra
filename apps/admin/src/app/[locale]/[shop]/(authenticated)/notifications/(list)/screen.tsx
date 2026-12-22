import { ClientMessages } from "#/lib/i18n/client-messages";
import { NotificationsList } from "#/views/notifications/notifications-list";

/** The whole page. `page.tsx` shows it, and `loading.tsx` shows the same one while the server answers, so nothing moves. */
export function NotificationsScreen() {
    return (
        <ClientMessages namespaces={["NotificationsPage"]}>
            <NotificationsList />
        </ClientMessages>
    );
}
