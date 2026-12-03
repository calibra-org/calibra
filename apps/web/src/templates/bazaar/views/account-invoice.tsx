import { FileX } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";

import type { OrderInvoice } from "#/lib/account-data";
import { snapshotLabels } from "#/lib/cart";
import type { Region } from "#/lib/data";
import { formatDate, formatNumber, localDigits } from "#/lib/format";
import { routes } from "#/lib/routes";

import { AccountPage } from "../account/parts";
import { PrintButton } from "../account/print-button";
import { Amount } from "../ui/amount";
import { ButtonLink } from "../ui/button";
import { EmptyState } from "../ui/feedback";
import { ChevronBack } from "../ui/layout";

/**
 * Print stylesheet: only the invoice reaches paper (the shop chrome, the account sidebar and the
 * phone toolbar are hidden), A4 margins, and backgrounds kept so the table header shading survives.
 */
const PRINT_CSS = `@media print {
  @page { size: A4; margin: 12mm; }
  header, footer, nav, [data-shell], [data-account-aside], a[href="#main"] { display: none !important; }
  main { padding: 0 !important; margin: 0 !important; max-width: none !important; }
  [data-invoice] { border: 0 !important; box-shadow: none !important; padding: 0 !important; }
  * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
}`;

const CELL = "border border-divider px-2 py-2";

/**
 * The printable invoice (sales invoice, or proforma while unpaid) for one order: shop identity,
 * buyer with national ID and address, lines with unit price / discount / tax / total, shipping and
 * fees, and the order totals exactly as the API computed them. `unavailable` (cancelled / failed
 * orders) explains that no invoice is issued.
 */
