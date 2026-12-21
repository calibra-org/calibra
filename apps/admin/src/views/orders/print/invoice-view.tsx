"use client";

import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { Button } from "#/components/ui/button";
import { Skeleton } from "#/components/ui/skeleton";
import { formatPhone } from "#/lib/customer-display";
import { formatDateTime, formatMoney, formatNumber, formatOrderNumber } from "#/lib/format";
import { useOrder } from "#/lib/queries/orders";
import { useShopSlug } from "#/lib/shop/shop-context";
import type { AdminOrder } from "#/lib/types";
import { AddressLocality, AddressName, AddressPlaqueUnit, LtrValue, UserText } from "#/views/orders/shared/address-parts";
import { paymentMethodName, shippingMethodName } from "#/views/orders/shared/order-labels";
import { fetchInvoicePdf, InvoicePdfError } from "#/views/sales-invoices/shared/fetch-pdf";

import { PrintToolbar, SellerBlock } from "./print-chrome";

/**
 * An order paid through a sales invoice prints that document (its frozen PDF with the seller block and
 * stamp), never a second invoice drawn from the order. Every print path (the order page, a row, bulk,
 * the palette) lands on this route, so the switch lives here once (`docs/invoices.md` §4.7).
 */
function SalesInvoiceDocument({ invoiceId }: { invoiceId: number }) {
    const t = useTranslations("Orders.print");
    const tCommon = useTranslations("Common");
    const shop = useShopSlug();
    const [failure, setFailure] = useState<string | null>(null);
    const [attempt, setAttempt] = useState(0);
    useEffect(() => {
        fetchInvoicePdf(invoiceId, shop).then(
            (url) => window.location.replace(url),
            (error: unknown) =>
                setFailure(error instanceof InvoicePdfError && error.message !== "" ? error.message : t("documentFailed")),
        );
    }, [invoiceId, shop, t, attempt]);
    const retry = () => {
        setFailure(null);
        setAttempt((count) => count + 1);
    };
    if (failure === null) return <PrintSkeleton />;
    return (
        <section className="mx-auto flex max-w-3xl flex-col gap-3 p-10 text-center" data-testid="print-document-failed">
            <p className="text-muted-foreground text-sm">{failure}</p>
            <Button variant="outline" size="sm" onClick={retry} className="self-center">
                {tCommon("retry")}
            </Button>
        </section>
    );
}

interface InvoiceViewProps {
    orderId: number;
    autoPrint: boolean;
}

/**
 * Print-styled invoice. The order is fetched client-side through React Query; the print DOM is only
 * mounted once the data resolves, and `window.print()` (auto-fired when `?print=1` is in the URL)
 * is gated on the order being resolved so the browser never prints a skeleton. Layout is intentionally austere —
 * body uses white, monospaced numbers stay tabular, and the only on-screen chrome (the print
 * button) is hidden by `@media print`.
 */
