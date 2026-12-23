import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { getAccountOrders, getOrderTabCounts } from "#/lib/account-data";
import { parseOrderTab, parsePage } from "#/lib/account-orders";
import { ShopperHole } from "#/lib/live-hole";
import { routes } from "#/lib/routes";
import { OrdersSkeleton } from "#/templates/bazaar/account/skeleton";
import { rowsHint } from "#/templates/bazaar/cart/count-hint";
import { RememberCount } from "#/templates/bazaar/cart/count-hint-mark";
import { AccountOrdersView } from "#/templates/bazaar/views/account-orders";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("accountNav");
    return { title: t("orders"), robots: { index: false } };
}

/** `/account/orders` (bazaar): order history by tab. */
async function OrdersPageContent({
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
    return (
        <>
            {tab === "current" && page === 1 ? <RememberCount hint={rowsHint("orders")} count={orders.data.length} /> : null}
            <AccountOrdersView tab={tab} page={page} counts={counts} orders={orders} />
        </>
    );
}

/** The personal content streams into the cached account frame (signed-in only; a guest goes to the sign-in). */
export default function OrdersPage(props: {
    params: Promise<{ locale: string }>;
    searchParams: Promise<{ tab?: string; page?: string }>;
}) {
    return (
        <ShopperHole returnTo={routes.account.orders.generate()} fallback={<OrdersSkeleton />}>
            {() => <OrdersPageContent {...props} />}
        </ShopperHole>
    );
}
