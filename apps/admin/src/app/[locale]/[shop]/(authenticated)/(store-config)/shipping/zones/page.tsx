import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { requireCapability, shopCapabilities } from "#/lib/auth";
import { ClientMessages } from "#/lib/i18n/client-messages";
import { ShippingZonesView } from "#/views/store-config/shipping/shipping-zones-view";

interface PageProps {
    params: Promise<{ locale: string; shop: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: "Shipping.zones" });
    return { title: t("title") };
}

/** Shipping-zones screen — thin server shell around the live, editable {@link ShippingZonesView}. */
export default async function ShippingZonesPage({ params }: PageProps) {
    const { locale, shop } = await params;
    setRequestLocale(locale);
    requireCapability(await shopCapabilities(locale, shop), "settings.manage");
    const t = await getTranslations("Shipping");

    return (
        <ClientMessages namespaces={["Shipping.editor", "Shipping.tabs", "Shipping.zoneMethods", "Shipping.zones"]}>
            <section className="flex flex-col gap-3">
                <ShippingZonesView header={{ title: t("title"), subtitle: t("subtitle") }} />
            </section>
        </ClientMessages>
    );
}
