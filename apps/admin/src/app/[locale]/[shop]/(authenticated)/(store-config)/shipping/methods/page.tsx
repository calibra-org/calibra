import { setRequestLocale } from "next-intl/server";

import { requireCapability, shopCapabilities } from "#/lib/auth";
import { tabMetadata } from "#/lib/tab/metadata";

import { ShippingMethodsScreen } from "./screen";

interface PageProps {
    params: Promise<{ locale: string; shop: string }>;
}

export const generateMetadata = tabMetadata("shippingMethods");

/** Shipping-methods screen — thin server shell around the live, editable `ShippingMethodsView`. */
export default async function ShippingMethodsPage({ params }: PageProps) {
    const { locale, shop } = await params;
    setRequestLocale(locale);
    requireCapability(await shopCapabilities(locale, shop), "settings.manage");
    return <ShippingMethodsScreen />;
}
