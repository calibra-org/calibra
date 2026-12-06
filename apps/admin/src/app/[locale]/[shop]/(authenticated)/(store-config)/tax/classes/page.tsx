import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { requireCapability, shopCapabilities } from "#/lib/auth";
import { ClientMessages } from "#/lib/i18n/client-messages";
import { TaxClassesView } from "#/views/store-config/tax/tax-classes-view";

interface PageProps {
    params: Promise<{ locale: string; shop: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: "Tax.classes" });
    return { title: t("title") };
}

/** Tax-classes screen — thin server shell around the live, editable {@link TaxClassesView}. */
export default async function TaxClassesPage({ params }: PageProps) {
    const { locale, shop } = await params;
    setRequestLocale(locale);
    requireCapability(await shopCapabilities(locale, shop), "settings.manage");
    const t = await getTranslations("Tax");

    return (
        <ClientMessages namespaces={["Tax.classes", "Tax.tabs"]}>
            <section className="flex flex-col gap-3">
                <TaxClassesView header={{ title: t("title"), subtitle: t("subtitle") }} />
            </section>
        </ClientMessages>
    );
}
