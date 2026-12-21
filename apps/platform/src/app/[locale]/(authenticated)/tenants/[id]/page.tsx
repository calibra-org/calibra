import { setRequestLocale } from "next-intl/server";

import { ClientMessages } from "#/lib/i18n/client-messages";
import { ShopDetailView } from "#/views/shop-detail";

export default async function ShopDetailPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
    const { locale, id } = await params;
    setRequestLocale(locale);
    return (
        <ClientMessages
            namespaces={[
                "Access",
                "Accounts",
                "Billing",
                "Domains",
                "EditShop",
                "Handoff",
                "Members",
                "Metrics",
                "Money",
                "Monitoring",
                "Payments",
                "PlanLimits",
                "ResetCredentials",
                "ShopDetail",
                "Signup",
                "Speed",
                "Subscriptions",
                "Support",
                "Tenants",
                "Usage",
            ]}
        >
            <ShopDetailView id={id} />
        </ClientMessages>
    );
}
