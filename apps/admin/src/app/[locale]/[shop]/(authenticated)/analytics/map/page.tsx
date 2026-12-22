import { setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { tabMetadata } from "#/lib/tab/metadata";
import { OrdersMapView } from "#/views/analytics/map/orders-map-view";

interface PageProps {
    params: Promise<{ locale: string }>;
}

export const generateMetadata = tabMetadata("analyticsMap");

export default async function AnalyticsMapPage({ params }: PageProps) {
    const { locale } = await params;
    setRequestLocale(locale);
    return (
        <ClientMessages namespaces={["OrdersMap"]}>
            <OrdersMapView />
        </ClientMessages>
    );
}
