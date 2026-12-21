"use client";

import { cn } from "@raayti/shared";
import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useEffect, useRef } from "react";

import { Price } from "#/components/money";
import { Badge, Card } from "#/components/ui/misc";
import { formatAddressLine } from "#/lib/address";
import { countdownFields } from "#/lib/client/countdown";
import { useCountdown } from "#/lib/client/use-countdown";
import { localDigits } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { routes } from "#/lib/routes";
import { buyerName, formatPercent, formatQuantity, phoneHref, salesInvoiceTotalRows } from "#/lib/sales-invoice/document";
import type { PublicSalesInvoice } from "#/lib/sales-invoice/view-state";

type Line = PublicSalesInvoice["lines"][number];

/** One titled card of the page. */
export function Section({ title, children }: { title: string; children: ReactNode }) {
    return (
        <Card className="p-4 sm:p-6">
            <h2 className="mb-4 text-base font-bold text-foreground">{title}</h2>
            {children}
        </Card>
    );
}

/** A label and its value on one row; left out when the document does not have it. `ltr`: codes and phones. */
export function Fact({ label, children, ltr = false }: { label: string; children: ReactNode; ltr?: boolean }) {
    if (children === null || children === undefined || children === "") return null;
    return (
        <div className="flex min-w-0 gap-2">
            <dt className="shrink-0 text-muted-foreground">{label}:</dt>
            <dd className="min-w-0 break-words text-foreground">{ltr ? <bdi dir="ltr">{children}</bdi> : children}</dd>
        </div>
    );
}

/**
 * The time left to pay, ticking on the browser's clock; blank until it is known, so the server never bakes
 * a stale time into the page. Calls `onExpire` once at the end.
 */
export function TimeLeft({ endsAt, onExpire }: { endsAt: number; onExpire: () => void }) {
    const locale = useLocale();
    const t = useTranslations("salesInvoice");
    const state = useCountdown(endsAt);
    const expired = useRef(false);
    useEffect(() => {
        if (state.state !== "expired" || expired.current) return;
        expired.current = true;
        onExpire();
    }, [state.state, onExpire]);
    if (state.state !== "running") return null;
    const { days, hh, mm, ss } = countdownFields(state.time);
    return (
        <span role="timer" aria-live="off" className="inline-flex items-center gap-1.5 font-bold text-accent-ink tabular-nums">
            {days > 0 ? <span>{t("days", { days, formatted: localDigits(days, locale) })}</span> : null}
            <bdi dir="ltr">{localDigits(`${hh}:${mm}:${ss}`, locale)}</bdi>
        </span>
    );
}

/** The row's name (a link while its product is published), its variant, note and «ناموجود» tag. */
function LineName({ line, unavailable }: { line: Line; unavailable: boolean }) {
    const t = useTranslations("salesInvoice");
    const locale = useLocale();
    const variant = line.variant_terms.map(({ attribute, term }) => `${attribute}: ${term}`).join("، ");
    return (
        <div className="min-w-0 space-y-0.5">
            <p className="font-semibold break-words text-foreground">
                {line.product_slug ? (
                    <Link href={routes.product.generate({ slug: line.product_slug })} className="hover:text-accent-ink">
                        {line.name}
                    </Link>
                ) : (
                    line.name
                )}
                {unavailable ? (
                    <Badge tone="danger" className="ms-2">
                        {t("unavailableTag")}
                    </Badge>
                ) : null}
            </p>
            {variant ? <p className="text-xs text-muted-foreground">{localDigits(variant, locale)}</p> : null}
            {line.note ? <p className="text-xs break-words text-muted-foreground">{line.note}</p> : null}
        </div>
    );
}

