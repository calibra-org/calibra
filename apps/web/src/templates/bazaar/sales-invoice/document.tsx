"use client";

import { FileText, MessageSquareText, Package, Store, UserRound } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { formatAddressLine } from "#/lib/address";
import type { SalesInvoiceController, useSalesInvoiceText } from "#/lib/client/use-sales-invoice";
import { formatDate, localDigits } from "#/lib/format";
import { routes } from "#/lib/routes";
import { buyerName, formatPercent, formatQuantity, phoneHref, salesInvoiceTotalRows } from "#/lib/sales-invoice/document";
import type { PublicSalesInvoice } from "#/lib/sales-invoice/view-state";
import { cn } from "#/templates/bazaar/lib/cn";

import { CheckoutSection } from "../checkout/section";
import { Amount } from "../ui/amount";
import { Badge } from "../ui/badge";
import { Countdown } from "../ui/countdown";
import { ShopLink } from "../ui/link";

type Text = ReturnType<typeof useSalesInvoiceText>;
type Line = PublicSalesInvoice["lines"][number];

/** A label and its value on one row; left out when the document does not have it. `ltr`: codes and phones. */
function Fact({ label, children, ltr = false }: { label: string; children: ReactNode; ltr?: boolean }) {
    if (children === null || children === undefined || children === "") return null;
    return (
        <div className="flex min-w-0 gap-2">
            <dt className="shrink-0 text-muted-foreground">{label}:</dt>
            <dd className="min-w-0 break-words text-foreground">{ltr ? <bdi dir="ltr">{children}</bdi> : children}</dd>
        </div>
    );
}

/** Which paper this is, its number and state, when it was issued and how long it can be paid. */
export function DocumentHeader({
    invoice,
    shopName,
    text,
    controller,
}: {
    invoice: PublicSalesInvoice;
    shopName: string;
    text: Text;
    controller: SalesInvoiceController;
}) {
    const t = useTranslations("salesInvoice");
    const locale = useLocale();
    const { view, endsAt } = controller;
    const counting = view.phase === "payable" && invoice.expires_at !== null;
    return (
        <header className="-mx-4 border-b-8 border-band px-4 pb-5 lg:mx-0 lg:rounded-tile lg:border lg:border-divider lg:p-5">
            <div className="flex items-start gap-3">
                <span
                    aria-hidden="true"
                    className="grid size-11 shrink-0 place-items-center rounded-card bg-accent-soft text-accent-ink"
                >
                    <FileText className="size-5.5" strokeWidth={1.8} />
                </span>
                <div className="min-w-0 flex-1">
                    <p className="truncate text-body-sm text-muted-foreground">{shopName}</p>
                    <h1 className="text-title font-extrabold text-foreground">
                        {text.title} {text.number}
                    </h1>
                    {text.basedOn ? <p className="text-body-sm text-muted-foreground">{text.basedOn}</p> : null}
                </div>
                <Badge tone={text.state.tone} size="sm">
                    {text.state.label}
                </Badge>
            </div>
            <dl className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-body-sm">
                <Fact label={t("issuedAt")}>{formatDate(invoice.issued_at, locale)}</Fact>
                {view.phase === "payable" || view.phase === "expired" ? (
                    <Fact label={t("validUntil")}>{formatDate(invoice.expires_at, locale, true)}</Fact>
                ) : null}
                {counting ? (
                    <div className="flex h-7 items-center gap-2">
                        <dt className="text-muted-foreground">{t("timeLeft")}:</dt>
                        <dd>{endsAt === null ? null : <Countdown endsAt={endsAt} onExpire={controller.onExpire} />}</dd>
                    </div>
                ) : null}
            </dl>
        </header>
    );
}

/** The row's name (a link while its product is published), its variant, note and «ناموجود» tag. */
function LineName({ line, unavailable }: { line: Line; unavailable: boolean }) {
    const t = useTranslations("salesInvoice");
    const locale = useLocale();
    const variant = line.variant_terms.map(({ attribute, term }) => `${attribute}: ${term}`).join("، ");
    return (
        <div className="min-w-0 space-y-0.5">
            <p className="font-bold break-words text-foreground">
                {line.product_slug ? (
                    <ShopLink href={routes.product.generate({ slug: line.product_slug })} className="hover:text-accent-ink">
                        {line.name}
                    </ShopLink>
                ) : (
                    line.name
                )}
                {unavailable ? (
                    <Badge tone="danger" className="ms-2 align-middle">
                        {t("unavailableTag")}
                    </Badge>
                ) : null}
            </p>
            {variant ? <p className="text-body-sm text-muted-foreground">{localDigits(variant, locale)}</p> : null}
            {line.note ? <p className="text-body-sm break-words text-muted-foreground">{line.note}</p> : null}
        </div>
    );
}

