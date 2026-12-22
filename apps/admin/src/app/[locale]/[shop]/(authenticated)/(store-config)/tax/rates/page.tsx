import { getTranslations, setRequestLocale } from "next-intl/server";

import { requireCapability, shopCapabilities } from "#/lib/auth";
import { ClientMessages } from "#/lib/i18n/client-messages";
import { tabMetadata } from "#/lib/tab/metadata";
import { TaxRatesView } from "#/views/store-config/tax/tax-rates-view";

interface PageProps {
    params: Promise<{ locale: string; shop: string }>;
}

export const generateMetadata = tabMetadata("taxRates");

/** Tax-rates screen — thin server shell around the live, editable {@link TaxRatesView}. */
export default async function TaxRatesPage({ params }: PageProps) {
    const { locale, shop } = await params;
    setRequestLocale(locale);
    requireCapability(await shopCapabilities(locale, shop), "settings.manage");
    const t = await getTranslations("Tax");

    return (
        <ClientMessages namespaces={["Tax.rates", "Tax.tabs"]}>
            <section className="flex flex-col gap-3">
                <TaxRatesView header={{ title: t("title"), subtitle: t("subtitle") }} />
            </section>
        </ClientMessages>
    );
}
