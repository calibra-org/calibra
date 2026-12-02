import { setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { InfrastructureView } from "#/views/infrastructure";

export default async function InfrastructurePage({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    return (
        <ClientMessages namespaces={["Infra", "Speed"]}>
            <InfrastructureView />
        </ClientMessages>
    );
}
