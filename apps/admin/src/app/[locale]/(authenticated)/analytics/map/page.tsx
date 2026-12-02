import type { Locale } from "@raayti/shared/i18n";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { OrdersMapView } from "#/views/analytics/map/orders-map-view";

interface PageProps {
    params: Promise<{ locale: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
    const { locale } = await params;
    const t = await getTranslations({ locale: locale as Locale, namespace: "OrdersMap" });
    return { title: t("title") };
}

export default async function AnalyticsMapPage({ params }: PageProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    return (
        <ClientMessages namespaces={["OrdersMap"]}>
            <OrdersMapView />
        </ClientMessages>
    );
}
