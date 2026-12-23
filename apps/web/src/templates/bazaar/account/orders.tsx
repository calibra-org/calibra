import { CircleCheckBig, CircleX, RotateCcw, Truck } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";

import type { AccountOrder } from "#/lib/account-data";
import { ORDER_TABS, type OrderTab, type OrderTabCounts } from "#/lib/account-orders";
import { formatDate, formatNumber, localDigits } from "#/lib/format";
import { routes } from "#/lib/routes";
import { cn } from "#/templates/bazaar/lib/cn";
import { ShopLink } from "#/templates/bazaar/ui/link";

import { AmountSkeleton } from "../cart/skeleton-parts";
import { Amount } from "../ui/amount";
import { SkeletonText } from "../ui/feedback";
import { ChevronForward } from "../ui/layout";
import { FOCUS_RING } from "../ui/styles";

import { BadgeSkeleton, ItemThumb, ItemThumbSkeleton, OrderStatusBadge, PaymentStatusBadge } from "./parts";
import { RememberUnpaid } from "./unpaid";
import { awaitsPayment } from "./unpaid-order";

export const ORDER_TAB_ICONS = { current: Truck, delivered: CircleCheckBig, returned: RotateCcw, cancelled: CircleX } as const;

const TAB_TONE: Record<OrderTab, string> = {
    current: "bg-info-soft text-info-ink",
    delivered: "bg-success-soft text-success-ink",
    returned: "bg-warning-soft text-warning-ink",
    cancelled: "bg-muted text-muted-foreground",
};

/**
 * "My orders" counters: one tile per order tab (in progress, delivered, returned, cancelled) with
 * its count from `GET /account/orders/counts`, each opening that tab. Four columns from the first
 * breakpoint so they read as one row, divided by hairlines; unknown counts show a dash.
 */
export function OrderCounters({ counts, className }: { counts: OrderTabCounts | null; className?: string }) {
    const t = useTranslations("accountOrders");
    const locale = useLocale();
    return (
        <ul className={cn("grid grid-cols-4 divide-x divide-divider", className)}>
            {ORDER_TABS.map((tab) => {
                const Icon = ORDER_TAB_ICONS[tab];
                const count = counts?.[tab];
                return (
                    <li key={tab}>
                        <ShopLink
                            href={routes.account.orders.generate(undefined, { tab: tab })}
                            className={cn(
                                "flex flex-col items-center gap-1.5 rounded-control px-1 py-2 text-center lg:flex-row lg:gap-3 lg:px-4 lg:text-start",
                                FOCUS_RING,
                                "hover:bg-muted",
                            )}
                        >
                            <span className={cn("grid size-12 shrink-0 place-items-center rounded-full", TAB_TONE[tab])}>
                                <Icon aria-hidden="true" className="size-6" />
                            </span>
                            <span className="flex min-w-0 flex-col">
                                <span className="text-title-sm font-bold text-foreground tabular-nums">
                                    {count === undefined ? "–" : formatNumber(count, locale)}
                                </span>
                                <span className="truncate text-body-sm text-muted-foreground">{t(`tabs.${tab}`)}</span>
                            </span>
                        </ShopLink>
                    </li>
                );
            })}
        </ul>
    );
}

const ORDER_CARD = "rounded-tile border border-divider bg-surface";
const ORDER_CARD_HEAD = "flex flex-wrap items-center gap-2 border-b border-divider px-4 py-3";
const ORDER_CARD_LINK = "ms-auto inline-flex items-center gap-0.5 text-body-sm font-bold text-accent-ink";
const ORDER_CARD_BODY = "px-4 py-3";
const ORDER_CARD_FACTS = "flex flex-wrap gap-x-5 gap-y-1 text-body-sm";
const ORDER_CARD_ITEMS = "mt-3 flex gap-2";

/** {@link OrderCard} while it loads: its labels, and placeholders for what this order says. */
export function OrderCardSkeleton() {
    const t = useTranslations("accountOrders");
    const tOrder = useTranslations("order");
    const ta = useTranslations("bazaar.account");
    const facts = [
        { label: t("placed"), value: <SkeletonText className="w-16" /> },
        { label: t("orderNumber"), value: <SkeletonText className="w-9" /> },
        { label: tOrder("total"), value: <AmountSkeleton className="w-20" /> },
    ];
    return (
        <div aria-hidden="true" className={ORDER_CARD}>
            <div className={ORDER_CARD_HEAD}>
                <BadgeSkeleton className="w-22" />
                <BadgeSkeleton />
                <span className={ORDER_CARD_LINK}>
                    {ta("orderDetails")}
                    <ChevronForward className="size-3.5" />
                </span>
            </div>
            <div className={ORDER_CARD_BODY}>
                <dl className={ORDER_CARD_FACTS}>
                    {facts.map((fact) => (
                        <div key={fact.label} className="flex gap-1.5">
                            <dt className="text-muted-foreground">{fact.label}</dt>
                            <dd>{fact.value}</dd>
                        </div>
                    ))}
                </dl>
                <div className={ORDER_CARD_ITEMS}>
                    <ItemThumbSkeleton />
                    <ItemThumbSkeleton />
                </div>
            </div>
        </div>
    );
}

