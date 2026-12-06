import type { Locale } from "@raayti/shared/i18n";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { requireCapability, shopCapabilities } from "#/lib/auth";
import { getShopSubscription } from "#/lib/shop/subscription";
import { SubscriptionView } from "#/views/subscription/subscription-view";

interface PageProps {
    params: Promise<{ locale: string; shop: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
    const { locale } = await params;
    const t = await getTranslations({ locale, namespace: "Subscription" });
    return { title: t("title") };
}

/** The shop's own subscription: where the trial banner's «پرداخت اشتراک» leads. Server-rendered, no client messages. */
export default async function SubscriptionPage({ params }: PageProps) {
    const { locale, shop } = await params;
    setRequestLocale(locale);
    requireCapability(await shopCapabilities(locale, shop), "billing.manage");
    const subscription = await getShopSubscription(shop);
    return <SubscriptionView subscription={subscription} locale={locale as Locale} />;
}
