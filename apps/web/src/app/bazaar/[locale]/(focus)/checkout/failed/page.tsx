import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { type FailedQuery, loadCheckoutFailed } from "#/lib/page-models/checkout";
import { CheckoutFailedView } from "#/templates/bazaar/views/checkout-result";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("result");
    return { title: t("failedTitle"), robots: { index: false } };
}

/** `/checkout/failed` (bazaar): failed or still-confirming payment; the shared failed model into the result view (pay again, re-check). */
export default async function CheckoutFailedPage({
    params,
    searchParams,
}: {
    params: Promise<{ locale: string }>;
    searchParams: Promise<FailedQuery>;
}) {
    const [{ locale }, query] = await Promise.all([params, searchParams]);
    setRequestLocale(locale);
    const model = await loadCheckoutFailed(query);
    return <CheckoutFailedView model={model} query={query} />;
}
