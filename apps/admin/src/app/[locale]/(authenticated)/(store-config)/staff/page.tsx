import type { Locale } from "@calibra/shared/i18n";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { PageHeader } from "#/components/PageHeader";
import { getSession } from "#/lib/auth";
import { StaffView } from "#/views/settings/staff/staff-view";

interface PageProps {
    params: Promise<{ locale: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
    const { locale } = await params;
    const t = await getTranslations({ locale: locale as Locale, namespace: "Composer.staff" });
    return { title: t("title") };
}

/** Store config → Staff: the shop's admins and the Design storefront permission per person. */
export default async function StaffPage({ params }: PageProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    const [t, session] = await Promise.all([getTranslations("Composer.staff"), getSession()]);
    return (
        <div className="flex flex-col gap-6">
            <PageHeader title={t("title")} subtitle={t("subtitle")} />
            <StaffView currentUserId={Number(session?.userId ?? 0)} />
        </div>
    );
}
