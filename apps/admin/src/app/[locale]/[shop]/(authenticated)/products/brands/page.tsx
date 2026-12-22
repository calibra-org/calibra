import { setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { tabMetadata } from "#/lib/tab/metadata";
import { BrandsView } from "#/views/products/brands";

interface PageProps {
    params: Promise<{ locale: string }>;
}

export const generateMetadata = tabMetadata("brands");

/**
 * Thin server shell: resolves the locale and renders the client workbench. The brand list and
 * its product counts (index `used_count`) are fetched in the browser through the admin proxy.
 */
export default async function BrandsPage({ params }: PageProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    return (
        <ClientMessages namespaces={["Brands"]}>
            <BrandsView />
        </ClientMessages>
    );
}
