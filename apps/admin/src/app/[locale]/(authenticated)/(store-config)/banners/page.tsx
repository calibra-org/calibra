import type { Locale } from "@calibra/shared/i18n";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { PageHeader } from "#/components/PageHeader";
import { BannersView } from "#/views/settings/banners/banners-view";

interface PageProps {
    params: Promise<{ locale: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
    const { locale } = await params;
    const t = await getTranslations({ locale: locale as Locale, namespace: "Banners" });
    return { title: t("title") };
}

/**
 * Storefront → Banners: the shop's merchandising placements (home hero carousel, promo tiles) and
 * their ordered banners. Thin server shell; the {@link BannersView} client view owns the queries.
 */
export default async function BannersPage({ params }: PageProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    const t = await getTranslations("Banners");
    return (
        <div className="flex flex-col gap-6">
            <PageHeader title={t("title")} subtitle={t("subtitle")} />
            <BannersView />
        </div>
    );
}
