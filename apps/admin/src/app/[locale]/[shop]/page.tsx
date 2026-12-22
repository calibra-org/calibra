import type { Locale } from "@raayti/shared/i18n";
import type { Metadata } from "next";

import { requireMembership } from "#/lib/auth";
import { redirect } from "#/lib/i18n/navigation";
import { routes } from "#/lib/routes";
import { shopTabMetadata } from "#/lib/tab/shop-title";
import { ShopUnavailable } from "#/views/shops/shop-unavailable";

/** Only a closed shop ever shows this page's tab; everyone else is on their way to the dashboard. */
export async function generateMetadata({ params }: { params: Promise<{ locale: string; shop: string }> }): Promise<Metadata> {
    const { locale, shop } = await params;
    return shopTabMetadata(locale as Locale, shop);
}

/**
 * `/<shop>` alone opens the shop's dashboard, once the membership guard has passed: a route name
 * typed without its shop (`/orders`) must reach the guard's not-found answer (or its last-shop
 * redirect), never a redirect to `/orders/dashboard`.
 */
export default async function ShopRootPage({ params }: { params: Promise<{ locale: string; shop: string }> }) {
    const { locale, shop } = await params;
    const access = await requireMembership(locale, shop);
    if (access.kind === "unavailable") return <ShopUnavailable reason={access.reason} locale={locale} />;
    redirect({ href: routes.dashboard.generate(), locale, shop });
}