/** The rows: cards on phones, a table from `md`. Every amount is the API's; none is added up here. */
export function DocumentLines({ invoice, unavailable }: { invoice: PublicSalesInvoice; unavailable: number[] }) {
    const t = useTranslations("salesInvoice");
    const locale = useLocale();
    const discounted = invoice.lines.some((line) => line.line_discount > 0);
    const gone = (line: Line) => unavailable.includes(line.id);
    const quantity = (line: Line) => `${formatQuantity(line.quantity_milli, locale)}${line.unit ? ` ${line.unit}` : ""}`;
    const head = "px-2 pb-2 text-start font-medium first:ps-0 last:pe-0 last:text-end";
    const cell = "px-2 py-3 align-top first:ps-0 last:pe-0 last:text-end";
    return (
        <CheckoutSection id="invoice-items" title={t("items")} icon={Package}>
            <ul className="divide-y divide-divider md:hidden">
                {invoice.lines.map((line) => (
                    <li key={line.id} className="space-y-2 py-3 first:pt-0 last:pb-0">
                        <LineName line={line} unavailable={gone(line)} />
                        <div className="flex items-baseline justify-between gap-3 text-body-sm">
                            <span className="text-muted-foreground">
                                {t("quantityTimes", { quantity: quantity(line) })} <Amount value={line.unit_price} />
                            </span>
                            <Amount value={line.net} className="text-body font-bold text-foreground" />
                        </div>
                        {line.line_discount > 0 || (invoice.tax_enabled && line.tax > 0) ? (
                            <dl className="flex flex-wrap gap-x-4 gap-y-1 text-body-sm">
                                {line.line_discount > 0 ? (
                                    <Fact label={t("discount")}>
                                        <Amount value={line.line_discount} />
                                    </Fact>
                                ) : null}
                                {invoice.tax_enabled && line.tax > 0 ? (
                                    <Fact label={t("taxPercent", { percent: formatPercent(line.tax_rate_bp, locale) })}>
                                        <Amount value={line.tax} />
                                    </Fact>
                                ) : null}
                            </dl>
                        ) : null}
                    </li>
                ))}
            </ul>
            <table className="hidden w-full text-body-sm md:table">
                <thead className="border-b border-divider text-muted-foreground">
                    <tr>
                        <th scope="col" className={head}>
                            {t("item")}
                        </th>
                        <th scope="col" className={head}>
                            {t("quantity")}
                        </th>
                        <th scope="col" className={head}>
                            {t("unitPrice")}
                        </th>
                        {discounted ? (
                            <th scope="col" className={head}>
                                {t("discount")}
                            </th>
                        ) : null}
                        {invoice.tax_enabled ? (
                            <th scope="col" className={head}>
                                {t("tax")}
                            </th>
                        ) : null}
                        <th scope="col" className={head}>
                            {t("net")}
                        </th>
                    </tr>
                </thead>
                <tbody className="divide-y divide-divider">
                    {invoice.lines.map((line) => (
                        <tr key={line.id}>
                            <td className={cn(cell, "w-full text-body")}>
                                <LineName line={line} unavailable={gone(line)} />
                            </td>
                            <td className={cn(cell, "whitespace-nowrap")}>{quantity(line)}</td>
                            <td className={cn(cell, "whitespace-nowrap")}>
                                <Amount value={line.unit_price} />
                            </td>
                            {discounted ? (
                                <td className={cn(cell, "whitespace-nowrap")}>
                                    {line.line_discount > 0 ? <Amount value={line.line_discount} /> : "—"}
                                </td>
                            ) : null}
                            {invoice.tax_enabled ? (
                                <td className={cn(cell, "whitespace-nowrap")}>
                                    {line.tax > 0 ? <Amount value={line.tax} /> : "—"}
                                </td>
                            ) : null}
                            <td className={cn(cell, "whitespace-nowrap font-bold text-foreground")}>
                                <Amount value={line.net} />
                            </td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </CheckoutSection>
    );
}

/** The API's totals, row by row, and the payable amount. */
export function DocumentTotals({ invoice }: { invoice: PublicSalesInvoice }) {
    const t = useTranslations("salesInvoice.totals");
    return (
        <dl className="space-y-2.5 text-body">
            {salesInvoiceTotalRows(invoice).map((row) => (
                <div key={row.key} className="flex items-baseline justify-between gap-4">
                    <dt className="min-w-0 break-words text-muted-foreground">{row.label ?? t(row.key)}</dt>
                    <dd className="shrink-0">
                        {row.key === "shipping" && row.amount === 0 ? (
                            <span className="font-bold text-success-ink">{t("free")}</span>
                        ) : (
                            <Amount
                                value={row.amount}
                                negative={row.key === "discount"}
                                className={row.key === "discount" ? "font-bold text-sale-ink" : "font-medium text-foreground"}
                            />
                        )}
                    </dd>
                </div>
            ))}
            <div className="flex items-baseline justify-between gap-4 border-t border-divider pt-3">
                <dt className="font-bold text-foreground">{t(invoice.state === "paid" ? "paid" : "payable")}</dt>
                <dd>
                    <Amount value={invoice.totals.grand_total} size="md" />
                </dd>
            </div>
        </dl>
    );
}

/** The buyer, and where the goods go. Phones and national codes arrive masked: links get forwarded. */
export function DocumentBuyer({ invoice }: { invoice: PublicSalesInvoice }) {
    const t = useTranslations("salesInvoice");
    const locale = useLocale();
    const { buyer, address } = invoice;
    const digits = (value: string | null) => (value ? localDigits(value, locale) : null);
    return (
        <CheckoutSection id="invoice-buyer" title={t("buyer")} icon={UserRound}>
            <dl className="grid gap-2 text-body sm:grid-cols-2">
                <div className="font-bold text-foreground sm:col-span-2">
                    <dt className="sr-only">{t("buyer")}</dt>
                    <dd>{buyerName(buyer)}</dd>
                </div>
                <Fact label={t("phone")} ltr>
                    {digits(buyer.phone_masked)}
                </Fact>
                <Fact label={t("nationalCode")} ltr>
                    {digits(buyer.national_code_masked)}
                </Fact>
                <Fact label={t("nationalId")} ltr>
                    {digits(buyer.company_national_id)}
                </Fact>
                <Fact label={t("economicCode")} ltr>
                    {digits(buyer.economic_code)}
                </Fact>
                <Fact label={t("registrationNumber")} ltr>
                    {digits(buyer.registration_number)}
                </Fact>
                <Fact label={t("postalCode")} ltr>
                    {digits(buyer.postal_code)}
                </Fact>
            </dl>
            {address ? (
                <dl className="mt-4 grid gap-2 border-t border-divider pt-4 text-body">
                    <Fact label={t("deliveryAddress")}>
                        {localDigits(
                            formatAddressLine(
                                { id: "", ...address },
                                address.region,
                                { plaque: t("plaque"), unit: t("unit") },
                                locale,
                            ),
                            locale,
                        )}
                    </Fact>
                    <Fact label={t("postalCode")} ltr>
                        {digits(address.postcode)}
                    </Fact>
                    <Fact label={t("recipient")}>
                        {address.recipient_name}
                        {address.recipient_phone_masked ? (
                            <>
                                {" · "}
                                <bdi dir="ltr">{digits(address.recipient_phone_masked)}</bdi>
                            </>
                        ) : null}
                    </Fact>
                </dl>
            ) : null}
        </CheckoutSection>
    );
}

/** What the shop wrote to the customer. */
export function DocumentNote({ note }: { note: string }) {
    const t = useTranslations("salesInvoice");
    return (
        <CheckoutSection id="invoice-note" title={t("note")} icon={MessageSquareText}>
            <p className="text-body leading-7 break-words whitespace-pre-line text-foreground">{note}</p>
        </CheckoutSection>
    );
}

/** The shop's legal details as printed on the document, and its terms. */
export function DocumentSeller({ invoice, shopName }: { invoice: PublicSalesInvoice; shopName: string }) {
    const t = useTranslations("salesInvoice");
    const locale = useLocale();
    const { seller } = invoice;
    const digits = (value: string | null) => (value ? localDigits(value, locale) : null);
    const tel = phoneHref(seller.phone);
    return (
        <CheckoutSection id="invoice-seller" title={t("seller")} icon={Store} className="border-b-0 lg:border-b">
            <dl className="grid gap-2 text-body sm:grid-cols-2">
                <div className="font-bold text-foreground sm:col-span-2">
                    <dt className="sr-only">{t("seller")}</dt>
                    <dd>{seller.name ?? shopName}</dd>
                </div>
                <Fact label={t("nationalId")} ltr>
                    {digits(seller.national_id)}
                </Fact>
                <Fact label={t("economicCode")} ltr>
                    {digits(seller.economic_code)}
                </Fact>
                <Fact label={t("registrationNumber")} ltr>
                    {digits(seller.registration_number)}
                </Fact>
                <Fact label={t("postalCode")} ltr>
                    {digits(seller.postal_code)}
                </Fact>
                {seller.phone ? (
                    <Fact label={t("sellerPhone")} ltr>
                        {tel ? (
                            <a href={tel} className="text-accent-ink hover:underline">
                                {digits(seller.phone)}
                            </a>
                        ) : (
                            digits(seller.phone)
                        )}
                    </Fact>
                ) : null}
                {seller.address ? (
                    <div className="sm:col-span-2">
                        <Fact label={t("address")}>{digits(seller.address)}</Fact>
                    </div>
                ) : null}
            </dl>
            {seller.footer_note ? (
                <p className="mt-4 border-t border-divider pt-4 text-body-sm leading-6 break-words whitespace-pre-line text-muted-foreground">
                    {seller.footer_note}
                </p>
            ) : null}
        </CheckoutSection>
    );
}
