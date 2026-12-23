"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { CustomerDisplayName } from "#/components/CustomerDisplayName";
import { OrderStatusBadge } from "#/components/OrderStatusBadge";
import { PaymentStatusBadge } from "#/components/PaymentStatusBadge";
import { StatusBadge, type StatusTone } from "#/components/StatusBadge";
import { Badge } from "#/components/ui/badge";
import { Button, IconButton } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { ProviderLogo, providerName } from "#/components/ui/provider-logo";
import { Skeleton } from "#/components/ui/skeleton";
import { Textarea } from "#/components/ui/textarea";
import { toast } from "#/components/ui/toast";
import {
    ArrowUpRight,
    Check,
    Copy,
    CreditCard,
    History,
    ImageOff,
    Mail,
    MapPin,
    Package,
    Phone,
    StickyNote,
    Truck,
    User,
} from "#/icons";
import { formatPhone, orderCustomerIdentity, phoneHref } from "#/lib/customer-display";
import { formatDateTime, formatMoney, formatNumber, formatRelativeTime } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { amountReceived, attemptDisplayStatus, isPaymentReceived } from "#/lib/payment-status";
import { useAddOrderNote, useMarkShipped } from "#/lib/queries/orders";
import { type OrderPaymentAttempt, useOrderPaymentAttempts } from "#/lib/queries/payments";
import { routes } from "#/lib/routes";
import type { AdminOrder, AdminOrderAddress, AdminOrderLineItem } from "#/lib/types";
import { cn } from "#/lib/utils";
import { AddressLocality, AddressPlaqueUnit, LtrValue, UserText } from "#/views/orders/shared/address-parts";
import { formatSlotDay, formatSlotWindow } from "#/views/orders/shared/delivery-slot";
import { MarkPaidButton } from "#/views/orders/shared/mark-paid-button";
import { StatusChangeControl } from "#/views/orders/shared/status-flyout";

const ATTEMPT_TONE: Record<string, StatusTone> = {
    initiated: "neutral",
    awaiting_callback: "warning",
    verified: "success",
    accepted: "neutral",
    failed: "danger",
    cancelled: "neutral",
    refunded: "info",
};

/**
 * One stacked block of the preview. The heading sticks to the top of the scroll area while its
 * section is in view, so a long item list never loses its label; it carries an optional count and a
 * trailing action. Sections share one horizontal rhythm (`px-5`) and are separated by a hairline.
 */
function Section({
    icon,
    title,
    count,
    action,
    children,
}: {
    icon: ReactNode;
    title: string;
    count?: string;
    action?: ReactNode;
    children: ReactNode;
}) {
    return (
        <section className="border-border border-b last:border-b-0">
            <h3 className="sticky top-0 z-10 flex h-9 items-center gap-2 bg-dialog/95 px-5 font-medium text-muted-foreground text-meta backdrop-blur-sm">
                <span aria-hidden="true" className="[&_svg]:size-3.5">
                    {icon}
                </span>
                <span>{title}</span>
                {count !== undefined && (
                    <span className="rounded-full bg-muted px-1.5 py-px text-[0.6875rem] text-muted-foreground tabular-nums">
                        {count}
                    </span>
                )}
                {action !== undefined && <span className="ms-auto">{action}</span>}
            </h3>
            <div className="px-5 pt-1 pb-4">{children}</div>
        </section>
    );
}