export function AccountInvoiceView({
    orderId,
    invoice,
    regions,
}: {
    orderId: number;
    invoice: OrderInvoice | null;
    regions: Region[];
}) {
    const t = useTranslations("invoice");
    const locale = useLocale();
    const back = (
        <ButtonLink href={routes.account.order.generate({ id: orderId })} variant="ghost" size="sm" iconStart={<ChevronBack />}>
            {t("back")}
        </ButtonLink>
    );
    if (!invoice) {
        return (
            <AccountPage title={t("title")}>
                <div className="rounded-tile border border-divider bg-surface">
                    <EmptyState icon={FileX} title={t("unavailable")} action={back} />
                </div>
            </AccountPage>
        );
    }
    const address = invoice.buyer.shipping_address ?? invoice.buyer.billing_address;
    const regionName = address ? (regions.find((r) => r.id === address.region_id)?.name ?? address.region_text) : null;
    const addressLine = address
        ? [regionName, address.city, address.address_line_1, address.address_line_2].filter(Boolean).join("، ")
        : "";
    const num = (value: number) => formatNumber(value, locale);
    const { totals } = invoice;
    const heading = invoice.is_paid ? t("title") : t("proforma");

    return (
        <AccountPage
            title={heading}
            actions={
                <div className="flex w-full flex-wrap items-center justify-between gap-2 print:hidden">
                    {back}
                    <div className="flex items-center gap-3">
                        <span className="hidden text-body-sm text-muted-foreground xl:inline">{t("pdfHint")}</span>
                        <PrintButton />
                    </div>
                </div>
            }
        >
            {/* oxlint-disable-next-line react/no-danger -- static print stylesheet authored here, no user input */}
            <style dangerouslySetInnerHTML={{ __html: PRINT_CSS }} />
            <article
                data-invoice
                className="rounded-tile border border-divider bg-surface p-4 text-body-sm text-foreground sm:p-6"
            >
                <div className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-foreground pb-4">
                    <div className="flex items-center gap-3">
                        {invoice.shop.logo_url ? (
                            /* oxlint-disable-next-line nextjs/no-img-element -- printed document: a plain img prints reliably, next/image lazy-loading can leave it blank */
                            <img src={invoice.shop.logo_url} alt="" className="h-12 w-auto max-w-32 object-contain" />
                        ) : null}
                        <div>
                            <p className="text-title font-bold">{invoice.shop.name}</p>
                            <p className="text-body-sm text-muted-foreground">{t("seller")}</p>
                        </div>
                    </div>
                    <div className="text-end">
                        <h2 className="text-title font-bold">{heading}</h2>
                        <dl className="mt-1 flex flex-col gap-0.5 text-body-sm text-muted-foreground">
                            <div className="flex justify-end gap-1.5">
                                <dt>{t("orderNumber")}</dt>
                                <dd className="font-bold text-foreground tabular-nums">
                                    {localDigits(invoice.order.order_number, locale)}
                                </dd>
                            </div>
                            <div className="flex justify-end gap-1.5">
                                <dt>{t("date")}</dt>
                                <dd className="font-bold text-foreground">{formatDate(invoice.order.created_at, locale)}</dd>
                            </div>
                            {invoice.order.date_paid_at ? (
                                <div className="flex justify-end gap-1.5">
                                    <dt>{t("paidOn")}</dt>
                                    <dd className="font-bold text-foreground">
                                        {formatDate(invoice.order.date_paid_at, locale)}
                                    </dd>
                                </div>
                            ) : null}
                        </dl>
                    </div>
                </div>

                <section className="mt-5 rounded-card border border-divider">
                    <h3 className="border-b border-divider bg-muted px-4 py-2 text-body-sm font-bold">{t("buyer")}</h3>
                    <dl className="grid gap-x-6 gap-y-2 p-4 sm:grid-cols-3">
                        <div>
                            <dt className="text-muted-foreground">{t("name")}</dt>
                            <dd className="font-bold">{invoice.buyer.name ?? "—"}</dd>
                        </div>
                        <div>
                            <dt className="text-muted-foreground">{t("nationalId")}</dt>
                            <dd className="font-bold tabular-nums">
                                {invoice.buyer.national_id ? localDigits(invoice.buyer.national_id, locale) : "—"}
                            </dd>
                        </div>
                        <div>
                            <dt className="text-muted-foreground">{t("phone")}</dt>
                            <dd className="font-bold tabular-nums">
                                {invoice.buyer.phone ? <bdi dir="ltr">{localDigits(invoice.buyer.phone, locale)}</bdi> : "—"}
                            </dd>
                        </div>
                        <div className="sm:col-span-2">
                            <dt className="text-muted-foreground">{t("address")}</dt>
                            <dd className="font-bold">{addressLine || "—"}</dd>
                        </div>
                        <div>
                            <dt className="text-muted-foreground">{t("postcode")}</dt>
                            <dd className="font-bold tabular-nums">
                                {address?.postcode ? localDigits(address.postcode, locale) : "—"}
                            </dd>
                        </div>
                    </dl>
                </section>

                <div className="mt-5 overflow-x-auto">
                    <table className="w-full min-w-[40rem] border-collapse">
                        <thead>
                            <tr className="bg-muted text-muted-foreground">
                                <th className={`${CELL} text-center font-bold`}>#</th>
                                <th className={`${CELL} text-start font-bold`}>{t("item")}</th>
                                <th className={`${CELL} text-center font-bold`}>{t("qty")}</th>
                                <th className={`${CELL} text-end font-bold`}>{t("unitPrice")}</th>
                                <th className={`${CELL} text-end font-bold`}>{t("discount")}</th>
                                <th className={`${CELL} text-end font-bold`}>{t("tax")}</th>
                                <th className={`${CELL} text-end font-bold`}>{t("lineTotal")}</th>
                            </tr>
                        </thead>
                        <tbody>
                            {invoice.lines.map((line, index) => {
                                const labels = snapshotLabels(line.attributes);
                                return (
                                    <tr key={line.id}>
                                        <td className={`${CELL} text-center tabular-nums`}>{num(index + 1)}</td>
                                        <td className={CELL}>
                                            <p className="font-bold">{line.name}</p>
                                            {labels.length > 0 ? (
                                                <p className="text-muted-foreground">{labels.join(" · ")}</p>
                                            ) : null}
                                            {line.sku ? (
                                                <p className="text-muted-foreground">
                                                    <bdi dir="ltr">{line.sku}</bdi>
                                                </p>
                                            ) : null}
                                        </td>
                                        <td className={`${CELL} text-center tabular-nums`}>{num(line.quantity)}</td>
                                        <td className={`${CELL} text-end`}>
                                            <Amount value={line.unit_price} />
                                        </td>
                                        <td className={`${CELL} text-end`}>
                                            {line.discount > 0 ? <Amount value={line.discount} /> : "—"}
                                        </td>
                                        <td className={`${CELL} text-end`}>
                                            <Amount value={line.tax} />
                                        </td>
                                        <td className={`${CELL} text-end font-bold`}>
                                            <Amount value={line.total} />
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>

                <div className="mt-5 flex flex-wrap items-start justify-between gap-6">
                    <dl className="flex flex-col gap-1 text-muted-foreground">
                        <div className="flex gap-1.5">
                            <dt>{t("paymentMethod")}</dt>
                            <dd className="font-bold text-foreground">{invoice.order.payment_method_title ?? "—"}</dd>
                        </div>
                        {invoice.order.transaction_id ? (
                            <div className="flex gap-1.5">
                                <dt>{t("reference")}</dt>
                                <dd className="font-mono text-foreground">
                                    <bdi dir="ltr">{invoice.order.transaction_id}</bdi>
                                </dd>
                            </div>
                        ) : null}
                        {invoice.coupon_codes.length > 0 ? (
                            <div className="flex gap-1.5">
                                <dt>{t("coupons")}</dt>
                                <dd className="font-mono text-foreground">
                                    <bdi dir="ltr">{invoice.coupon_codes.join(", ")}</bdi>
                                </dd>
                            </div>
                        ) : null}
                        <p className="pt-2">{invoice.order.prices_include_tax ? t("taxIncluded") : t("taxAdded")}</p>
                    </dl>
                    <dl className="flex w-full max-w-xs flex-col gap-1.5 text-body">
                        <div className="flex justify-between gap-4">
                            <dt className="text-muted-foreground">{t("itemsTotal")}</dt>
                            <dd>
                                <Amount value={totals.items_total + totals.items_tax_total} />
                            </dd>
                        </div>
                        {totals.discount_total > 0 ? (
                            <div className="flex justify-between gap-4 text-sale-ink">
                                <dt>{t("discountTotal")}</dt>
                                <dd>
                                    <Amount value={totals.discount_total} negative />
                                </dd>
                            </div>
                        ) : null}
                        {invoice.shipping_lines.map((line, index) => (
                            <div key={`ship-${index}`} className="flex justify-between gap-4">
                                <dt className="text-muted-foreground">{line.title ?? t("shipping")}</dt>
                                <dd>{line.total > 0 ? <Amount value={line.total} /> : t("free")}</dd>
                            </div>
                        ))}
                        {invoice.fee_lines.map((fee, index) => (
                            <div key={`fee-${index}`} className="flex justify-between gap-4">
                                <dt className="text-muted-foreground">{fee.name ?? t("fee")}</dt>
                                <dd>
                                    <Amount value={fee.total} />
                                </dd>
                            </div>
                        ))}
                        <div className="flex justify-between gap-4">
                            <dt className="text-muted-foreground">{t("taxTotal")}</dt>
                            <dd>
                                <Amount value={totals.tax_total} />
                            </dd>
                        </div>
                        <div className="flex justify-between gap-4 border-t-2 border-foreground pt-2 text-title-sm font-bold">
                            <dt>{t("grandTotal")}</dt>
                            <dd>
                                <Amount value={totals.grand_total} />
                            </dd>
                        </div>
                        {totals.refunded_total > 0 ? (
                            <div className="flex justify-between gap-4 text-danger-ink">
                                <dt>{t("refunded")}</dt>
                                <dd>
                                    <Amount value={totals.refunded_total} negative />
                                </dd>
                            </div>
                        ) : null}
                    </dl>
                </div>
                <p className="mt-8 border-t border-divider pt-3 text-center text-caption text-muted-foreground">
                    {t("footer", { shop: invoice.shop.name, date: formatDate(invoice.issued_at, locale, true) })}
                </p>
            </article>
        </AccountPage>
    );
}
