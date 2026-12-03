import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { redirect } from "#/lib/i18n/navigation";
import { loadCheckout } from "#/lib/page-models/checkout";
import { routes } from "#/lib/routes";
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
    const [{ locale }, query] = await Promise.all([params, searchParams]);
    setRequestLocale(locale);
    const model = await loadCheckout();
    if (!model) return redirect({ href: routes.cart.generate(), locale });
    return <CheckoutPageView model={model} initialStep={query.step === "payment" ? "payment" : "delivery"} />;
}
