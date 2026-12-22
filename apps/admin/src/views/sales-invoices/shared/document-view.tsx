"use client";

import { formatQuantity } from "@raayti/invoicing";
import type { Locale } from "@raayti/shared/i18n";
import { useLocale, useTranslations } from "next-intl";

import { KeyValue, KeyValueList } from "#/components/record/key-value-list";
import { RecordCard } from "#/components/record/record-card";
import { formatPhone } from "#/lib/customer-display";
import { formatMoney, formatPercent } from "#/lib/format";
import type { SalesInvoice, SalesInvoiceVersion } from "#/lib/queries/sales-invoices";
import { localDigits } from "#/views/orders/shared/address-parts";

import { buyerName } from "./invoice-display";

/** The parts a stored document and one of its snapshots share. */
export type InvoiceContent = Pick<
    SalesInvoiceVersion,
    "kind" | "buyer" | "address" | "shipping" | "discount" | "tax_enabled" | "prices_include_tax" | "notes_customer" | "totals"
> & { lines: (SalesInvoiceVersion["lines"][number] | SalesInvoice["lines"][number])[] };

/** A document as the customer saw it, read-only: a paid or cancelled one, or an earlier version (§6.5). */
export function InvoiceBuyerView({ content }: { content: InvoiceContent }) {
    const t = useTranslations("SalesInvoices.customer");
    const locale = useLocale() as Locale;
    const { buyer } = content;
    const code = (value: string | null) =>
        value === null ? null : (
            <bdi dir="ltr" className="tabular-nums">
                {localDigits(value, locale)}
            </bdi>
        );
    const rows = [
        [t("phone"), buyer.phone === null ? null : <bdi dir="ltr">{formatPhone(buyer.phone, locale)}</bdi>],
        [t("nationalCode"), code(buyer.national_code)],
        [t("companyNationalId"), code(buyer.company_national_id)],
        [t("economicCode"), code(buyer.economic_code)],
        [t("registrationNumber"), code(buyer.registration_number)],
        [t("postalCode"), code(buyer.postal_code)],
    ] as const;
    return (
        <RecordCard title={t("title")}>
            <KeyValueList>
                <KeyValue label={t("name")} value={buyerName(buyer) ?? t("unnamed")} />
                {rows.map(([label, value]) => (value === null ? null : <KeyValue key={label} label={label} value={value} />))}
            </KeyValueList>
        </RecordCard>
    );
}

export function InvoiceLinesView({ content }: { content: InvoiceContent }) {
    const t = useTranslations("SalesInvoices.lines");
    const locale = useLocale() as Locale;
    return (
        <RecordCard title={t("title")}>
            <ul className="-my-1 flex flex-col divide-y divide-border-subtle">
                {content.lines.map((line) => (
                    <li key={line.position} className="flex items-start justify-between gap-3 py-2.5 text-ui">
                        <span className="flex min-w-0 flex-col gap-0.5">
                            <bdi className="font-medium text-foreground">{line.name}</bdi>
                            <span className="flex flex-wrap gap-x-2 text-meta text-muted-foreground">
                                {line.variant_terms.length === 0 ? null : (
                                    <bdi>{line.variant_terms.map((term) => term.term).join(" / ")}</bdi>
                                )}
                                <span className="tabular-nums">
                                    {formatQuantity(line.quantity_milli, locale)} {line.unit} ×{" "}
                                    {formatMoney(line.unit_price, locale)}
                                </span>
                                {line.line_discount > 0 ? (
                                    <span>{t("discountOf", { amount: formatMoney(line.line_discount, locale) })}</span>
                                ) : null}
                                {content.tax_enabled && line.tax_rate_bp > 0 ? (
                                    <span>{t("taxOf", { rate: formatPercent(line.tax_rate_bp / 100, locale) })}</span>
                                ) : null}
                            </span>
                            {line.note === null ? null : <bdi className="text-meta text-muted-foreground">{line.note}</bdi>}
                        </span>
                        <span className="shrink-0 font-medium text-foreground tabular-nums">
                            {formatMoney(line.total, locale)}
                        </span>
                    </li>
                ))}
            </ul>
        </RecordCard>
    );
}

export function InvoiceShippingView({ content }: { content: InvoiceContent }) {
    const t = useTranslations("SalesInvoices.shipping");
    const locale = useLocale() as Locale;
    const { shipping, address } = content;
    if (shipping.mode === "none") return null;
    const line =
        address === null
            ? null
            : [
                  address.region ?? address.region_text,
                  address.city,
                  address.address_line_1,
                  address.address_line_2,
                  address.plaque ? t("plaque", { value: address.plaque }) : null,
                  address.unit ? t("unit", { value: address.unit }) : null,
              ]
                  .filter(Boolean)
                  .join("، ");
    return (
        <RecordCard title={t("title")}>
            <KeyValueList>
                <KeyValue
                    label={shipping.title || t("cost")}
                    value={<span className="tabular-nums">{formatMoney(shipping.amount, locale)}</span>}
                />
                {address === null ? (
                    <KeyValue label={t("address")} value={t("addressByCustomer")} />
                ) : (
                    <>
                        <KeyValue label={t("recipient")} value={<bdi>{address.recipient_name}</bdi>} />
                        <KeyValue label={t("address")} value={<bdi>{localDigits(line ?? "", locale)}</bdi>} />
                    </>
                )}
            </KeyValueList>
        </RecordCard>
    );
}

/** The notes of a stored document; a version only knows the customer's one. */
export function InvoiceNotesView({ customer, internal = null }: { customer: string | null; internal?: string | null }) {
    const t = useTranslations("SalesInvoices.notes");
    if (customer === null && internal === null) return null;
    return (
        <RecordCard title={t("title")}>
            {customer === null ? null : <Note label={t("customer")} text={customer} />}
            {internal === null ? null : <Note label={t("internal")} text={internal} />}
        </RecordCard>
    );
}

function Note({ label, text }: { label: string; text: string }) {
    return (
        <div className="flex flex-col gap-1 text-ui">
            <span className="text-meta text-muted-foreground">{label}</span>
            <p className="whitespace-pre-line text-foreground" dir="auto">
                {text}
            </p>
        </div>
    );
}
