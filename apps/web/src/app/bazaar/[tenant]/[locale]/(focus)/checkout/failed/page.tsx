import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { LiveHole } from "#/lib/live-hole";
import { type FailedQuery, loadCheckoutFailed } from "#/lib/page-models/checkout";
import { CheckoutFailedSkeleton, CheckoutFailedView } from "#/templates/bazaar/views/checkout-result";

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
    const { locale } = await params;
    setRequestLocale(locale);
    return (
        <LiveHole fallback={<CheckoutFailedSkeleton />}>
            <CheckoutFailed searchParams={searchParams} />
        </LiveHole>
    );
}

async function CheckoutFailed({ searchParams }: { searchParams: Promise<FailedQuery> }) {
    const query = await searchParams;
    const model = await loadCheckoutFailed(query);
    return <CheckoutFailedView model={model} query={query} />;
}
