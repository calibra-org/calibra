import { setRequestLocale } from "next-intl/server";

import { requireCapability, shopCapabilities } from "#/lib/auth";
import { tabMetadata } from "#/lib/tab/metadata";

import { TaxClassesScreen } from "./screen";

interface PageProps {
    params: Promise<{ locale: string; shop: string }>;
}

export const generateMetadata = tabMetadata("taxClasses");

/** Tax-classes screen — thin server shell around the live, editable `TaxClassesView`. */
export default async function TaxClassesPage({ params }: PageProps) {
    const { locale, shop } = await params;
    setRequestLocale(locale);
    requireCapability(await shopCapabilities(locale, shop), "settings.manage");
    return <TaxClassesScreen />;
}
