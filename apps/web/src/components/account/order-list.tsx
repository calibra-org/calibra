import { ChevronLeft, ChevronRight } from "lucide-react";
import { getLocale, getTranslations } from "next-intl/server";

import { OrderStatus } from "#/components/account/order-status";
import { Price } from "#/components/money";
import type { Order } from "#/lib/data";
import { formatDate, formatNumber, localDigits } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";

/** Orders as tappable rows: number, date, status, item count, total. */
export async function OrderList({ orders }: { orders: Order[] }) {
    const [t, tc, locale] = await Promise.all([getTranslations("order"), getTranslations("cart"), getLocale()]);
    const Arrow = locale === "fa" ? ChevronLeft : ChevronRight;
    return (
        <ul className="divide-y divide-border overflow-hidden rounded-(--radius-card) border border-border bg-surface">
            {orders.map((order) => (
                <li key={order.id}>
                    <Link
                        href={`/account/orders/${order.id}`}
                        className="flex items-center gap-4 p-4 transition hover:bg-muted/60 sm:p-5"
                    >
                        <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                                <span className="font-bold text-foreground">
                                    {t("number", { number: localDigits(order.order_number, locale) })}
                                </span>
                                <OrderStatus status={order.status} />
                            </div>
                            <p className="text-xs text-muted-foreground">
                                {formatDate(order.created_at, locale)}
                                {order.item_count ? ` · ${tc("itemCount", { count: order.item_count })}` : ""}
                            </p>
                        </div>
                        <Price value={order.grand_total} className="font-extrabold text-foreground" />
                        <Arrow aria-hidden="true" className="size-4 text-muted-foreground" />
                    </Link>
                </li>
            ))}
            <li className="sr-only">{formatNumber(orders.length, locale)}</li>
        </ul>
    );
}
