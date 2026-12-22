import { getTranslations } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { ShippingZonesView } from "#/views/store-config/shipping/shipping-zones-view";

/** The whole page. `page.tsx` shows it, and `loading.tsx` shows the same one while the server answers, so nothing moves. */
export async function ShippingZonesScreen() {
    const t = await getTranslations("Shipping");
    return (
        <ClientMessages namespaces={["Shipping.editor", "Shipping.tabs", "Shipping.zoneMethods", "Shipping.zones"]}>
            <section className="flex flex-col gap-3">
                <ShippingZonesView header={{ title: t("title"), subtitle: t("subtitle") }} />
            </section>
        </ClientMessages>
    );
}