/** The rows: stacked on phones, a table from `md`. Every amount is the API's; none is added up here. */
export function DocumentLines({ invoice, unavailable }: { invoice: PublicSalesInvoice; unavailable: number[] }) {
    const t = useTranslations("salesInvoice");
    const locale = useLocale();
    const discounted = invoice.lines.some((line) => line.line_discount > 0);
    const gone = (line: Line) => unavailable.includes(line.id);
    const quantity = (line: Line) => `${formatQuantity(line.quantity_milli, locale)}${line.unit ? ` ${line.unit}` : ""}`;
    const head = "px-2 pb-2 text-start font-medium first:ps-0 last:pe-0 last:text-end";
    const cell = "px-2 py-3 align-top whitespace-nowrap first:ps-0 last:pe-0 last:text-end";
    return (
        <Section title={t("items")}>
            <ul className="divide-y divide-border text-sm md:hidden">
                {invoice.lines.map((line) => (
                    <li key={line.id} className="space-y-2 py-3 first:pt-0 last:pb-0">
                        <LineName line={line} unavailable={gone(line)} />
                        <div className="flex items-baseline justify-between gap-3">
                            <span className="text-muted-foreground">
                                {t("quantityTimes", { quantity: quantity(line) })} <Price value={line.unit_price} />
                            </span>
                            <Price value={line.net} className="font-bold text-foreground" />
                        </div>
                        {line.line_discount > 0 || (invoice.tax_enabled && line.tax > 0) ? (
                            <dl className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
                                {line.line_discount > 0 ? (
                                    <Fact label={t("discount")}>
                                        <Price value={line.line_discount} />
                                    </Fact>
                                ) : null}
                                {invoice.tax_enabled && line.tax > 0 ? (
                                    <Fact label={t("taxPercent", { percent: formatPercent(line.tax_rate_bp, locale) })}>
                                        <Price value={line.tax} />
                                    </Fact>
                                ) : null}
                            </dl>
                        ) : null}
                    </li>
                ))}
            </ul>
            <table className="hidden w-full text-sm md:table">
                <thead className="border-b border-border text-xs text-muted-foreground">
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
                <tbody className="divide-y divide-border">
                    {invoice.lines.map((line) => (
                        <tr key={line.id}>
                            <td className={cn(cell, "w-full whitespace-normal")}>
                                <LineName line={line} unavailable={gone(line)} />
                            </td>
                            <td className={cell}>{quantity(line)}</td>
                            <td className={cell}>
                                <Price value={line.unit_price} />
                            </td>
                            {discounted ? (
                                <td className={cell}>{line.line_discount > 0 ? <Price value={line.line_discount} /> : "—"}</td>
                            ) : null}
                            {invoice.tax_enabled ? (
                                <td className={cell}>{line.tax > 0 ? <Price value={line.tax} /> : "—"}</td>
                            ) : null}
                            <td className={cn(cell, "font-bold text-foreground")}>
                                <Price value={line.net} />
                            </td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </Section>
    );
}

/** The API's totals, row by row, and the payable amount. */
export function DocumentTotals({ invoice }: { invoice: PublicSalesInvoice }) {
    const t = useTranslations("salesInvoice.totals");
    return (
        <dl className="space-y-2.5 text-sm">
            {salesInvoiceTotalRows(invoice).map((row) => (
                <div key={row.key} className="flex items-baseline justify-between gap-4">
                    <dt className="min-w-0 break-words text-muted-foreground">{row.label ?? t(row.key)}</dt>
                    <dd className={cn("shrink-0", row.key === "discount" ? "font-semibold text-success-ink" : "text-foreground")}>
                        {row.key === "shipping" && row.amount === 0 ? (
                            <span className="font-semibold text-success-ink">{t("free")}</span>
                        ) : (
                            <>
                                {row.key === "discount" ? "−" : null}
                                <Price value={row.amount} />
                            </>
                        )}
                    </dd>
                </div>
            ))}
            <div className="flex items-baseline justify-between gap-4 border-t border-border pt-3.5">
                <dt className="font-bold text-foreground">{t(invoice.state === "paid" ? "paid" : "payable")}</dt>
                <dd>
                    <Price value={invoice.totals.grand_total} split className="text-lg font-extrabold text-foreground" />
                </dd>
            </div>
        </dl>
    );
}

/** The buyer and the delivery address. Phones and national codes arrive masked: links get forwarded. */
export function DocumentBuyer({ invoice }: { invoice: PublicSalesInvoice }) {
    const t = useTranslations("salesInvoice");
    const locale = useLocale();
    const { buyer, address } = invoice;
    const digits = (value: string | null) => (value ? localDigits(value, locale) : null);
    const codes = [
        { label: t("phone"), value: buyer.phone_masked },
        { label: t("nationalCode"), value: buyer.national_code_masked },
        { label: t("nationalId"), value: buyer.company_national_id },
        { label: t("economicCode"), value: buyer.economic_code },
        { label: t("registrationNumber"), value: buyer.registration_number },
        { label: t("postalCode"), value: buyer.postal_code },
    ];
    return (
        <Section title={t("buyer")}>
            <p className="mb-2 text-sm font-semibold text-foreground">{buyerName(buyer)}</p>
            <dl className="grid gap-2 text-sm sm:grid-cols-2">
                {codes.map((code) => (
                    <Fact key={code.label} label={code.label} ltr>
                        {digits(code.value)}
                    </Fact>
                ))}
            </dl>
            {address ? (
                <dl className="mt-4 grid gap-2 border-t border-border pt-4 text-sm">
                    <Fact label={t("deliveryAddress")}>
                        {digits(
                            formatAddressLine(
                                { id: "", ...address },
                                address.region,
                                { plaque: t("plaque"), unit: t("unit") },
                                locale,
                            ),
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
        </Section>
    );
}

/** The shop's legal details as printed on the document, and its terms. */
export function DocumentSeller({ invoice, shopName }: { invoice: PublicSalesInvoice; shopName: string }) {
    const t = useTranslations("salesInvoice");
    const locale = useLocale();
    const { seller } = invoice;
    const digits = (value: string | null) => (value ? localDigits(value, locale) : null);
    const tel = phoneHref(seller.phone);
    const codes = [
        { label: t("nationalId"), value: seller.national_id },
        { label: t("economicCode"), value: seller.economic_code },
        { label: t("registrationNumber"), value: seller.registration_number },
        { label: t("postalCode"), value: seller.postal_code },
    ];
    return (
        <Section title={t("seller")}>
            <p className="mb-2 text-sm font-semibold text-foreground">{seller.name ?? shopName}</p>
            <dl className="grid gap-2 text-sm sm:grid-cols-2">
                {codes.map((code) => (
                    <Fact key={code.label} label={code.label} ltr>
                        {digits(code.value)}
                    </Fact>
                ))}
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
                <div className="sm:col-span-2">
                    <Fact label={t("address")}>{digits(seller.address)}</Fact>
                </div>
            </dl>
            {seller.footer_note ? (
                <p className="mt-4 border-t border-border pt-4 text-xs leading-6 break-words whitespace-pre-line text-muted-foreground">
                    {seller.footer_note}
                </p>
            ) : null}
        </Section>
    );
}
