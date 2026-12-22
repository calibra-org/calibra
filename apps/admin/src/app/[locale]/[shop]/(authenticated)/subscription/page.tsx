import type { Locale } from "@raayti/shared/i18n";
import { setRequestLocale } from "next-intl/server";

import { requireCapability, shopCapabilities } from "#/lib/auth";
import { getShopSubscription } from "#/lib/shop/subscription";
import { tabMetadata } from "#/lib/tab/metadata";
import { SubscriptionView } from "#/views/subscription/subscription-view";

interface PageProps {
    params: Promise<{ locale: string; shop: string }>;
}

export const generateMetadata = tabMetadata("subscription");

/** The shop's own subscription: where the trial banner's «پرداخت اشتراک» leads. Server-rendered, no client messages. */
export default async function SubscriptionPage({ params }: PageProps) {
    const { locale, shop } = await params;
    setRequestLocale(locale);
    requireCapability(await shopCapabilities(locale, shop), "billing.manage");
    const subscription = await getShopSubscription(shop);
    return <SubscriptionView subscription={subscription} locale={locale as Locale} />;
}
