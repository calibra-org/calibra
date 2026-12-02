import { setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { NewShopView } from "#/views/new-shop";

export default async function NewShopPage({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    return (
        <ClientMessages namespaces={["Handoff", "Money"]}>
            <NewShopView />
        </ClientMessages>
    );
}