/** Small copy-to-clipboard icon button with a success toast. */
function CopyValue({ value, label }: { value: string; label: string }) {
    const t = useTranslations("Orders.list.preview");
    const [copied, setCopied] = useState(false);
    return (
        <IconButton
            variant="ghost"
            size="xs"
            aria-label={t("copy", { label })}
            onClick={() => {
                void navigator.clipboard?.writeText(value);
                setCopied(true);
                window.setTimeout(() => setCopied(false), 1500);
                toast.add({ title: t("copied", { label }), timeout: 2000, data: { tone: "success" } });
            }}
        >
            {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
        </IconButton>
    );
}

/** A label / value line used across the money, payment and shipping blocks. */
function Row({ label, children, className }: { label: ReactNode; children: ReactNode; className?: string }) {
    return (
        <div className={cn("flex min-h-7 items-center justify-between gap-3 text-ui", className)}>
            <span className="shrink-0 text-muted-foreground">{label}</span>
            <span className="min-w-0 text-end">{children}</span>
        </div>
    );
}

/**
 * The stacked body: customer, items + money, payment, shipping, status history. Whether the order
 * is paid comes only from the server's `payment_status` — never from the payment attempts, whose
 * `verified` means "accepted" for cash on delivery and bank transfer — so the money summary and
 * the payment block always agree with every other order surface.
 */
export function PreviewSections({ order, locale }: { order: AdminOrder; locale: Locale }) {
    const attemptsQuery = useOrderPaymentAttempts(order.id);
    return (
        <>
            <CustomerSection order={order} />
            <ItemsSection order={order} locale={locale} />
            <PaymentSection order={order} locale={locale} attempts={attemptsQuery.data} isPending={attemptsQuery.isPending} />
            <ShippingSection order={order} locale={locale} />
            <TimelineSection order={order} locale={locale} />
        </>
    );
}

function CustomerSection({ order }: { order: AdminOrder }) {
    const t = useTranslations("Orders.list.preview");
    const locale = useLocale() as Locale;
    const identity = orderCustomerIdentity(order);
    const phone = identity.phone ?? "";
    const email = identity.email ?? "";
    return (
        <Section
            icon={<User />}
            title={t("sections.customer")}
            action={
                order.customerId !== null ? (
                    <Link
                        href={routes.customers.detail.generate({ id: order.customerId }) as never}
                        className="inline-flex items-center gap-0.5 text-link hover:underline"
                    >
                        {t("viewCustomer")}
                        <ArrowUpRight className="size-3 rtl:-scale-x-100" aria-hidden="true" />
                    </Link>
                ) : undefined
            }
        >
            <div className="flex flex-col gap-1.5">
                <div className="flex min-w-0 items-center gap-2">
                    <CustomerDisplayName identity={identity} className="truncate font-medium text-body" />
                    {order.isGuest && (
                        <Badge variant="outline" className="shrink-0">
                            {t("guestBadge")}
                        </Badge>
                    )}
                </div>
                {phone.length === 0 && email.length === 0 ? (
                    <p className="text-muted-foreground text-meta">{t("noContact")}</p>
                ) : (
                    <div className="flex flex-col gap-0.5 text-ui">
                        {phone.length > 0 && (
                            <div className="flex items-center gap-2">
                                <Phone className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                                <a href={phoneHref(phone)} className="tabular-nums hover:underline">
                                    <LtrValue>{formatPhone(phone, locale)}</LtrValue>
                                </a>
                                <CopyValue value={phone} label={t("phone")} />
                            </div>
                        )}
                        {email.length > 0 && (
                            <div className="flex min-w-0 items-center gap-2">
                                <Mail className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                                <a href={`mailto:${email}`} className="min-w-0 truncate hover:underline">
                                    <LtrValue>{email}</LtrValue>
                                </a>
                                <CopyValue value={email} label={t("email")} />
                            </div>
                        )}
                    </div>
                )}
            </div>
        </Section>
    );
}

function ItemsSection({ order, locale }: { order: AdminOrder; locale: Locale }) {
    const t = useTranslations("Orders.list.preview");
    const units = order.lineItems.reduce((sum, line) => sum + line.quantity, 0);
    return (
        <Section icon={<Package />} title={t("sections.items")} count={formatNumber(units, locale)}>
            {order.lineItems.length === 0 ? (
                <p className="py-2 text-muted-foreground text-ui">{t("noItems")}</p>
            ) : (
                <ul className="flex flex-col divide-y divide-border-subtle">
                    {order.lineItems.map((line) => (
                        <LineRow key={line.id} line={line} locale={locale} />
                    ))}
                </ul>
            )}
            <MoneySummary order={order} locale={locale} />
        </Section>
    );
}

function LineThumb({ url }: { url: string | null }) {
    return (
        <span className="grid size-11 shrink-0 place-items-center overflow-hidden rounded-md border border-border bg-muted">
            {url !== null ? (
                // oxlint-disable-next-line nextjs/no-img-element -- media bucket URL with its own pre-sized thumbnail variant; next/image remote patterns would add nothing
                <img src={url} alt="" loading="lazy" className="size-full object-cover" />
            ) : (
                <ImageOff className="size-4 text-faint" aria-hidden="true" />
            )}
        </span>
    );
}

function LineRow({ line, locale }: { line: AdminOrderLineItem; locale: Locale }) {
    const t = useTranslations("Orders.list.preview");
    const attributes = Object.entries(line.attributes);
    return (
        <li className="flex gap-3 py-2.5">
            <LineThumb url={line.imageUrl} />
            <div className="flex min-w-0 flex-1 flex-col gap-1">
                <div className="flex items-start justify-between gap-3">
                    <p className="line-clamp-2 font-medium text-ui leading-snug">
                        <UserText value={line.name[locale] || `#${line.productId}`} />
                    </p>
                    <span className="shrink-0 font-medium text-ui tabular-nums">{formatMoney(line.total, locale)}</span>
                </div>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-muted-foreground text-meta">
                    <span className="tabular-nums">
                        {t("qtyTimes", { qty: formatNumber(line.quantity, locale), price: formatMoney(line.unitPrice, locale) })}
                    </span>
                    {line.sku.length > 0 && (
                        <span className="inline-flex items-center gap-1">
                            <span aria-hidden="true">·</span>
                            <span>SKU</span>
                            <LtrValue className="font-mono">{line.sku}</LtrValue>
                        </span>
                    )}
                    {attributes.map(([key, value]) => (
                        <span key={key} className="rounded bg-muted px-1.5 py-px text-[0.6875rem]">
                            <UserText value={`${key}: ${value}`} />
                        </span>
                    ))}
                </div>
            </div>
        </li>
    );
}

function MoneySummary({ order, locale }: { order: AdminOrder; locale: Locale }) {
    const t = useTranslations("Orders.list.preview.summary");
    const shippingTitle = order.shippingLines
        .map((line) => line.methodTitle[locale])
        .filter(Boolean)
        .join("، ");
    const paid = amountReceived(order);
    const due = Math.max(0, order.grandTotal - paid);
    return (
        <div className="mt-2 flex flex-col rounded-lg bg-inset px-3 py-2">
            <Row label={t("subtotal")}>
                <span className="tabular-nums">{formatMoney(order.itemsTotal, locale)}</span>
            </Row>
            {order.discountTotal > 0 && (
                <Row
                    label={
                        <span className="inline-flex flex-wrap items-center gap-1.5">
                            {t("discount")}
                            {order.couponCodes.map((code) => (
                                <Badge key={code} variant="outline" className="font-mono text-[0.6875rem]">
                                    <LtrValue>{code}</LtrValue>
                                </Badge>
                            ))}
                        </span>
                    }
                >
                    <span className="tabular-nums">{formatMoney(-order.discountTotal, locale)}</span>
                </Row>
            )}
            <Row label={shippingTitle.length > 0 ? t("shippingVia", { method: shippingTitle }) : t("shipping")}>
                <span className="tabular-nums">{formatMoney(order.shippingTotal, locale)}</span>
            </Row>
            {order.feesTotal > 0 && (
                <Row label={t("fees")}>
                    <span className="tabular-nums">{formatMoney(order.feesTotal, locale)}</span>
                </Row>
            )}
            {order.taxTotal > 0 && (
                <Row label={t("tax")}>
                    <span className="tabular-nums">{formatMoney(order.taxTotal, locale)}</span>
                </Row>
            )}
            <Row
                label={<span className="font-semibold text-foreground">{t("total")}</span>}
                className="mt-1 border-border border-t pt-1"
            >
                <span className="font-semibold tabular-nums">{formatMoney(order.grandTotal, locale)}</span>
            </Row>
            <Row label={t("paid")}>
                <span className="tabular-nums">{formatMoney(paid, locale)}</span>
            </Row>
            {order.refundedTotal > 0 && (
                <Row label={t("refunded")}>
                    <span className="text-danger tabular-nums">{formatMoney(-order.refundedTotal, locale)}</span>
                </Row>
            )}
            <Row label={t("due")}>
                <span className={cn("tabular-nums", due > 0 ? "font-medium text-warning" : "text-muted-foreground")}>
                    {formatMoney(due, locale)}
                </span>
            </Row>
        </div>
    );
}

interface PaymentSectionProps {
    order: AdminOrder;
    locale: Locale;
    attempts: OrderPaymentAttempt[] | undefined;
    isPending: boolean;
}

function PaymentSection({ order, locale, attempts, isPending }: PaymentSectionProps) {
    const t = useTranslations("Orders.list.preview");
    const attemptT = useTranslations("Orders.detail.paymentsCard");
    const code = order.paymentMethodCode;
    const snapshot = order.paymentMethodTitle[locale];
    /** The snapshot is sometimes just the machine code (`cod`); the registry's name reads better. */
    const title = snapshot && snapshot !== code ? snapshot : (providerName(code, locale) ?? snapshot ?? code ?? "");
    const latest: OrderPaymentAttempt | undefined = attempts?.[0];
    const reference = attempts?.find((attempt) => attempt.reference_id)?.reference_id ?? null;
    const attemptLabel = (status: string) => (attemptT.has(`status.${status}`) ? attemptT(`status.${status}` as never) : status);
    return (
        <Section icon={<CreditCard />} title={t("sections.payment")}>
            <Row label={t("payment.method")}>
                {title ? (
                    <span className="inline-flex items-center gap-1.5">
                        <ProviderLogo code={code} size="xs" name={title} />
                        <span className="truncate">{title}</span>
                    </span>
                ) : (
                    <span className="text-muted-foreground">—</span>
                )}
            </Row>
            <Row label={t("payment.status")}>
                <span className="inline-flex flex-wrap items-center justify-end gap-x-2 gap-y-1" data-testid="payment-status">
                    <PaymentStatusBadge status={order.paymentStatus} />
                    {isPaymentReceived(order.paymentStatus) && order.paidAt !== null && (
                        <span className="text-muted-foreground text-meta">{formatDateTime(order.paidAt, locale)}</span>
                    )}
                </span>
            </Row>
            <div className="flex justify-end">
                <MarkPaidButton order={order} size="xs" className="mt-1" />
            </div>
            <Row label={t("payment.attempts")}>
                {isPending ? (
                    <Skeleton className="h-4 w-24" />
                ) : latest === undefined ? (
                    <span className="text-muted-foreground">{t("payment.noAttempts")}</span>
                ) : (
                    <span className="inline-flex items-center gap-2">
                        <span className="text-muted-foreground text-meta tabular-nums">
                            {t("payment.attemptCount", {
                                count: attempts?.length ?? 0,
                                label: formatNumber(attempts?.length ?? 0, locale),
                            })}
                        </span>
                        <StatusBadge tone={ATTEMPT_TONE[attemptDisplayStatus(latest)] ?? "neutral"}>
                            {attemptLabel(attemptDisplayStatus(latest))}
                        </StatusBadge>
                    </span>
                )}
            </Row>
            {reference !== null && (
                <Row label={t("payment.reference")}>
                    <span className="inline-flex items-center gap-1">
                        <LtrValue className="font-mono text-meta">{reference}</LtrValue>
                        <CopyValue value={reference} label={t("payment.reference")} />
                    </span>
                </Row>
            )}
        </Section>
    );
}

/** One-string address for the clipboard, in reading order. */
function addressText(address: AdminOrderAddress): string {
    const name = [address.firstName, address.lastName].filter(Boolean).join(" ");
    const place = [address.regionText, address.city].filter(Boolean).join("، ");
    return [name, address.company, address.addressLine1, address.addressLine2, place, address.postcode, address.phone]
        .filter((part): part is string => typeof part === "string" && part.trim().length > 0)
        .join("\n");
}

function ShippingSection({ order, locale }: { order: AdminOrder; locale: Locale }) {
    const t = useTranslations("Orders.list.preview");
    const address = order.shippingAddress;
    const hasAddress = address.addressLine1.length > 0 || address.city.length > 0;
    const method = order.shippingLines
        .map((line) => line.methodTitle[locale])
        .filter(Boolean)
        .join("، ");
    const tracking = order.shippingInfo?.trackingNumber ?? null;
    const trackingUrl = order.shippingInfo?.trackingUrl ?? null;
    return (
        <Section
            icon={<Truck />}
            title={t("sections.shipping")}
            action={hasAddress ? <CopyValue value={addressText(address)} label={t("shipping.address")} /> : undefined}
        >
            {hasAddress ? (
                <div className="flex gap-2 text-ui">
                    <MapPin className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                    <div className="flex min-w-0 flex-col gap-0.5">
                        <p className="font-medium">
                            <UserText value={[address.firstName, address.lastName].filter(Boolean).join(" ")} />
                        </p>
                        <p>
                            <UserText
                                value={[address.addressLine1, address.addressLine2].filter(Boolean).join("، ")}
                                locale={locale}
                                digits
                            />
                        </p>
                        <AddressPlaqueUnit address={address} locale={locale} className="text-ui" />
                        <p className="text-muted-foreground text-meta">
                            <AddressLocality address={address} locale={locale} />
                        </p>
                    </div>
                </div>
            ) : (
                <p className="text-muted-foreground text-ui">{t("shipping.noAddress")}</p>
            )}
            <div className="mt-2 flex flex-col">
                <Row label={t("shipping.method")}>{method || <span className="text-muted-foreground">—</span>}</Row>
                {order.deliverySlot ? (
                    <Row label={t("shipping.deliverySlot")}>
                        <span className="inline-flex flex-wrap items-center gap-1">
                            <span>{formatSlotDay(order.deliverySlot.date, locale)}</span>
                            <bdi dir="ltr" className="tabular-nums">
                                {formatSlotWindow(order.deliverySlot, locale)}
                            </bdi>
                        </span>
                    </Row>
                ) : null}
                <Row label={t("shipping.tracking")}>
                    {tracking !== null ? (
                        <span className="inline-flex items-center gap-1">
                            {trackingUrl !== null ? (
                                <a href={trackingUrl} target="_blank" rel="noreferrer" className="text-link hover:underline">
                                    <LtrValue className="font-mono text-meta">{tracking}</LtrValue>
                                </a>
                            ) : (
                                <LtrValue className="font-mono text-meta">{tracking}</LtrValue>
                            )}
                            <CopyValue value={tracking} label={t("shipping.tracking")} />
                        </span>
                    ) : (
                        <span className="text-muted-foreground">{t("shipping.notShipped")}</span>
                    )}
                </Row>
            </div>
        </Section>
    );
}

function TimelineSection({ order, locale }: { order: AdminOrder; locale: Locale }) {
    const t = useTranslations("Orders.list.preview");
    const entries = order.history.slice().reverse();
    return (
        <Section icon={<History />} title={t("sections.timeline")} count={formatNumber(entries.length, locale)}>
            {entries.length === 0 ? (
                <p className="text-muted-foreground text-ui">{t("noTimeline")}</p>
            ) : (
                <ol className="relative flex flex-col gap-3 pt-1">
                    <span aria-hidden="true" className="absolute start-[4.5px] top-2.5 bottom-2.5 w-px bg-border" />
                    {entries.map((entry, idx) => (
                        <li key={entry.id} className="relative flex items-start gap-3">
                            <span
                                aria-hidden="true"
                                className={cn(
                                    "relative z-10 mt-1.5 size-2.5 shrink-0 rounded-full ring-4 ring-dialog",
                                    idx === 0 ? "bg-primary" : "bg-border-strong",
                                )}
                            />
                            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                                <div className="flex flex-wrap items-center justify-between gap-x-2">
                                    <OrderStatusBadge status={entry.toStatus} />
                                    <time
                                        dateTime={entry.occurredAt}
                                        title={formatDateTime(entry.occurredAt, locale)}
                                        className="text-muted-foreground text-meta"
                                    >
                                        {formatRelativeTime(entry.occurredAt, locale)}
                                    </time>
                                </div>
                                {entry.reason !== null && entry.reason.length > 0 && (
                                    <p className="text-muted-foreground text-meta">
                                        <UserText value={entry.reason} />
                                    </p>
                                )}
                            </div>
                        </li>
                    ))}
                </ol>
            )}
        </Section>
    );
}

type QuickPanel = "ship" | "note" | null;

/**
 * Sticky footer: the status change (pick, then Apply — a discrete decision, never written on the
 * pick alone) and the quick actions the full page also offers. A sample order takes no change, so its
 * footer is that one sentence. "Mark shipped" (only while the
 * order is processing) and "Add note" open a small inline form above the bar.
 */
export function PreviewFooter({ order }: { order: AdminOrder }) {
    const t = useTranslations("Orders.list.preview");
    const tStatus = useTranslations("OrderStatus");
    const samples = useTranslations("Samples");
    const [panel, setPanel] = useState<QuickPanel>(null);
    const canShip = order.status === "processing";
    const toggle = (next: Exclude<QuickPanel, null>) => setPanel((current) => (current === next ? null : next));
    if (order.isSample === true) {
        return (
            <footer className="shrink-0 border-border border-t bg-dialog px-5 py-3.5 text-muted-foreground text-ui">
                {samples("orderReason")}
            </footer>
        );
    }
    return (
        <footer className="shrink-0 border-border border-t bg-dialog">
            {panel === "ship" && canShip && <ShipForm orderId={order.id} onDone={() => setPanel(null)} />}
            {panel === "note" && <NoteForm orderId={order.id} onDone={() => setPanel(null)} />}
            <div className="flex flex-wrap items-center gap-2 px-5 py-3">
                <StatusChangeControl
                    orderId={order.id}
                    current={order.status}
                    paymentStatus={order.paymentStatus}
                    labelFor={(status) => tStatus(status)}
                    labels={{
                        placeholder: t("footer.changeStatus"),
                        apply: t("footer.apply"),
                        pickFirst: t("footer.pickFirst"),
                        final: t("footer.finalStatus"),
                        success: t("statusUpdated"),
                        error: t("statusUpdateFailed"),
                    }}
                />
                <div className="flex items-center gap-1">
                    {canShip && (
                        <Button
                            variant={panel === "ship" ? "secondary" : "outline"}
                            size="sm"
                            onClick={() => toggle("ship")}
                            aria-expanded={panel === "ship"}
                        >
                            <Truck aria-hidden="true" />
                            {t("actions.markShipped")}
                        </Button>
                    )}
                    <IconButton
                        variant={panel === "note" ? "secondary" : "outline"}
                        size="sm"
                        onClick={() => toggle("note")}
                        aria-expanded={panel === "note"}
                        aria-label={t("actions.addNote")}
                    >
                        <StickyNote aria-hidden="true" />
                    </IconButton>
                </div>
            </div>
        </footer>
    );
}

function ShipForm({ orderId, onDone }: { orderId: number; onDone: () => void }) {
    const t = useTranslations("Orders.list.preview.actions");
    const mutation = useMarkShipped();
    const [tracking, setTracking] = useState("");
    const inputRef = useRef<HTMLInputElement>(null);
    /** The form opens on an explicit click, so moving focus into it is expected. */
    useEffect(() => inputRef.current?.focus(), []);
    const submit = async () => {
        try {
            await mutation.mutateAsync({ id: orderId, tracking_number: tracking.trim() || null, notify_customer: true });
            toast.add({ title: t("shippedDone"), timeout: 2500, data: { tone: "success" } });
            onDone();
        } catch {
            toast.add({ title: t("shippedFailed"), timeout: 3500, data: { tone: "error" } });
        }
    };
    return (
        <form
            className="flex items-center gap-2 border-border border-b bg-inset px-5 py-3"
            onSubmit={(event) => {
                event.preventDefault();
                void submit();
            }}
        >
            <Input
                ref={inputRef}
                dir="ltr"
                value={tracking}
                onChange={(event) => setTracking(event.target.value)}
                placeholder={t("trackingPlaceholder")}
                aria-label={t("trackingPlaceholder")}
                className="h-8 flex-1 text-ui"
            />
            <Button type="button" variant="ghost" size="sm" onClick={onDone}>
                {t("cancel")}
            </Button>
            <Button type="submit" size="sm" isLoading={mutation.isPending}>
                {t("confirmShipped")}
            </Button>
        </form>
    );
}

function NoteForm({ orderId, onDone }: { orderId: number; onDone: () => void }) {
    const t = useTranslations("Orders.list.preview.actions");
    const reasons = useTranslations("Common.reasons");
    const mutation = useAddOrderNote();
    const [body, setBody] = useState("");
    const textareaRef = useRef<HTMLTextAreaElement>(null);
    /** The form opens on an explicit click, so moving focus into it is expected. */
    useEffect(() => textareaRef.current?.focus(), []);
    const submit = async () => {
        if (body.trim().length === 0) return;
        try {
            await mutation.mutateAsync({ order_id: orderId, body: body.trim(), visibility: "internal" });
            toast.add({ title: t("noteAdded"), timeout: 2500, data: { tone: "success" } });
            onDone();
        } catch {
            toast.add({ title: t("noteFailed"), timeout: 3500, data: { tone: "error" } });
        }
    };
    return (
        <form
            className="flex flex-col gap-2 border-border border-b bg-inset px-5 py-3"
            onSubmit={(event) => {
                event.preventDefault();
                void submit();
            }}
        >
            <Textarea
                ref={textareaRef}
                rows={2}
                value={body}
                onChange={(event) => setBody(event.target.value)}
                placeholder={t("notePlaceholder")}
                aria-label={t("notePlaceholder")}
                className="min-h-16 text-ui"
            />
            <div className="flex justify-end gap-2">
                <Button type="button" variant="ghost" size="sm" onClick={onDone}>
                    {t("cancel")}
                </Button>
                <Button
                    type="submit"
                    size="sm"
                    disabledReason={body.trim().length === 0 ? reasons("textRequired") : undefined}
                    isLoading={mutation.isPending}
                >
                    {t("saveNote")}
                </Button>
            </div>
        </form>
    );
}

/** Body placeholder that mirrors the stacked layout while the full order loads. */
export function PreviewBodySkeleton() {
    return (
        <div aria-hidden="true">
            {[2, 3, 3, 2].map((lines, sectionIdx) => (
                <div key={sectionIdx} className="flex flex-col gap-2.5 border-border border-b px-5 pt-3 pb-4">
                    <Skeleton className="h-3 w-20" />
                    {sectionIdx === 1
                        ? Array.from({ length: lines }, (_, idx) => (
                              <div key={idx} className="flex items-center gap-3">
                                  <Skeleton className="size-11 rounded-md" />
                                  <div className="flex flex-1 flex-col gap-1.5">
                                      <Skeleton className="h-3.5 w-3/4" />
                                      <Skeleton className="h-3 w-1/3" />
                                  </div>
                                  <Skeleton className="h-3.5 w-16" />
                              </div>
                          ))
                        : Array.from({ length: lines }, (_, idx) => (
                              <div key={idx} className="flex items-center justify-between">
                                  <Skeleton className="h-3.5 w-24" />
                                  <Skeleton className="h-3.5 w-28" />
                              </div>
                          ))}
                </div>
            ))}
        </div>
    );
}

/** Whole-sheet placeholder (deep link with no list row to paint the header from). */
export function PreviewSkeleton() {
    return (
        <>
            <div className="flex flex-col gap-2 border-border border-b px-5 pt-4 pb-3.5" aria-hidden="true">
                <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                        <Skeleton className="h-5 w-20" />
                        <Skeleton className="h-5 w-16 rounded-full" />
                    </div>
                    <Skeleton className="h-7 w-32" />
                </div>
                <Skeleton className="h-4 w-48" />
            </div>
            <div className="min-h-0 flex-1 overflow-hidden">
                <PreviewBodySkeleton />
            </div>
            <div className="flex items-center gap-2 border-border border-t px-5 py-3" aria-hidden="true">
                <Skeleton className="h-8 flex-1" />
                <Skeleton className="h-8 w-16" />
            </div>
        </>
    );
}
