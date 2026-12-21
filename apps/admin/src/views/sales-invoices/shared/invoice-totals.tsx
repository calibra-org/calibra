"use client";

import type { InvoiceComputation } from "@raayti/invoicing";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";

import { formatMoney } from "#/lib/format";
import type { SalesInvoice } from "#/lib/queries/sales-invoices";

type Totals = Omit<InvoiceComputation, "lines">;

/** A stored document's totals in the money package's names. */
export function storedTotals(totals: SalesInvoice["totals"]): Totals {
    return {
        subtotal: totals.subtotal,
        lineDiscountTotal: totals.line_discount_total,
        discountTotal: totals.discount_total,
        taxTotal: totals.tax_total,
        shippingTotal: totals.shipping_total,
        grandTotal: totals.grand_total,
    };
}

/** The totals block: only the rows that say something, then «مبلغ قابل پرداخت». */
export function InvoiceTotals({
    totals,
    taxEnabled,
    pricesIncludeTax,
    hasShipping,
}: {
    totals: Totals;
    taxEnabled: boolean;
    pricesIncludeTax: boolean;
    hasShipping: boolean;
}) {
    const t = useTranslations("SalesInvoices.totals");
    const locale = useLocale() as Locale;
    const rows: [label: string, amount: number][] = [[t("lines"), totals.subtotal + totals.lineDiscountTotal]];
    if (totals.lineDiscountTotal > 0) rows.push([t("lineDiscounts"), -totals.lineDiscountTotal]);
    if (totals.discountTotal > 0) rows.push([t("documentDiscount"), -totals.discountTotal]);
    if (taxEnabled) rows.push([t(pricesIncludeTax ? "taxIncluded" : "tax"), totals.taxTotal]);
    if (hasShipping) rows.push([t("shipping"), totals.shippingTotal]);
    return (
        <dl className="flex flex-col gap-2 text-ui" data-testid="invoice-totals">
            {rows.map(([label, amount]) => (
                <div key={label} className="flex items-baseline justify-between gap-3">
                    <dt className="text-muted-foreground">{label}</dt>
                    <dd className="text-foreground tabular-nums">{formatMoney(amount, locale)}</dd>
                </div>
            ))}
            <div className="mt-1 flex flex-wrap items-baseline justify-between gap-x-3 border-border-subtle border-t pt-3">
                <dt className="font-medium text-foreground">{t("payable")}</dt>
                <dd className="ms-auto font-semibold text-foreground text-kpi tabular-nums" data-testid="invoice-payable">
                    {formatMoney(totals.grandTotal, locale)}
                </dd>
            </div>
        </dl>
    );
}
