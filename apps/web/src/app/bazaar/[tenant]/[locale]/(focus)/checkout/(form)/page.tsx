import type { Metadata } from "next";
import { getLocale, getTranslations, setRequestLocale } from "next-intl/server";

import { redirect } from "#/lib/i18n/navigation";
import { LiveHole } from "#/lib/live-hole";
import { loadCheckout } from "#/lib/page-models/checkout";
import { routes } from "#/lib/routes";
import { CheckoutSkeleton } from "#/templates/bazaar/checkout/skeleton";
import { CheckoutPageView } from "#/templates/bazaar/views/checkout";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("checkout");
    return { title: t("title"), robots: { index: false } };
}

/** `/checkout` (bazaar): the shared checkout model (an empty cart goes back to the cart) into the two-step view. */
export default async function CheckoutPage({
    params,
    searchParams,
}: {
    params: Promise<{ locale: string }>;
    searchParams: Promise<{ step?: string | string[] }>;
}) {
    const { locale } = await params;
    setRequestLocale(locale);
    return (
        <LiveHole fallback={<CheckoutSkeleton />}>
            <Checkout searchParams={searchParams} />
        </LiveHole>
    );
}

async function Checkout({ searchParams }: { searchParams: Promise<{ step?: string | string[] }> }) {
    const [query, model] = await Promise.all([searchParams, loadCheckout()]);
    if (!model) return redirect({ href: routes.cart.generate(), locale: await getLocale() });
    return <CheckoutPageView model={model} initialStep={query.step === "payment" ? "payment" : "delivery"} />;
}
