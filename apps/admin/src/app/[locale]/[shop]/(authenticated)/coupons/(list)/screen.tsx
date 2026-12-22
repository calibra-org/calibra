import { ClientMessages } from "#/lib/i18n/client-messages";
import { CouponsListClient } from "#/views/coupons/list/coupons-list";

/** The whole page. `page.tsx` shows it, and `loading.tsx` shows the same one while the server answers, so nothing moves. */
export function CouponsScreen() {
    return (
        <ClientMessages namespaces={["Coupons", "ProductPicker"]}>
            <CouponsListClient />
        </ClientMessages>
    );
}
