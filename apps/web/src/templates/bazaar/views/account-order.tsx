import { CalendarClock, CreditCard, ExternalLink, MapPin, MessageSquare, Package, RotateCcw, Truck } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";

import type { AccountOrderDetail } from "#/lib/account-data";
import { snapshotLabels } from "#/lib/cart";
import type { OrderHistoryEntry, OrderNoteEntry, PaymentMethod, Region } from "#/lib/data";
import { dayCardLabel, windowLabel } from "#/lib/delivery-slots";
import { formatDate, formatNumber, localDigits } from "#/lib/format";
import { routes } from "#/lib/routes";
import { cn } from "#/templates/bazaar/lib/cn";
import { ShopLink } from "#/templates/bazaar/ui/link";

import { OrderActions, RetryPayment } from "../account/order-actions";
import { AccountPage, ItemThumb, OrderStatusBadge, Panel, PaymentStatusBadge, ReturnStatusBadge } from "../account/parts";
import { TotalsList } from "../account/totals";
import { RememberUnpaid } from "../account/unpaid";
import { awaitsPayment } from "../account/unpaid-order";
import { Amount } from "../ui/amount";
import { ChevronForward } from "../ui/layout";
import { Notice } from "../ui/notice";
import { FOCUS_RING } from "../ui/styles";

const ICON = "size-5 text-accent-ink";

export interface OrderDetailData {
    order: AccountOrderDetail;
    history: OrderHistoryEntry[];
    notes: OrderNoteEntry[];
    regions: Region[];
    methods: PaymentMethod[];
}

/**
 * One order: number, status and date; the actions the shopper can take; pay again while unpaid;
 * tracking once shipped; the items; the status timeline from the customer-visible history; return
 * requests and shop notes. The side column (below on phones) holds the API's totals, the delivery
 * address with the booked slot, and the payment method and state.
 */
