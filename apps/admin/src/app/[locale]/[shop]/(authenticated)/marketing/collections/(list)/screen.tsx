import { ClientMessages } from "#/lib/i18n/client-messages";
import { CollectionsView } from "#/views/marketing/collections/collections-view";

/** The whole page. `page.tsx` shows it, and `loading.tsx` shows the same one while the server answers, so nothing moves. */
export function MarketingCollectionsScreen() {
    return (
        <ClientMessages namespaces={["Marketing.collections"]}>
            <CollectionsView />
        </ClientMessages>
    );
}
