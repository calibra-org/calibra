"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useTranslations } from "next-intl";

import { EmptyState } from "#/components/empty-state";
import { OrderStatusBadge } from "#/components/OrderStatusBadge";
import { RecordCard } from "#/components/record/record-card";
import { Button } from "#/components/ui/button";
import { Skeleton } from "#/components/ui/skeleton";
import { formatDate, formatMoney, formatNumber, formatOrderNumber } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { useOrdersList } from "#/lib/queries/orders";
import { routes } from "#/lib/routes";
import { scopeFilter } from "#/lib/table-view";
import type { AdminCustomer } from "#/lib/types";

/** How many of the newest orders the card lists before «همهٔ سفارش‌ها». */
const RECENT_ORDERS = 5;

/**
 * «سفارش‌ها» (§4.B): the five newest orders as rows (number, date, status, total), each opening the
 * order, then «همهٔ سفارش‌ها» to the orders list filtered to this customer.
 */
export function CustomerOrdersCard({ customer, locale }: { customer: AdminCustomer; locale: Locale }) {
    const t = useTranslations("Customers.detail.ordersCard");
    const { data, isPending } = useOrdersList({
        query: {
            page: 1,
            limit: RECENT_ORDERS,
            filter: [{ field: "customer_id", op: "eq", value: customer.id }],
            filterOr: [],
            sort: [{ field: "created_at", dir: "desc" }],
        },
    });
    const rows = data?.data ?? [];
    const total = data?.meta.total ?? 0;
    const allHref = routes.orders.list.generate(undefined, { filter: [scopeFilter("customer_id", customer.id)] });

    return (
        <RecordCard
            title={t("title")}
            action={
                total > 0 ? (
                    <Button asChild variant="ghost" size="sm">
                        <Link href={allHref as never}>{t("all", { count: formatNumber(total, locale) })}</Link>
                    </Button>
                ) : undefined
            }
            bodyClassName="py-1"
        >
            {isPending ? (
                <div className="flex flex-col gap-2 py-2" aria-busy="true">
                    {["a", "b", "c"].map((key) => (
                        <Skeleton key={key} className="h-9 w-full" />
                    ))}
                </div>
            ) : rows.length === 0 ? (
                <EmptyState illustration="orders" title={t("empty")} />
            ) : (
                <ul className="-mx-4 flex flex-col divide-y divide-border-subtle">
                    {rows.map((order) => (
                        <li key={order.id}>
                            <Link
                                href={routes.orders.detail.generate({ id: order.id }) as never}
                                className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-4 py-2.5 text-ui outline-none transition-colors duration-150 hover:bg-accent hover:duration-0 focus-visible:bg-accent sm:grid-cols-[6rem_minmax(0,1fr)_auto_7.5rem] motion-reduce:transition-none"
                            >
                                <span className="font-medium text-link tabular-nums">
                                    {t("number", { number: formatOrderNumber(order.orderNumber, locale) })}
                                </span>
                                <span className="order-3 col-span-2 text-meta text-muted-foreground sm:order-none sm:col-span-1 sm:text-ui">
                                    {formatDate(order.createdAt, locale)}
                                </span>
                                <span className="order-4 sm:order-none">
                                    <OrderStatusBadge status={order.status} />
                                </span>
                                <span className="text-end font-medium tabular-nums">{formatMoney(order.grandTotal, locale)}</span>
                            </Link>
                        </li>
                    ))}
                </ul>
            )}
        </RecordCard>
    );
}
