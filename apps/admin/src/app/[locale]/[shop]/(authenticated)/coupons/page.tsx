import { setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { tabMetadata } from "#/lib/tab/metadata";
import { CouponsListClient } from "#/views/coupons/list/coupons-list";

interface PageProps {
    params: Promise<{ locale: string }>;
}

export const generateMetadata = tabMetadata("coupons");

/**
 * Server shell — sets the static locale for next-intl and forwards into the client list view.
 * The page header lives inside the client so the action button can navigate via
 * `#/lib/i18n/navigation`'s locale-aware `Link`.
 */
export default async function CouponsPage({ params }: PageProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    return (
        <ClientMessages namespaces={["Coupons", "ProductPicker"]}>
            <CouponsListClient />
        </ClientMessages>
    );
}
