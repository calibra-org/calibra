import { CalendarClock, CircleDot, ExternalLink, MessageSquare, RotateCcw, Truck } from "lucide-react";
import type { Metadata } from "next";
import { getLocale, getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";

import { AccountSkeleton } from "#/components/account/account-skeleton";
import { OrderActions } from "#/components/account/order-actions";
import { ItemThumb } from "#/components/account/order-card";
import { OrderStatus } from "#/components/account/order-status";
import { PaymentStatus } from "#/components/account/payment-status";
import { Totals } from "#/components/cart/totals";
import { RetryPayment } from "#/components/checkout/retry-payment";
import { Price } from "#/components/money";
import { Badge, Card } from "#/components/ui/misc";
import { getAccountOrder } from "#/lib/account-data";
import { RETURN_STATUS_TONE, type ReturnStatus } from "#/lib/account-orders";
import { snapshotLabels } from "#/lib/cart";
import { getOrderHistory, getOrderNotes, getPaymentMethods, getRegions, type OrderDetail } from "#/lib/data";
import { dayCardLabel, windowLabel } from "#/lib/delivery-slots";
import { formatDate, formatNumber, localDigits } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { ShopperHole } from "#/lib/live-hole";
import { routes } from "#/lib/routes";

type Params = Promise<{ locale: string; id: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
    const [{ id }, t, locale] = await Promise.all([params, getTranslations("order"), getLocale()]);
    const order = Number.isFinite(Number(id)) ? await getAccountOrder(Number(id)).catch(() => null) : null;
    return {
        title: order ? t("number", { number: localDigits(String(order.order_number), locale) }) : t("title"),
        robots: { index: false },
    };
}

function AddressBlock({
    address,
    regionName,
    labels,
}: {
    address: NonNullable<OrderDetail["shipping_address"]>;
    regionName: string | null;
    labels: { plaque: string; unit: string };
}) {
    return (
        <address className="space-y-0.5 text-sm leading-7 not-italic text-muted-foreground">
            <p className="font-semibold text-foreground">{[address.first_name, address.last_name].filter(Boolean).join(" ")}</p>
            <p>{[regionName ?? address.region_text, address.city].filter(Boolean).join("، ")}</p>
            <p>
                {[
                    address.address_line_1,
                    address.address_line_2,
                    address.plaque ? `${labels.plaque} ${address.plaque}` : null,
                    address.unit ? `${labels.unit} ${address.unit}` : null,
                ]
                    .filter(Boolean)
                    .join("، ")}
            </p>
            {address.postcode ? (
                <p dir="ltr" className="text-start">
                    {address.postcode}
                </p>
            ) : null}
            {address.phone ? (
                <p dir="ltr" className="text-start">
                    {address.phone}
                </p>
            ) : null}
        </address>
    );
}

/**
 * One order: status, the actions the shopper can take (invoice, buy again, request a return while the
 * shop's window is open, cancel while unpaid), items with thumbnails, totals (as the API computed
 * them), shipping address, payment method and state, a status timeline from the customer-visible
 * history, shop notes, tracking once shipped, return requests, and — while the order is still
 * awaiting payment — a pay-again button.
 */
async function OrderPageContent({ params }: { params: Params }) {
    const { locale, id } = await params;
    setRequestLocale(locale);
    const orderId = Number(id);
    if (!Number.isInteger(orderId) || orderId <= 0) notFound();
    const order = await getAccountOrder(orderId);
    if (!order) notFound();
    const [t, ts, tr, ta, tret, taddr, td, activeLocale, history, notes, regions, methods] = await Promise.all([
        getTranslations("order"),
        getTranslations("status"),
        getTranslations("result"),
        getTranslations("orderActions"),
        getTranslations("returns"),
        getTranslations("addresses"),
        getTranslations("delivery"),
        getLocale(),
        getOrderHistory(orderId),
        getOrderNotes(orderId),
        getRegions(),
        getPaymentMethods(),
    ]);
    const regionName = (rid: number | null | undefined) => regions.find((r) => r.id === rid)?.name ?? null;
    const shipping = order.shipping_address ?? order.billing_address;
    const tracking = order.shipping_info;
    const awaitingPayment = (order.status === "pending" || order.status === "failed") && order.order_key;
    const eligibility = order.return_eligibility;
    const hasInvoice = order.status !== "cancelled" && order.status !== "failed";
    const totals = order.totals ?? {
        items_total: order.items_total,
        shipping_total: order.shipping_total,
        discount_total: order.discount_total,
        discount_tax_total: 0,
        tax_total: order.tax_total,
        grand_total: order.grand_total,
    };

    return (
        <div className="space-y-6">
            <div className="flex flex-wrap items-center gap-3">
                <h2 className="text-2xl font-extrabold text-foreground">
                    {t("number", { number: localDigits(order.order_number, activeLocale) })}
                </h2>
                <OrderStatus status={order.status} />
                <span className="text-sm text-muted-foreground">
                    {t("placedOn", { date: formatDate(order.created_at, activeLocale) })}
                </span>
            </div>

            <OrderActions
                orderId={order.id}
                canCancel={order.can_cancel}
                canReturn={eligibility.eligible}
                hasInvoice={hasInvoice}
            />
            {order.status === "completed" && eligibility.deadline ? (
                <p className="flex items-center gap-2 text-xs text-muted-foreground">
                    <RotateCcw aria-hidden="true" className="size-3.5" />
                    {eligibility.eligible
                        ? ta("returnUntil", { date: formatDate(eligibility.deadline, activeLocale) })
                        : ta(`returnClosed.${eligibility.reason ?? "window_expired"}`)}
                </p>
            ) : null}

            {awaitingPayment ? (
                <Card className="p-5">
                    <RetryPayment orderKey={order.order_key!} methods={methods} />
                </Card>
            ) : null}

            {tracking && (tracking.tracking_number || tracking.tracking_url) ? (
                <Card className="flex flex-wrap items-center gap-4 p-5">
                    <span className="grid size-11 place-items-center rounded-lg bg-accent-soft text-accent-ink">
                        <Truck aria-hidden="true" className="size-5" />
                    </span>
                    <div className="flex-1 space-y-0.5 text-sm">
                        <p className="font-bold text-foreground">{t("tracking")}</p>
                        {tracking.carrier ? (
                            <p className="text-muted-foreground">
                                {t("carrier")}: {tracking.carrier}
                            </p>
                        ) : null}
                        {tracking.tracking_number ? (
                            <p className="text-muted-foreground">
                                {t("trackingNumber")}:{" "}
                                <span dir="ltr" className="font-mono text-foreground">
                                    {tracking.tracking_number}
                                </span>
                            </p>
                        ) : null}
                        {tracking.shipped_at ? (
                            <p className="text-xs text-muted-foreground">
                                {t("shippedOn", { date: formatDate(tracking.shipped_at, activeLocale) })}
                            </p>
                        ) : null}
                    </div>
                    {tracking.tracking_url && /^https?:\/\//.test(tracking.tracking_url) ? (
                        <a
                            href={tracking.tracking_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 text-sm font-bold text-accent-ink hover:underline"
                        >
                            {t("trackShipment")}
                            <ExternalLink aria-hidden="true" className="size-4" />
                        </a>
                    ) : null}
                </Card>
            ) : null}

            <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
                <div className="space-y-6">
                    <Card className="p-5 sm:p-6">
                        <h3 className="mb-3 font-bold text-foreground">{t("items")}</h3>
                        <ul className="divide-y divide-border">
                            {(order.line_items ?? []).map((line) => {
                                const labels = snapshotLabels(line.attributes_snapshot);
                                return (
                                    <li key={line.id} className="flex items-start gap-3 py-3 text-sm">
                                        <ItemThumb src={line.image_url ?? null} alt={line.name ?? ""} />
                                        <div className="min-w-0 flex-1">
                                            {line.product_id ? (
                                                <Link
                                                    href={routes.product.generate({ slug: line.product_id })}
                                                    className="font-semibold text-foreground hover:text-accent-ink"
                                                >
                                                    {line.name}
                                                </Link>
                                            ) : (
                                                <p className="font-semibold text-foreground">{line.name}</p>
                                            )}
                                            {labels.length > 0 ? (
                                                <p className="text-xs text-muted-foreground">{labels.join(" · ")}</p>
                                            ) : null}
                                            <p className="text-xs text-muted-foreground">
                                                <Price value={line.price} />{" "}
                                                {t("qty", { qty: formatNumber(line.quantity, activeLocale) })}
                                            </p>
                                        </div>
                                    </li>
                                );
                            })}
                        </ul>
                        {order.coupon_lines && order.coupon_lines.length > 0 ? (
                            <p className="mt-2 text-xs text-success-ink">
                                {order.coupon_lines.map((c) => t("coupon", { code: c.code })).join(" · ")}
                            </p>
                        ) : null}
                    </Card>

                    <Card className="p-5 sm:p-6">
                        <h3 className="mb-4 font-bold text-foreground">{t("timeline")}</h3>
                        <ol className="relative space-y-5 border-s-2 border-border ps-6">
                            {history.map((entry) => {
                                const status = entry.to_status ?? "unknown";
                                return (
                                    <li key={entry.id} className="relative">
                                        <CircleDot
                                            aria-hidden="true"
                                            className="absolute -start-[1.95rem] top-0.5 size-4 rounded-full bg-background text-accent-ink"
                                        />
                                        <p className="text-sm font-semibold text-foreground">
                                            {ts.has(status) ? ts(status) : ts("unknown")}
                                        </p>
                                        <p className="text-xs text-muted-foreground">
                                            {formatDate(entry.occurred_at, activeLocale, true)}
                                        </p>
                                    </li>
                                );
                            })}
                        </ol>
                    </Card>

                    {order.returns.length > 0 ? (
                        <Card className="p-5 sm:p-6">
                            <h3 className="mb-3 flex items-center gap-2 font-bold text-foreground">
                                <RotateCcw aria-hidden="true" className="size-4.5" />
                                {tret("title")}
                            </h3>
                            <ul className="divide-y divide-border">
                                {order.returns.map((row) => (
                                    <li key={row.id}>
                                        <Link
                                            href={routes.account.return.generate({ id: row.id })}
                                            className="flex flex-wrap items-center gap-3 py-3 text-sm hover:text-accent-ink"
                                        >
                                            <span className="font-semibold">
                                                {tret("number", { number: localDigits(row.return_number, activeLocale) })}
                                            </span>
                                            <Badge tone={RETURN_STATUS_TONE[row.status as ReturnStatus]}>
                                                {tret(`status.${row.status}`)}
                                            </Badge>
                                            <span className="ms-auto text-xs text-muted-foreground">
                                                {formatDate(row.requested_at, activeLocale)}
                                            </span>
                                        </Link>
                                    </li>
                                ))}
                            </ul>
                        </Card>
                    ) : null}

                    {notes.length > 0 ? (
                        <Card className="p-5 sm:p-6">
                            <h3 className="mb-3 flex items-center gap-2 font-bold text-foreground">
                                <MessageSquare aria-hidden="true" className="size-4.5" />
                                {t("notes")}
                            </h3>
                            <ul className="space-y-3">
                                {notes.map((note) => (
                                    <li key={note.id} className="rounded-lg bg-muted p-3 text-sm">
                                        <p className="leading-7 whitespace-pre-line text-foreground">{note.body}</p>
                                        <p className="mt-1 text-xs text-muted-foreground">
                                            {formatDate(note.created_at, activeLocale, true)}
                                        </p>
                                    </li>
                                ))}
                            </ul>
                        </Card>
                    ) : null}
                </div>

                <div className="space-y-6">
                    <Card className="p-5 sm:p-6">
                        <Totals
                            totals={totals}
                            shippingKnown
                            showShipping={(order.shipping_lines?.length ?? 0) > 0 || totals.shipping_total > 0}
                        />
                    </Card>
                    {shipping ? (
                        <Card className="p-5 sm:p-6">
                            <h3 className="mb-2 font-bold text-foreground">{t("shippingTo")}</h3>
                            <AddressBlock
                                address={shipping}
                                regionName={regionName(shipping.region_id)}
                                labels={{ plaque: taddr("plaque"), unit: taddr("unit") }}
                            />
                            {order.delivery_slot ? (
                                <p
                                    className="mt-3 flex items-center gap-2 rounded-lg bg-accent-soft px-3 py-2 text-sm font-medium text-foreground"
                                    data-testid="order-delivery-slot"
                                >
                                    <CalendarClock aria-hidden="true" className="size-4 shrink-0 text-accent-ink" />
                                    {td("orderSlot", {
                                        day: dayCardLabel(order.delivery_slot.date, activeLocale).full,
                                        window: windowLabel(
                                            order.delivery_slot.starts_at,
                                            order.delivery_slot.ends_at,
                                            activeLocale,
                                        ),
                                    })}
                                </p>
                            ) : null}
                            {order.shipping_lines?.[0]?.title ? (
                                <p className="mt-2 text-xs text-muted-foreground">{order.shipping_lines[0].title}</p>
                            ) : null}
                        </Card>
                    ) : null}
                    <Card className="p-5 sm:p-6">
                        <h3 className="mb-2 font-bold text-foreground">{t("payment")}</h3>
                        <p className="text-sm text-muted-foreground">
                            {methods.find((m) => m.id === order.payment?.gateway_id)?.name ??
                                order.payment_method_title ??
                                order.payment?.method_code ??
                                "—"}
                        </p>
                        <div className="mt-2 flex flex-wrap items-center gap-2" data-testid="payment-status">
                            <PaymentStatus status={order.payment_status} />
                            {order.payment_status === "paid" && order.date_paid_at ? (
                                <span className="text-xs text-success-ink">
                                    {formatDate(order.date_paid_at, activeLocale, true)}
                                </span>
                            ) : null}
                        </div>
                        <span className="sr-only">{tr("orderNumber")}</span>
                    </Card>
                </div>
            </div>
        </div>
    );
}

/** The personal content streams in under the account rail (signed-in only; a guest goes to the sign-in). */
export default function OrderPage(props: { params: Params }) {
    return (
        <ShopperHole
            returnTo={props.params.then(({ id }) => routes.account.order.generate({ id }))}
            fallback={<AccountSkeleton />}
        >
            {() => <OrderPageContent {...props} />}
        </ShopperHole>
    );
}
