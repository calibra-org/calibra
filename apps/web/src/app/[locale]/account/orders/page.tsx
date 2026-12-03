import { Package } from "lucide-react";
import type { Metadata } from "next";
import { getLocale, getTranslations, setRequestLocale } from "next-intl/server";

import { AccountSkeleton } from "#/components/account/account-skeleton";
import { OrderCard } from "#/components/account/order-card";
import { OrderTabsBar } from "#/components/account/order-tabs";
import { buttonClass } from "#/components/ui/button";
import { EmptyState } from "#/components/ui/misc";
import { getAccountOrders, getOrderTabCounts } from "#/lib/account-data";
import { parseOrderTab, parsePage } from "#/lib/account-orders";
import { formatNumber } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { ShopperHole } from "#/lib/live-hole";
import { routes } from "#/lib/routes";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("accountNav");
    return { title: t("orders"), robots: { index: false } };
}

/** Order history with Digikala's four tabs (current / delivered / returned / cancelled), newest first. */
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
    const [t, tc, tcat, activeLocale, counts, orders] = await Promise.all([
        getTranslations("accountOrders"),
        getTranslations("common"),
        getTranslations("catalog"),
        getLocale(),
        getOrderTabCounts(),
        getAccountOrders(tab, page),
    ]);
    return (
        <section className="rounded-xl border border-border bg-surface p-4 sm:p-6">
            <h1 className="mb-4 text-xl font-extrabold text-foreground">{t("title")}</h1>
            <OrderTabsBar active={tab} counts={counts} />
            <div className="mt-5">
                {orders.data.length === 0 ? (
                    <EmptyState
                        icon={<Package aria-hidden="true" className="size-8" />}
                        title={t(`empty.${tab}`)}
                        action={
                            tab === "current" ? (
                                <Link href={routes.products.generate()} className={buttonClass()}>
                                    {tc("allProducts")}
                                </Link>
                            ) : undefined
                        }
                    />
                ) : (
                    <div className="space-y-4">
                        {orders.data.map((order) => (
                            <OrderCard key={order.id} order={order} />
                        ))}
                        {orders.meta.lastPage > 1 ? (
                            <nav aria-label={tcat("pagination")} className="flex items-center justify-center gap-3 pt-2 text-sm">
                                {page > 1 ? (
                                    <Link
                                        href={routes.account.orders.generate(undefined, { tab: tab, page: page - 1 })}
                                        className={buttonClass("outline", "sm")}
                                    >
                                        {tcat("previous")}
                                    </Link>
                                ) : null}
                                <span className="text-muted-foreground">
                                    {tcat("page", {
                                        page: formatNumber(page, activeLocale),
                                        total: formatNumber(orders.meta.lastPage, activeLocale),
                                    })}
                                </span>
                                {page < orders.meta.lastPage ? (
                                    <Link
                                        href={routes.account.orders.generate(undefined, { tab: tab, page: page + 1 })}
                                        className={buttonClass("outline", "sm")}
                                    >
                                        {tcat("next")}
                                    </Link>
                                ) : null}
                            </nav>
                        ) : null}
                    </div>
                )}
            </div>
        </section>
    );
}

/** The personal content streams in under the account rail (signed-in only; a guest goes to the sign-in). */
export default function OrdersPage(props: {
    params: Promise<{ locale: string }>;
    searchParams: Promise<{ tab?: string; page?: string }>;
}) {
    return (
        <ShopperHole returnTo={routes.account.orders.generate()} fallback={<AccountSkeleton />}>
            {() => <OrdersPageContent {...props} />}
        </ShopperHole>
    );
}
