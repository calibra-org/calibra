import { setRequestLocale } from "next-intl/server";

import { requireCapability, shopCapabilities } from "#/lib/auth";
import { tabMetadata } from "#/lib/tab/metadata";

import { PaymentsScreen } from "./screen";

interface PageProps {
    params: Promise<{ locale: string; shop: string }>;
}

export const generateMetadata = tabMetadata("payments");

/**
 * Payments screen — thin server shell. The `PaymentsView` client view owns the gateways table's
 * React Query subscription, skeleton, and error state.
 */
export default async function PaymentsPage({ params }: PageProps) {
    const { locale, shop } = await params;
    setRequestLocale(locale);
    requireCapability(await shopCapabilities(locale, shop), "payments.manage");
    return <PaymentsScreen />;
}
