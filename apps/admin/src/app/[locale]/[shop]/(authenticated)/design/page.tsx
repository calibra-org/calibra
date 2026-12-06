import type { Locale } from "@raayti/shared/i18n";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { PageHeader } from "#/components/PageHeader";
import { requireCapability, shopCapabilities } from "#/lib/auth";
import { DesignPrimaryAction, DesignViewShopAction } from "#/views/settings/design/design-actions";
import { DesignView } from "#/views/settings/design/design-view";

interface PageProps {
    params: Promise<{ locale: string; shop: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
    const { locale } = await params;
    const t = await getTranslations({ locale: locale as Locale, namespace: "Composer.design" });
    return { title: t("title") };
}

/**
 * Online store → Shop design: the hub for the shop's look. The header's one primary opens the
 * storefront editor on the home page; the view shows the shop, what is live and waiting, the page
 * entry points, the template and the settings that shape the look.
 */
export default async function DesignPage({ params }: PageProps) {
    const { locale, shop } = await params;
    setRequestLocale(locale);
    requireCapability(await shopCapabilities(locale, shop), "design.manage");
    const t = await getTranslations("Composer.design");
    return (
        <div className="mx-auto flex w-full max-w-[80rem] flex-col gap-6">
            <PageHeader
                title={t("title")}
                subtitle={t("subtitle")}
                actions={<DesignViewShopAction />}
                primaryAction={<DesignPrimaryAction />}
            />
            <DesignView />
        </div>
    );
}
