import { getTranslations } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { ShippingMethodsView } from "#/views/store-config/shipping/shipping-methods-view";

/** The whole page. `page.tsx` shows it, and `loading.tsx` shows the same one while the server answers, so nothing moves. */
export async function ShippingMethodsScreen() {
    const t = await getTranslations("Shipping");
    return (
        <ClientMessages
            namespaces={[
                "Shipping.calendar",
                "Shipping.deliverySlots",
                "Shipping.editor",
                "Shipping.methods",
                "Shipping.modes",
                "Shipping.tabs",
            ]}
        >
            <section className="flex flex-col gap-3">
                <ShippingMethodsView header={{ title: t("title"), subtitle: t("subtitle") }} />
            </section>
        </ClientMessages>
    );
}
