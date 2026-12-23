import { setRequestLocale } from "next-intl/server";

import { requireCapability, shopCapabilities } from "#/lib/auth";
import { ClientMessages } from "#/lib/i18n/client-messages";
import { tabMetadata } from "#/lib/tab/metadata";
import { DomainsSettings } from "#/views/settings/domains/domains-settings";

interface PageProps {
    params: Promise<{ locale: string; shop: string }>;
}

export const generateMetadata = tabMetadata("domains");

/** Settings → Domains: the shop's addresses and connecting its own domain (admin and up). */
export default async function DomainsSettingsPage({ params }: PageProps) {
    const { locale, shop } = await params;
    setRequestLocale(locale);
    requireCapability(await shopCapabilities(locale, shop), "domains.manage");
    return (
        <ClientMessages namespaces={["Domains"]}>
            <DomainsSettings />
        </ClientMessages>
    );
}
