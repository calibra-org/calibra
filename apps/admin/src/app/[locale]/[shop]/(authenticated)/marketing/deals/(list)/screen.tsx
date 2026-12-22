import { ClientMessages } from "#/lib/i18n/client-messages";
import { DealsView } from "#/views/marketing/deals/deals-view";

/** The whole page. `page.tsx` shows it, and `loading.tsx` shows the same one while the server answers, so nothing moves. */
export function MarketingDealsScreen() {
    return (
        <ClientMessages namespaces={["Marketing.deals", "Marketing.schedule", "ProductPicker"]}>
            <DealsView />
        </ClientMessages>
    );
}
