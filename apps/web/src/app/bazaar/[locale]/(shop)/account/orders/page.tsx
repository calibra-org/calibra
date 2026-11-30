import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { getAccountOrders, getOrderTabCounts } from "#/lib/account-data";
import { parseOrderTab, parsePage } from "#/lib/account-orders";
import { AccountOrdersView } from "#/templates/bazaar/views/account-orders";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("accountNav");
    return { title: t("orders"), robots: { index: false } };
}

/** `/account/orders` (bazaar): order history by tab. */
export default async function OrdersPage({
    params,
    searchParams,
}: {
    params: Promise<{ locale: string }>;
    searchParams: Promise<{ tab?: string; page?: string }>;
}) {
    const [{ locale }, query] = await Promise.all([params, searchParams]);
    setRequestLocale(locale);
    const tab = parseOrderTab(query.tab);
    const page = parsePage(query.page);
    const [counts, orders] = await Promise.all([getOrderTabCounts(), getAccountOrders(tab, page)]);
    return <AccountOrdersView tab={tab} page={page} counts={counts} orders={orders} />;
}
