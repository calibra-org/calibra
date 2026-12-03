import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { DealsView } from "#/views/marketing/deals/deals-view";

interface PageProps {
    params: Promise<{ locale: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: "Marketing.deals" });
    return { title: t("title") };
}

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
