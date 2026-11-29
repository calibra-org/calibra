import { Package } from "lucide-react";
import type { Metadata } from "next";
import { getLocale, getTranslations, setRequestLocale } from "next-intl/server";

import { OrderList } from "#/components/account/order-list";
import { buttonClass } from "#/components/ui/button";
import { EmptyState, PageHeader } from "#/components/ui/misc";
import { getOrders } from "#/lib/data";
import { formatNumber } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";

export async function generateMetadata(): Promise<Metadata> {
    const t = await getTranslations("account");
    return { title: t("orders"), robots: { index: false } };
}

/** The shopper's order history, newest first, paginated. */
export default async function OrdersPage({
    params,
    searchParams,
}: {
    params: Promise<{ locale: string }>;
    searchParams: Promise<{ page?: string }>;
}) {
    const [{ locale }, query] = await Promise.all([params, searchParams]);
    setRequestLocale(locale);
    const page = Math.max(1, Number(query.page) || 1);
    const [t, tc, tcat, activeLocale, orders] = await Promise.all([
        getTranslations("account"),
        getTranslations("common"),
        getTranslations("catalog"),
        getLocale(),
        getOrders(page),
    ]);
    return (
        <div>
            <PageHeader title={t("orders")} />
            {orders.data.length === 0 ? (
                <EmptyState
                    icon={<Package aria-hidden="true" className="size-8" />}
                    title={t("noOrders")}
                    action={
                        <Link href="/products" className={buttonClass()}>
                            {tc("allProducts")}
                        </Link>
                    }
                />
            ) : (
                <div className="space-y-6">
                    <OrderList orders={orders.data} />
                    {orders.meta.lastPage > 1 ? (
                        <nav aria-label={tcat("pagination")} className="flex items-center justify-center gap-3 text-sm">
                            {page > 1 ? (
                                <Link href={`/account/orders?page=${page - 1}`} className={buttonClass("outline", "sm")}>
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
                                <Link href={`/account/orders?page=${page + 1}`} className={buttonClass("outline", "sm")}>
                                    {tcat("next")}
                                </Link>
                            ) : null}
                        </nav>
                    ) : null}
                </div>
            )}
        </div>
    );
}
