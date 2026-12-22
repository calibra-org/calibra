import { setRequestLocale } from "next-intl/server";

import { requireCapability, shopCapabilities } from "#/lib/auth";
import { ClientMessages } from "#/lib/i18n/client-messages";
import { tabMetadata } from "#/lib/tab/metadata";
import { PaymentGatewayDetailView } from "#/views/store-config/payments/payment-gateway-detail-view";

interface PageProps {
    params: Promise<{ locale: string; shop: string; code: string }>;
}

export const generateMetadata = tabMetadata("payment");

/**
 * Payment-gateway detail screen — thin server shell. Forwards only the route `code`; the
 * {@link PaymentGatewayDetailView} client view resolves the gateway via `usePaymentGateway` and owns
 * the skeleton + not-found state.
 */
export default async function PaymentGatewayDetailPage({ params }: PageProps) {
    const { locale, shop, code } = await params;
    setRequestLocale(locale);
    requireCapability(await shopCapabilities(locale, shop), "payments.manage");
    return (
        <ClientMessages namespaces={["Payments"]}>
            <PaymentGatewayDetailView code={code} />
        </ClientMessages>
    );
}
