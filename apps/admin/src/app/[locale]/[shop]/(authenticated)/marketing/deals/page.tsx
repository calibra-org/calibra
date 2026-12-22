import { setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { tabMetadata } from "#/lib/tab/metadata";
import { DealsView } from "#/views/marketing/deals/deals-view";

interface PageProps {
    params: Promise<{ locale: string }>;
}

export const generateMetadata = tabMetadata("deals");

/** Marketing → Deals: server shell that sets the locale and hands over to the client view. */
export default async function DealsPage({ params }: PageProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    return (
        <ClientMessages namespaces={["Marketing.deals", "Marketing.schedule", "ProductPicker"]}>
            <DealsView />
        </ClientMessages>
    );
}
