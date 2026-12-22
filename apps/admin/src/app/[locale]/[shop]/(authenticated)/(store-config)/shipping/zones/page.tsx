import { setRequestLocale } from "next-intl/server";

import { requireCapability, shopCapabilities } from "#/lib/auth";
import { tabMetadata } from "#/lib/tab/metadata";

import { ShippingZonesScreen } from "./screen";

interface PageProps {
    params: Promise<{ locale: string; shop: string }>;
}

export const generateMetadata = tabMetadata("shippingZones");

/** Shipping-zones screen — thin server shell around the live, editable `ShippingZonesView`. */
export default async function ShippingZonesPage({ params }: PageProps) {
    const { locale, shop } = await params;
    setRequestLocale(locale);
    requireCapability(await shopCapabilities(locale, shop), "settings.manage");
    return <ShippingZonesScreen />;
}