/**
 * One order in a list: status and payment badges, number, date and the API's grand total, a strip of
 * item thumbnails (with a quantity bubble and "+N"), and tracking once shipped. The whole card opens
 * the order.
 */
export function OrderCard({ order }: { order: AccountOrder }) {
    const t = useTranslations("accountOrders");
    const tOrder = useTranslations("order");
    const ta = useTranslations("bazaar.account");
    const locale = useLocale();
    const preview = order.items_preview.slice(0, 5);
    const more = order.items_preview.length - preview.length;
    return (
        <article className={cn(ORDER_CARD, "transition-shadow hover:shadow-card-hover")}>
            <RememberUnpaid orderId={order.id} awaiting={awaitsPayment(order)} />
            <ShopLink href={routes.account.order.generate({ id: order.id })} className={cn("block rounded-tile", FOCUS_RING)}>
                <div className={ORDER_CARD_HEAD}>
                    <OrderStatusBadge status={order.status} />
                    <PaymentStatusBadge status={order.payment_status} />
                    <span className={ORDER_CARD_LINK}>
                        {ta("orderDetails")}
                        <ChevronForward className="size-3.5" />
                    </span>
                </div>
                <div className={ORDER_CARD_BODY}>
                    <dl className={ORDER_CARD_FACTS}>
                        <div className="flex gap-1.5">
                            <dt className="text-muted-foreground">{t("placed")}</dt>
                            <dd className="font-medium text-foreground">{formatDate(order.created_at, locale)}</dd>
                        </div>
                        <div className="flex gap-1.5">
                            <dt className="text-muted-foreground">{t("orderNumber")}</dt>
                            <dd className="font-medium text-foreground tabular-nums">
                                {localDigits(order.order_number, locale)}
                            </dd>
                        </div>
                        <div className="flex gap-1.5">
                            <dt className="text-muted-foreground">{tOrder("total")}</dt>
                            <dd>
                                <Amount value={order.grand_total} split className="font-bold text-foreground" />
                            </dd>
                        </div>
                    </dl>
                    {preview.length > 0 ? (
                        <ul
                            className={cn(ORDER_CARD_ITEMS, "overflow-x-auto scrollbar-none")}
                            aria-label={t("itemsLabel", { count: order.item_count ?? order.items_preview.length })}
                        >
                            {preview.map((item) => (
                                <li key={item.id} className="relative shrink-0">
                                    <ItemThumb src={item.image_url} alt={item.name ?? ""} size={64} />
                                    {item.quantity > 1 ? (
                                        <span className="absolute -end-1 -bottom-1 grid h-5 min-w-5 place-items-center rounded-pill bg-foreground px-1 text-caption font-bold text-surface tabular-nums">
                                            {formatNumber(item.quantity, locale)}
                                        </span>
                                    ) : null}
                                </li>
                            ))}
                            {more > 0 ? (
                                <li className="grid size-16 shrink-0 place-items-center rounded-card border border-dashed border-border-strong text-body font-bold text-muted-foreground">
                                    {t("more", { count: formatNumber(more, locale) })}
                                </li>
                            ) : null}
                        </ul>
                    ) : null}
                    {order.shipping_info?.tracking_number ? (
                        <p className="mt-3 flex items-center gap-2 rounded-control bg-muted px-3 py-2 text-body-sm text-muted-foreground">
                            <Truck aria-hidden="true" className="size-4 shrink-0" />
                            <span className="min-w-0 truncate">
                                {order.shipping_info.carrier ? `${order.shipping_info.carrier} · ` : ""}
                                {tOrder("trackingNumber")}:{" "}
                                <bdi dir="ltr" className="font-mono text-foreground">
                                    {order.shipping_info.tracking_number}
                                </bdi>
                            </span>
                        </p>
                    ) : null}
                </div>
            </ShopLink>
        </article>
    );
}
