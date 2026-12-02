import { setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { PlansView } from "#/views/plans";

export default async function PlansPage({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    return (
        <ClientMessages namespaces={["Money", "Sortable"]}>
            <PlansView />
        </ClientMessages>
    );
}
