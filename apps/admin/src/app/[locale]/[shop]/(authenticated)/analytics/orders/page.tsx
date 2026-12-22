import { setRequestLocale } from "next-intl/server";

import { tabMetadata } from "#/lib/tab/metadata";
import { OrdersView } from "#/views/analytics/orders/orders-view";

export const generateMetadata = tabMetadata("analyticsOrders");

export default async function AnalyticsOrdersPage({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    setRequestLocale(locale);
    return <OrdersView />;
}
