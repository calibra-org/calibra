import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { loadCheckoutSuccess, type SuccessQuery } from "#/lib/page-models/checkout";
import { CheckoutSuccessView } from "#/templates/bazaar/views/checkout-result";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("result");
    return { title: t("successTitle"), robots: { index: false } };
}

/** `/checkout/success` (bazaar): where the gateway or an offline method lands the shopper; the shared success model into the result view. */
export default async function CheckoutSuccessPage({
    params,
    searchParams,
}: {
    params: Promise<{ locale: string }>;
    searchParams: Promise<SuccessQuery>;
}) {
    const [{ locale }, query] = await Promise.all([params, searchParams]);
    setRequestLocale(locale);
    const model = await loadCheckoutSuccess(query);
    return <CheckoutSuccessView model={model} />;
}
