import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { getReturns } from "#/lib/account-data";
import { parsePage } from "#/lib/account-orders";
import { AccountReturnsView } from "#/templates/bazaar/views/account-returns";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("returns");
    return { title: t("title"), robots: { index: false } };
}

/** `/account/returns` (bazaar): the shopper's return requests. */
export default async function ReturnsPage({
    params,
    searchParams,
}: {
    params: Promise<{ locale: string }>;
    searchParams: Promise<{ page?: string }>;
}) {
    const [{ locale }, query] = await Promise.all([params, searchParams]);
    setRequestLocale(locale);
    const page = parsePage(query.page);
    const returns = await getReturns(page);
    return <AccountReturnsView page={page} returns={returns} />;
}
