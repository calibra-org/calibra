"use client";

import type { Locale } from "@calibra/shared/i18n";
import { useLocale, useTranslations } from "next-intl";
import { useEffect } from "react";

import { Button } from "#/components/ui/button";
import { Skeleton } from "#/components/ui/skeleton";
import { formatCountry, formatDateTime, formatMoney, formatNumber, formatOrderNumber } from "#/lib/format";
import { useBranding } from "#/lib/queries/branding";
import { useGeneralSettings } from "#/lib/queries/general-settings";
import { useOrder } from "#/lib/queries/orders";
import type { AdminOrder } from "#/lib/types";
import { AddressLocality, AddressName, LtrValue, UserText } from "#/views/orders/shared/address-parts";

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
            <div className="no-print flex justify-end">
                <Button onClick={() => window.print()}>{t("print")}</Button>
            </div>
            <article className="flex flex-col gap-8 bg-white p-10 text-black print:p-0">
                <style>{`@media print { @page { margin: 16mm; } .no-print { display: none !important; } body { background: white !important; } }`}</style>
                <SellerBlock locale={locale} />
                <header className="flex items-start justify-between gap-4 border-black/10 border-b pb-6">
                    <div>
                        <h1 className="font-bold text-2xl">{t("invoice")}</h1>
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

                <table className="w-full border-collapse text-sm">
                    <thead>
                        <tr className="border-black/20 border-b text-start">
                            <th className="py-2 text-start">{t("item")}</th>
                            <th className="py-2 text-end">{t("quantity")}</th>
                            <th className="py-2 text-end">{t("unit")}</th>
                            <th className="py-2 text-end">{t("total")}</th>
                        </tr>
                    </thead>
                    <tbody>
                        {order.lineItems.map((line) => (
                            <tr key={line.id} className="border-black/5 border-b align-top">
                                <td className="py-2">
                                    <div className="font-medium">
                                        <UserText value={line.name[locale]} />
                                    </div>
                                    {line.sku && <div className="font-mono text-black/60 text-xs">{line.sku}</div>}
                                </td>
                                <td className="py-2 text-end tabular-nums">{formatNumber(line.quantity, locale)}</td>
                                <td className="py-2 text-end tabular-nums">{formatMoney(line.unitPrice, locale)}</td>
                                <td className="py-2 text-end font-medium tabular-nums">{formatMoney(line.total, locale)}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>

                <aside className="ms-auto flex w-72 flex-col gap-1 text-sm">
                    <Row label={t("subtotal")} value={formatMoney(order.itemsTotal, locale)} />
                    <Row label={t("shipping")} value={formatMoney(order.shippingTotal, locale)} />
                    <Row label={t("tax")} value={formatMoney(order.taxTotal, locale)} />
                    {order.discountTotal > 0 && <Row label={t("discount")} value={formatMoney(-order.discountTotal, locale)} />}
                    <hr className="my-2 border-black/20" />
                    <Row label={t("grandTotal")} value={formatMoney(order.grandTotal, locale)} emphasis />
                </aside>

                <p className="border-black/10 border-t pt-4 text-black/60 text-xs">{t("thankYou")}</p>
            </article>
        </div>
    );
}

/** Store identity (logo, name, address) from the Branding and General settings — the seller block of the invoice. */
function SellerBlock({ locale }: { locale: Locale }) {
    const { data: branding } = useBranding();
    const { data: general } = useGeneralSettings();
    const address = general?.store_address;
    const separator = locale === "fa" ? "، " : ", ";
    const line = address
        ? [address.address_1, address.address_2, address.city, formatCountry(address.country, locale)]
              .filter((part): part is string => Boolean(part))
              .join(separator)
        : "";
    if (!branding?.name && line === "") return null;
    return (
        <div className="flex items-center gap-3">
            {branding?.logo?.url ? (
                // oxlint-disable-next-line nextjs/no-img-element -- printed store logo from the media CDN; next/image adds nothing on a print sheet
                <img src={branding.logo.url} alt="" className="size-12 rounded object-contain" />
            ) : null}
            <div className="flex flex-col text-sm">
                {branding?.name ? <span className="font-semibold text-base">{branding.name}</span> : null}
                {line !== "" ? <span className="text-black/70">{line}</span> : null}
                {address?.postcode ? (
                    <span className="text-black/70">
                        <LtrValue>{address.postcode}</LtrValue>
                    </span>
                ) : null}
            </div>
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
            <h3 className="mb-2 font-semibold text-xs uppercase tracking-wide">{title}</h3>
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
            <p className="text-black/70">
                <AddressLocality address={address} locale={locale} />
            </p>
            {address.phone && (
                <p className="text-black/70">
                    <LtrValue>{address.phone}</LtrValue>
                </p>
            )}
        </div>
    );
}
