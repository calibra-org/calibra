import { setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { tabMetadata } from "#/lib/tab/metadata";
import { SupportFeaturesView } from "#/views/support/features";

export const generateMetadata = tabMetadata("features");

export default async function SupportFeaturesPage({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    return (
        <ClientMessages namespaces={["Support"]}>
            <SupportFeaturesView />
        </ClientMessages>
    );
}
