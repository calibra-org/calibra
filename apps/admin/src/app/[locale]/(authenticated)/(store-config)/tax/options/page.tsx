import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { PageHeader } from "#/components/PageHeader";
import { ClientMessages } from "#/lib/i18n/client-messages";
import { SettingsDiscardButton, SettingsSaveButton, SettingsSaveScope } from "#/views/settings/settings-save";
import { TaxOptionsView } from "#/views/store-config/tax/tax-options-view";

interface PageProps {
    params: Promise<{ locale: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: "Tax.tabs" });
    return { title: t("options") };
}

/** Tax options screen — thin server shell around the live tax settings group. */
export default async function TaxOptionsPage({ params }: PageProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    const t = await getTranslations("Tax");

    return (
        <ClientMessages namespaces={["Tax.tabs"]}>
            <SettingsSaveScope>
                <section className="flex flex-col gap-3">
                    <PageHeader
                        title={t("title")}
                        subtitle={t("subtitle")}
                        actions={<SettingsDiscardButton />}
                        primaryAction={<SettingsSaveButton />}
                    />
                    <TaxOptionsView />
                </section>
            </SettingsSaveScope>
        </ClientMessages>
    );
}
