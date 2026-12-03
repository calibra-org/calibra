"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useEffect } from "react";

import { Button } from "#/components/ui/button";
import { Skeleton } from "#/components/ui/skeleton";
import { formatPhone } from "#/lib/customer-display";
import { formatDateTime, formatMoney, formatNumber, formatOrderNumber } from "#/lib/format";
import { useOrder } from "#/lib/queries/orders";
import { AddressLocality, AddressName, AddressPlaqueUnit, LtrValue, UserText } from "#/views/orders/shared/address-parts";
import { formatSlotDay, formatSlotWindow } from "#/views/orders/shared/delivery-slot";
import { shippingMethodName } from "#/views/orders/shared/order-labels";

import { code128Bars } from "./barcode";
import { PrintToolbar, SellerBlock } from "./print-chrome";

interface PackingSlipViewProps {
    orderId: number;
    autoPrint: boolean;
}

/**
 * Packing slip — no money, just the items + quantities + ship-to address. The order is fetched
 * client-side; the print DOM mounts only after the data resolves and `window.print()` is gated on
 * the resolved order, same auto-print + print-CSS pattern as the invoice view.
 */
export function PackingSlipView({ orderId, autoPrint }: PackingSlipViewProps) {
    const locale = useLocale() as Locale;
    const t = useTranslations("Orders.print");
    const tDetail = useTranslations("Orders.detail");
    const tCommon = useTranslations("Common");
    const { data: order, isPending, refetch } = useOrder(orderId);

    useEffect(() => {
        if (!autoPrint || order === undefined) return;
        const timer = window.setTimeout(() => window.print(), 200);
        return () => window.clearTimeout(timer);
    }, [autoPrint, order]);

    /** A non-numeric route id leaves the query disabled (pending forever), so it falls through to not-found. */
    if (isPending && orderId > 0) return <PrintSkeleton />;
    if (order === undefined) {
        return (
            <section className="mx-auto flex max-w-3xl flex-col gap-3 p-10 text-center">
                <p className="text-muted-foreground text-sm">{tDetail("notFound")}</p>
                <Button variant="outline" size="sm" onClick={() => refetch()} className="self-center">
                    {tCommon("retry")}
                </Button>
            </section>
        );
    }

    return (
        <div className="mx-auto flex max-w-3xl flex-col gap-3">
            <PrintToolbar orderId={order.id} />
            <article className="flex flex-col gap-8 bg-white p-10 text-black print:p-0">
                <style>{`@media print { @page { margin: 16mm; } .no-print { display: none !important; } body { background: white !important; } }`}</style>
                <SellerBlock locale={locale} />
                <header className="flex items-start justify-between gap-4 border-black/10 border-b pb-6">
                    <div>
                        <h1 className="font-semibold text-2xl">{t("packingSlip")}</h1>
                        <p className="text-black/60 text-sm">
                            {t("issuedAt")}: {formatDateTime(new Date().toISOString(), locale)}
                        </p>
                    </div>
                    <div className="flex flex-col items-end gap-1 text-end">
                        <p className="font-semibold text-lg">#{formatOrderNumber(order.orderNumber, locale)}</p>
                        <p className="text-black/60 text-sm">{formatDateTime(order.createdAt, locale)}</p>
                        <OrderBarcode
                            value={String(order.orderNumber)}
                            label={t("barcodeLabel", { number: formatOrderNumber(order.orderNumber, locale) })}
                        />
                    </div>
                </header>

                <section className="grid grid-cols-2 gap-6 text-sm" data-testid="packing-shipping">
                    <div className="flex flex-col gap-0.5">
                        <h3 className="mb-1 font-semibold text-xs">{t("shippingMethod")}</h3>
                        <p>{shippingMethodName(order, locale) || "—"}</p>
                    </div>
                    {order.paymentStatus === "awaiting_collection" && (
                        <div className="flex flex-col gap-0.5">
                            <h3 className="mb-1 font-semibold text-xs">{t("paymentMethod")}</h3>
                            <p className="font-semibold">{t("codDue", { amount: formatMoney(order.grandTotal, locale) })}</p>
                        </div>
                    )}
                </section>

                <section className="text-sm">
                    <h3 className="mb-2 font-semibold text-xs">{t("shipTo")}</h3>
                    <p className="font-medium">
                        <AddressName address={order.shippingAddress} />
                    </p>
                    <p>
                        <UserText value={order.shippingAddress.addressLine1} locale={locale} digits />
                    </p>
                    {order.shippingAddress.addressLine2 && (
                        <p>
                            <UserText value={order.shippingAddress.addressLine2} locale={locale} digits />
                        </p>
                    )}
                    <AddressPlaqueUnit address={order.shippingAddress} locale={locale} className="block" />
                    <p className="text-black/70">
                        <AddressLocality address={order.shippingAddress} locale={locale} />
                    </p>
                    {order.shippingAddress.phone && (
                        <p className="text-black/70">
                            <LtrValue>{formatPhone(order.shippingAddress.phone, locale)}</LtrValue>
                        </p>
                    )}
                    {order.deliverySlot && (
                        <p
                            className="mt-2 rounded border border-black/30 px-2 py-1 font-semibold"
                            data-testid="packing-delivery-slot"
                        >
                            {t("deliverySlot")}: {formatSlotDay(order.deliverySlot.date, locale)}{" "}
                            <bdi dir="ltr">{formatSlotWindow(order.deliverySlot, locale)}</bdi>
                        </p>
                    )}
                </section>

                {order.customerNote !== null && (
                    <section className="rounded border border-black/30 px-3 py-2 text-sm" data-testid="packing-customer-note">
                        <h3 className="mb-1 font-semibold text-xs">{t("customerNote")}</h3>
                        <p className="whitespace-pre-wrap">{order.customerNote}</p>
                    </section>
                )}

                <table className="w-full border-collapse text-sm">
                    <thead>
                        <tr className="border-black/20 border-b text-start">
                            <th className="py-2 text-start">{t("item")}</th>
                            <th className="py-2 ps-4 text-end">{t("quantity")}</th>
                        </tr>
                    </thead>
                    <tbody>
                        {order.lineItems.map((line) => (
                            <tr key={line.id} className="border-black/5 border-b">
                                <td className="py-2">
                                    <div className="font-medium">
                                        <UserText value={line.name[locale]} />
                                    </div>
                                    {line.variantLabel && (
                                        <div className="font-medium text-black/80 text-xs">{line.variantLabel}</div>
                                    )}
                                    {line.sku && (
                                        <div className="text-black/60 text-xs">
                                            <bdi dir="ltr">{line.sku}</bdi>
                                        </div>
                                    )}
                                </td>
                                <td className="py-2 ps-4 text-end tabular-nums">{formatNumber(line.quantity, locale)}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </article>
        </div>
    );
}

/** The order number as a Code 128 barcode (inline SVG, 2px per module) for the courier's scanner. */
function OrderBarcode({ value, label }: { value: string; label: string }) {
    const { bars, modules } = code128Bars(value);
    const quiet = 10;
    const width = modules + quiet * 2;
    return (
        <svg
            role="img"
            aria-label={label}
            viewBox={`0 0 ${width} 40`}
            width={width * 1.5}
            height={40}
            className="mt-1"
            shapeRendering="crispEdges"
            data-testid="order-barcode"
        >
            <rect width={width} height={40} fill="#fff" />
            {bars.map(([x, w]) => (
                <rect key={x} x={x + quiet} y={0} width={w} height={40} fill="#000" />
            ))}
        </svg>
    );
}

/** Print-page loading placeholder — mirrors the packing slip's header / address / table layout. */
function PrintSkeleton() {
    return (
        <div className="mx-auto flex max-w-3xl flex-col gap-8 p-10">
            <div className="flex items-start justify-between gap-4 border-black/10 border-b pb-6">
                <Skeleton className="h-9 w-44" />
                <Skeleton className="h-9 w-28" />
            </div>
            <Skeleton className="h-24 w-64" />
            <div className="flex flex-col gap-2">
                <Skeleton className="h-6 w-full" />
                <Skeleton className="h-6 w-full" />
                <Skeleton className="h-6 w-full" />
            </div>
        </div>
    );
}