export function AccountOrderView({ data }: { data: OrderDetailData }) {
    const { order, history, notes, regions, methods } = data;
    const t = useTranslations("order");
    const ts = useTranslations("status");
    const ta = useTranslations("orderActions");
    const tret = useTranslations("returns");
    const taddr = useTranslations("addresses");
    const td = useTranslations("delivery");
    const tb = useTranslations("bazaar.account");
    const locale = useLocale();

    const number = localDigits(order.order_number, locale);
    const shipping = order.shipping_address ?? order.billing_address;
    const tracking = order.shipping_info;
    const awaitingPayment = awaitsPayment(order) && order.order_key;
    const eligibility = order.return_eligibility;
    const hasInvoice = order.status !== "cancelled" && order.status !== "failed";
    const regionName = shipping ? (regions.find((r) => r.id === shipping.region_id)?.name ?? shipping.region_text) : null;
    const totals = order.totals ?? {
        items_total: order.items_total,
        shipping_total: order.shipping_total,
        discount_total: order.discount_total,
        discount_tax_total: 0,
        tax_total: order.tax_total,
        grand_total: order.grand_total,
    };
    const lines = order.line_items ?? [];
    const paymentName =
        methods.find((m) => m.id === order.payment?.gateway_id)?.name ??
        order.payment_method_title ??
        order.payment?.method_code ??
        "—";

    return (
        <AccountPage title={t("number", { number })}>
            <Panel bodyClassName="flex flex-col gap-3">
                <div className="flex flex-wrap items-center gap-2">
                    <OrderStatusBadge status={order.status} />
                    <PaymentStatusBadge status={order.payment_status} />
                </div>
                <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-body sm:grid-cols-4">
                    <div>
                        <dt className="text-body-sm text-muted-foreground">{tb("orderCode")}</dt>
                        <dd className="font-bold text-foreground tabular-nums">{number}</dd>
                    </div>
                    <div>
                        <dt className="text-body-sm text-muted-foreground">{tb("placedOn")}</dt>
                        <dd className="font-bold text-foreground">{formatDate(order.created_at, locale)}</dd>
                    </div>
                    <div>
                        <dt className="text-body-sm text-muted-foreground">{tb("itemCount")}</dt>
                        <dd className="font-bold text-foreground tabular-nums">
                            {formatNumber(
                                lines.reduce((sum, line) => sum + line.quantity, 0),
                                locale,
                            )}
                        </dd>
                    </div>
                    <div>
                        <dt className="text-body-sm text-muted-foreground">{t("total")}</dt>
                        <dd>
                            <Amount value={totals.grand_total} split className="font-bold text-foreground" />
                        </dd>
                    </div>
                </dl>
                <OrderActions
                    orderId={order.id}
                    canCancel={order.can_cancel}
                    canReturn={eligibility.eligible}
                    hasInvoice={hasInvoice}
                    className="border-t border-divider pt-3"
                />
                {order.status === "completed" && eligibility.deadline ? (
                    <p className="flex items-center gap-2 text-body-sm text-muted-foreground">
                        <RotateCcw aria-hidden="true" className="size-4 shrink-0" />
                        {eligibility.eligible
                            ? ta("returnUntil", { date: formatDate(eligibility.deadline, locale) })
                            : ta(`returnClosed.${eligibility.reason ?? "window_expired"}`)}
                    </p>
                ) : null}
            </Panel>

            <RememberUnpaid orderId={order.id} awaiting={Boolean(awaitingPayment)} methods={methods.length} />
            {awaitingPayment ? (
                <Notice tone="warning" title={tb("awaitingPaymentTitle")} live={false}>
                    <div className="mt-2">
                        <RetryPayment orderKey={order.order_key!} methods={methods} />
                    </div>
                </Notice>
            ) : null}

            {tracking && (tracking.tracking_number || tracking.tracking_url) ? (
                <Panel bodyClassName="flex flex-wrap items-center gap-3">
                    <span className="grid size-11 shrink-0 place-items-center rounded-full bg-accent-soft text-accent-ink">
                        <Truck aria-hidden="true" className="size-5" />
                    </span>
                    <div className="min-w-0 flex-1 text-body">
                        <p className="font-bold text-foreground">{t("tracking")}</p>
                        <p className="text-body-sm text-muted-foreground">
                            {tracking.carrier ? `${t("carrier")}: ${tracking.carrier} · ` : ""}
                            {tracking.tracking_number ? (
                                <>
                                    {t("trackingNumber")}:{" "}
                                    <bdi dir="ltr" className="font-mono text-foreground">
                                        {tracking.tracking_number}
                                    </bdi>
                                </>
                            ) : null}
                        </p>
                        {tracking.shipped_at ? (
                            <p className="text-body-sm text-muted-foreground">
                                {t("shippedOn", { date: formatDate(tracking.shipped_at, locale) })}
                            </p>
                        ) : null}
                    </div>
                    {tracking.tracking_url && /^https?:\/\//.test(tracking.tracking_url) ? (
                        <a
                            href={tracking.tracking_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={cn(
                                "inline-flex items-center gap-1.5 rounded-control px-2 py-1 text-body font-bold text-accent-ink hover:underline",
                                FOCUS_RING,
                            )}
                        >
                            {t("trackShipment")}
                            <ExternalLink aria-hidden="true" className="size-4" />
                        </a>
                    ) : null}
                </Panel>
            ) : null}

            <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_20rem] xl:items-start">
                <div className="flex min-w-0 flex-col gap-4">
                    <Panel title={t("items")} icon={<Package aria-hidden="true" className={ICON} />} bodyClassName="py-1">
                        <ul className="divide-y divide-divider">
                            {lines.map((line) => {
                                const labels = snapshotLabels(line.attributes_snapshot);
                                const name = line.name ?? "";
                                return (
                                    <li key={line.id} className="flex items-start gap-3 py-3">
                                        <ItemThumb src={line.image_url ?? null} alt={name} size={72} />
                                        <div className="min-w-0 flex-1">
                                            {line.product_id ? (
                                                <ShopLink
                                                    href={routes.product.generate({ slug: line.product_id })}
                                                    className="line-clamp-2 text-body font-medium text-foreground hover:text-accent-ink"
                                                >
                                                    {name}
                                                </ShopLink>
                                            ) : (
                                                <p className="line-clamp-2 text-body font-medium text-foreground">{name}</p>
                                            )}
                                            {labels.length > 0 ? (
                                                <p className="text-body-sm text-muted-foreground">{labels.join(" · ")}</p>
                                            ) : null}
                                            <p className="mt-1 flex flex-wrap items-baseline gap-x-2 text-body-sm text-muted-foreground">
                                                <Amount value={line.price} split className="font-bold text-foreground" />
                                                <span>{t("qty", { qty: formatNumber(line.quantity, locale) })}</span>
                                            </p>
                                        </div>
                                    </li>
                                );
                            })}
                        </ul>
                        {order.coupon_lines && order.coupon_lines.length > 0 ? (
                            <p className="border-t border-divider py-3 text-body-sm text-success-ink">
                                {order.coupon_lines.map((c) => t("coupon", { code: c.code })).join(" · ")}
                            </p>
                        ) : null}
                    </Panel>

                    {history.length > 0 ? (
                        <Panel title={t("timeline")} icon={<CalendarClock aria-hidden="true" className={ICON} />}>
                            <ol className="flex flex-col">
                                {history.map((entry, index) => {
                                    const status = entry.to_status ?? "unknown";
                                    const last = index === history.length - 1;
                                    return (
                                        <li key={entry.id} className="relative flex gap-3 pb-4 last:pb-0">
                                            {!last ? (
                                                <span
                                                    aria-hidden="true"
                                                    className="absolute start-[0.6875rem] top-6 bottom-0 w-0.5 bg-divider"
                                                />
                                            ) : null}
                                            <span
                                                aria-hidden="true"
                                                className={cn(
                                                    "relative mt-1 grid size-6 shrink-0 place-items-center rounded-full border-2",
                                                    last ? "border-accent bg-accent" : "border-accent bg-surface",
                                                )}
                                            >
                                                <span
                                                    className={cn(
                                                        "size-2 rounded-full",
                                                        last ? "bg-accent-foreground" : "bg-accent",
                                                    )}
                                                />
                                            </span>
                                            <div className="min-w-0">
                                                <p
                                                    className={cn(
                                                        "text-body text-foreground",
                                                        last ? "font-bold" : "font-medium",
                                                    )}
                                                >
                                                    {ts.has(status) ? ts(status) : ts("unknown")}
                                                </p>
                                                <p className="text-body-sm text-muted-foreground">
                                                    {formatDate(entry.occurred_at, locale, true)}
                                                </p>
                                            </div>
                                        </li>
                                    );
                                })}
                            </ol>
                        </Panel>
                    ) : null}

                    {order.returns.length > 0 ? (
                        <Panel
                            title={tret("title")}
                            icon={<RotateCcw aria-hidden="true" className={ICON} />}
                            bodyClassName="py-1"
                        >
                            <ul className="divide-y divide-divider">
                                {order.returns.map((row) => (
                                    <li key={row.id}>
                                        <ShopLink
                                            href={routes.account.return.generate({ id: row.id })}
                                            className={cn(
                                                "flex min-h-13 flex-wrap items-center gap-2 py-2 text-body",
                                                FOCUS_RING,
                                            )}
                                        >
                                            <span className="font-bold text-foreground">
                                                {tret("number", { number: localDigits(row.return_number, locale) })}
                                            </span>
                                            <ReturnStatusBadge status={row.status} />
                                            <span className="ms-auto text-body-sm text-muted-foreground">
                                                {formatDate(row.requested_at, locale)}
                                            </span>
                                            <ChevronForward className="text-muted-foreground" />
                                        </ShopLink>
                                    </li>
                                ))}
                            </ul>
                        </Panel>
                    ) : null}

                    {notes.length > 0 ? (
                        <Panel title={t("notes")} icon={<MessageSquare aria-hidden="true" className={ICON} />}>
                            <ul className="flex flex-col gap-3">
                                {notes.map((note) => (
                                    <li key={note.id} className="rounded-tile bg-muted p-3 text-body">
                                        <p className="leading-7 whitespace-pre-line text-foreground">{note.body}</p>
                                        <p className="mt-1 text-body-sm text-muted-foreground">
                                            {formatDate(note.created_at, locale, true)}
                                        </p>
                                    </li>
                                ))}
                            </ul>
                        </Panel>
                    ) : null}
                </div>

                <div className="flex flex-col gap-4 xl:sticky xl:top-[calc(var(--sticky-top)+1.5rem)]">
                    <Panel title={tb("paymentSummary")}>
                        <TotalsList
                            totals={totals}
                            showShipping={(order.shipping_lines?.length ?? 0) > 0 || totals.shipping_total > 0}
                        />
                    </Panel>
                    {shipping ? (
                        <Panel title={t("shippingTo")} icon={<MapPin aria-hidden="true" className={ICON} />}>
                            <address className="flex flex-col gap-0.5 text-body leading-7 text-muted-foreground not-italic">
                                <span className="font-bold text-foreground">
                                    {[shipping.first_name, shipping.last_name].filter(Boolean).join(" ")}
                                </span>
                                <span>
                                    {[
                                        regionName,
                                        shipping.city,
                                        shipping.address_line_1,
                                        shipping.address_line_2,
                                        shipping.plaque ? `${taddr("plaque")} ${shipping.plaque}` : null,
                                        shipping.unit ? `${taddr("unit")} ${shipping.unit}` : null,
                                    ]
                                        .filter(Boolean)
                                        .join("، ")}
                                </span>
                                {shipping.postcode ? (
                                    <span>
                                        {taddr("postcode")}: <bdi dir="ltr">{localDigits(shipping.postcode, locale)}</bdi>
                                    </span>
                                ) : null}
                                {shipping.phone ? (
                                    <span>
                                        <bdi dir="ltr">{localDigits(shipping.phone, locale)}</bdi>
                                    </span>
                                ) : null}
                            </address>
                            {order.delivery_slot ? (
                                <p className="mt-3 flex items-center gap-2 rounded-control bg-accent-soft px-3 py-2 text-body-sm font-medium text-foreground">
                                    <CalendarClock aria-hidden="true" className="size-4 shrink-0 text-accent-ink" />
                                    {td("orderSlot", {
                                        day: dayCardLabel(order.delivery_slot.date, locale).full,
                                        window: windowLabel(order.delivery_slot.starts_at, order.delivery_slot.ends_at, locale),
                                    })}
                                </p>
                            ) : null}
                            {order.shipping_lines?.[0]?.title ? (
                                <p className="mt-2 flex items-center gap-1.5 text-body-sm text-muted-foreground">
                                    <Truck aria-hidden="true" className="size-4" />
                                    {order.shipping_lines[0].title}
                                </p>
                            ) : null}
                        </Panel>
                    ) : null}
                    <Panel title={t("payment")} icon={<CreditCard aria-hidden="true" className={ICON} />}>
                        <p className="text-body text-foreground">{paymentName}</p>
                        <div className="mt-2 flex flex-wrap items-center gap-2">
                            <PaymentStatusBadge status={order.payment_status} />
                            {order.payment_status === "paid" && order.date_paid_at ? (
                                <span className="text-body-sm text-success-ink">
                                    {formatDate(order.date_paid_at, locale, true)}
                                </span>
                            ) : null}
                        </div>
                    </Panel>
                </div>
            </div>
        </AccountPage>
    );
}
