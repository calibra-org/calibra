import { BellRing } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { AlertList } from "#/components/account/alert-list";
import { EmptyState, PageHeader } from "#/components/ui/misc";
import { getProductAlerts } from "#/lib/data";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("alerts");
    return { title: t("title"), robots: { index: false } };
}

/** "اطلاع‌رسانی‌ها": back-in-stock and price-drop alerts the shopper asked for. */
export default async function AlertsPage({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    const [t, alerts] = await Promise.all([getTranslations("alerts"), getProductAlerts(1)]);
    return (
        <div>
            <PageHeader title={t("title")} subtitle={t("pageBody")} />
            {alerts.data.length === 0 ? (
                <EmptyState icon={<BellRing aria-hidden="true" />} title={t("empty")} body={t("emptyBody")} />
            ) : (
                <AlertList alerts={alerts.data} />
            )}
        </div>
    );
}
