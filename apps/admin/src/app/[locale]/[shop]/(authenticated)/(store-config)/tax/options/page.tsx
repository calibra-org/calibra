import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { RecordHeader } from "#/components/record/record-header";
import { requireCapability, shopCapabilities } from "#/lib/auth";
import { ClientMessages } from "#/lib/i18n/client-messages";
import { SettingsSaveButton, SettingsSaveScope } from "#/views/settings/settings-save";
import { TaxOptionsView } from "#/views/store-config/tax/tax-options-view";

interface PageProps {
    params: Promise<{ locale: string; shop: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: "Tax.tabs" });
    return { title: t("options") };
}

/** Tax options screen — thin server shell around the live tax settings group. */
export default async function TaxOptionsPage({ params }: PageProps) {
    const { locale, shop } = await params;
    setRequestLocale(locale);
    requireCapability(await shopCapabilities(locale, shop), "settings.manage");
    const t = await getTranslations("Tax");

    return (
        <ClientMessages namespaces={["Tax.tabs"]}>
            <SettingsSaveScope>
                <section className="flex flex-col gap-3">
                    <RecordHeader title={t("title")} subtitle={t("subtitle")} primaryAction={<SettingsSaveButton />} />
                    <TaxOptionsView />
                </section>
            </SettingsSaveScope>
        </ClientMessages>
    );
}
