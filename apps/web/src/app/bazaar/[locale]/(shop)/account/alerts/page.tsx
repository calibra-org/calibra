import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { getProductAlerts } from "#/lib/data";
import { AccountAlertsView } from "#/templates/bazaar/views/account-simple";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("alerts");
    return { title: t("title"), robots: { index: false } };
}

/** `/account/alerts` (bazaar): back-in-stock and price-drop alerts. */
export default async function AlertsPage({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    const alerts = await getProductAlerts(1);
    return <AccountAlertsView alerts={alerts.data} />;
}
