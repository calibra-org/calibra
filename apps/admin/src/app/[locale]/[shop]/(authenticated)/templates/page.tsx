import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { PageHeader } from "#/components/PageHeader";
import { requireCapability, shopCapabilities } from "#/lib/auth";
import { ClientMessages } from "#/lib/i18n/client-messages";
import { TemplatesView } from "#/views/templates/templates-view";

interface PageProps {
    params: Promise<{ locale: string; shop: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: "Templates" });
    return { title: t("title") };
}

/**
 * Online store → Shop template: pick the storefront template the shop renders with. Its own page
 * (not a section of Shop design) because it is a whole-shop decision with a confirm, while Shop
 * design is the door into the Composer for the template already chosen.
 */
export default async function TemplatesPage({ params }: PageProps) {
    const { locale, shop } = await params;
    setRequestLocale(locale);
    requireCapability(await shopCapabilities(locale, shop), "design.manage");
    const t = await getTranslations("Templates");
    return (
        <div className="flex flex-col gap-6">
            <PageHeader title={t("title")} subtitle={t("subtitle")} />
            <ClientMessages namespaces={["Templates"]}>
                <TemplatesView />
            </ClientMessages>
        </div>
    );
}