export function InvoiceView({ orderId, autoPrint }: InvoiceViewProps) {
    const locale = useLocale() as Locale;
    const t = useTranslations("Orders.print");
    const tDetail = useTranslations("Orders.detail");
    const tCommon = useTranslations("Common");
    const tPayment = useTranslations("PaymentStatus");
    const { data: order, isPending, refetch } = useOrder(orderId);

    useEffect(() => {
        if (!autoPrint || order === undefined || order.salesInvoice) return;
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

    if (order.salesInvoice) return <SalesInvoiceDocument invoiceId={order.salesInvoice.id} />;

    return (
        <div className="mx-auto flex max-w-3xl flex-col gap-3">
            <PrintToolbar orderId={order.id} />
            <article className="flex flex-col gap-8 bg-white p-10 text-black print:p-0">
                <style>{`@media print { @page { margin: 16mm; } .no-print { display: none !important; } body { background: white !important; } }`}</style>
                <SellerBlock locale={locale} />
                <header className="flex items-start justify-between gap-4 border-black/10 border-b pb-6">
                    <div>
                        <h1 className="font-semibold text-2xl">{t("invoice")}</h1>
                        <p className="text-black/60 text-sm">
                            {t("issuedAt")}: {formatDateTime(new Date().toISOString(), locale)}
                        </p>
                    </div>
                    <div className="text-end">
                        <p className="font-semibold text-lg">#{formatOrderNumber(order.orderNumber, locale)}</p>
                        <p className="text-black/60 text-sm">{formatDateTime(order.createdAt, locale)}</p>
                    </div>
                </header>

                <section className="grid grid-cols-2 gap-6 text-sm">
                    <Address title={t("billTo")} address={order.billingAddress} />
                    <Address title={t("shipTo")} address={order.shippingAddress} />
                </section>

                <section className="grid grid-cols-2 gap-6 text-sm" data-testid="invoice-payment">
                    <div className="flex flex-col gap-0.5">
                        <h3 className="mb-1 font-semibold text-xs">{t("paymentMethod")}</h3>
                        <p>{paymentMethodName(order, locale) || "—"}</p>
                        <p className="text-black/70">{tPayment(`label.${order.paymentStatus}`)}</p>
                    </div>
                    <div className="flex flex-col gap-0.5">
                        <h3 className="mb-1 font-semibold text-xs">{t("shippingMethod")}</h3>
                        <p>{shippingMethodName(order, locale) || "—"}</p>
                    </div>
                </section>

                <table className="w-full border-collapse text-sm">
                    <thead>
                        <tr className="border-black/20 border-b text-start">
                            <th className="py-2 text-start">{t("item")}</th>
                            <th className="py-2 ps-4 text-end">{t("quantity")}</th>
                            <th className="py-2 ps-4 text-end">{t("unit")}</th>
                            <th className="py-2 ps-4 text-end">{t("total")}</th>
                        </tr>
                    </thead>
                    <tbody>
                        {order.lineItems.map((line) => (
                            <tr key={line.id} className="border-black/5 border-b align-top">
                                <td className="py-2">
                                    <div className="font-medium">
                                        <UserText value={line.name[locale]} />
                                    </div>
                                    {line.variantLabel && <div className="text-black/70 text-xs">{line.variantLabel}</div>}
                                    {line.sku && (
                                        <div className="text-black/60 text-xs">
                                            <bdi dir="ltr">{line.sku}</bdi>
                                        </div>
                                    )}
                                </td>
                                <td className="py-2 ps-4 text-end tabular-nums">{formatNumber(line.quantity, locale)}</td>
                                <td className="py-2 ps-4 text-end tabular-nums">{formatMoney(line.unitPrice, locale)}</td>
                                <td className="py-2 ps-4 text-end font-medium tabular-nums">{formatMoney(line.total, locale)}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>

                <aside className="ms-auto flex w-72 flex-col gap-1 text-sm">
                    <Row label={t("subtotal")} value={formatMoney(order.itemsTotal, locale)} />
                    <Row label={t("shipping")} value={formatMoney(order.shippingTotal, locale)} />
                    {order.feeLines.map((fee) => (
                        <Row key={fee.id} label={fee.name} value={formatMoney(fee.total, locale)} />
                    ))}
                    {order.taxTotal > 0 && <Row label={t("tax")} value={formatMoney(order.taxTotal, locale)} />}
                    {order.discountTotal > 0 && <Row label={t("discount")} value={formatMoney(-order.discountTotal, locale)} />}
                    <hr className="my-2 border-black/20" />
                    <Row label={t("grandTotal")} value={formatMoney(order.grandTotal, locale)} emphasis />
                </aside>

                {order.paymentStatus === "awaiting_collection" && (
                    <p className="rounded border border-black/30 px-3 py-2 font-semibold text-sm" data-testid="invoice-cod-due">
                        {t("codDue", { amount: formatMoney(order.grandTotal, locale) })}
                    </p>
                )}

                <p className="border-black/10 border-t pt-4 text-black/60 text-xs">{t("thankYou")}</p>
            </article>
        </div>
    );
}

/** Print-page loading placeholder — mirrors the invoice's header / table / totals block layout. */
function PrintSkeleton() {
    return (
        <div className="mx-auto flex max-w-3xl flex-col gap-8 p-10">
            <div className="flex items-start justify-between gap-4 border-black/10 border-b pb-6">
                <Skeleton className="h-9 w-40" />
                <Skeleton className="h-9 w-28" />
            </div>
            <div className="grid grid-cols-2 gap-6">
                <Skeleton className="h-24 w-full" />
                <Skeleton className="h-24 w-full" />
            </div>
            <div className="flex flex-col gap-2">
                <Skeleton className="h-6 w-full" />
                <Skeleton className="h-6 w-full" />
                <Skeleton className="h-6 w-full" />
            </div>
            <Skeleton className="ms-auto h-28 w-72" />
        </div>
    );
}

function Row({ label, value, emphasis }: { label: string; value: string; emphasis?: boolean }) {
    return (
        <div className={`flex justify-between ${emphasis ? "font-semibold text-base" : ""}`}>
            <span>{label}</span>
            <span className="tabular-nums">{value}</span>
        </div>
    );
}

function Address({ title, address }: { title: string; address: AdminOrder["billingAddress"] }) {
    const locale = useLocale() as Locale;
    return (
        <div>
            <h3 className="mb-2 font-semibold text-xs">{title}</h3>
            <p className="font-medium">
                <AddressName address={address} />
            </p>
            {address.company && (
                <p>
                    <UserText value={address.company} />
                </p>
            )}
            <p>
                <UserText value={address.addressLine1} locale={locale} digits />
            </p>
            {address.addressLine2 && (
                <p>
                    <UserText value={address.addressLine2} locale={locale} digits />
                </p>
            )}
            <AddressPlaqueUnit address={address} locale={locale} className="block" />
            <p className="text-black/70">
                <AddressLocality address={address} locale={locale} />
            </p>
            {address.phone && (
                <p className="text-black/70">
                    <LtrValue>{formatPhone(address.phone, locale)}</LtrValue>
                </p>
            )}
        </div>
    );
}
