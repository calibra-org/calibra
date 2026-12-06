import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { requireCapability, shopCapabilities } from "#/lib/auth";
import { ClientMessages } from "#/lib/i18n/client-messages";
import { ShippingMethodsView } from "#/views/store-config/shipping/shipping-methods-view";

interface PageProps {
    params: Promise<{ locale: string; shop: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: "Shipping.methods" });
    return { title: t("title") };
}

/** Shipping-methods screen — thin server shell around the live, editable {@link ShippingMethodsView}. */
export default async function ShippingMethodsPage({ params }: PageProps) {
    const { locale, shop } = await params;
    setRequestLocale(locale);
    requireCapability(await shopCapabilities(locale, shop), "settings.manage");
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
