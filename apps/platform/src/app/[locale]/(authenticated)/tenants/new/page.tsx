import { setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { tabMetadata } from "#/lib/tab/metadata";
import { NewShopView } from "#/views/new-shop";

export const generateMetadata = tabMetadata("newShop");

export default async function NewShopPage({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    return (
        <ClientMessages namespaces={["Handoff", "Money"]}>
            <NewShopView />
        </ClientMessages>
    );
}
