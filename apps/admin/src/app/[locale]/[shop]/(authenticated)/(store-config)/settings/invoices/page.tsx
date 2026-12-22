import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { RecordHeader } from "#/components/record/record-header";
import { requireCapability, shopCapabilities } from "#/lib/auth";
import { ClientMessages } from "#/lib/i18n/client-messages";
import { isAllowed } from "#/lib/shop/capabilities";
import { InvoiceSettings } from "#/views/settings/invoices/invoice-settings";
import { SettingsSaveButton, SettingsSaveScope } from "#/views/settings/settings-save";

interface PageProps {
    params: Promise<{ locale: string; shop: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: "SalesInvoices.settings" });
    return { title: t("title") };
}

/** Settings → «فاکتورها». Its own page, not a `[group]`: staff may read the defaults, only `settings.manage` writes. */
export default async function SalesInvoiceSettingsPage({ params }: PageProps) {
    const { locale, shop } = await params;
    setRequestLocale(locale);
    const capabilities = await shopCapabilities(locale, shop);
    requireCapability(capabilities, "sales_invoices.manage");
    const t = await getTranslations("SalesInvoices.settings");
    const canSave = isAllowed(capabilities, "settings.manage");
    return (
        <SettingsSaveScope>
            <div className="flex flex-col gap-5">
                <RecordHeader
                    title={t("title")}
                    subtitle={t("subtitle")}
                    sticky
                    primaryAction={canSave ? <SettingsSaveButton /> : undefined}
                />
                <ClientMessages namespaces={["SalesInvoices", "PdfExport"]}>
                    <InvoiceSettings />
                </ClientMessages>
            </div>
        </SettingsSaveScope>
    );
}
