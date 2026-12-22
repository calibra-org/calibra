import { ArrowLeft, ArrowRight } from "lucide-react";
import type { Metadata } from "next";
import { getLocale, getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";

import { AccountSkeleton } from "#/components/account/account-skeleton";
import { PrintButton } from "#/components/account/print-button";
import { Price } from "#/components/money";
import { buttonClass } from "#/components/ui/button";
import { Notice } from "#/components/ui/misc";
import { getInvoice, type OrderInvoice, getAccountOrder } from "#/lib/account-data";
import { snapshotLabels } from "#/lib/cart";
import { getRegions } from "#/lib/data";
import { apiError } from "#/lib/errors";
import { formatDate, formatNumber, localDigits } from "#/lib/format";
import { Link } from "#/lib/i18n/navigation";
import { ShopperHole } from "#/lib/live-hole";
import { routes } from "#/lib/routes";

type Params = Promise<{ locale: string; id: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
    const [{ id }, t, locale] = await Promise.all([params, getTranslations("invoice"), getLocale()]);
    const order = Number.isFinite(Number(id)) ? await getAccountOrder(Number(id)).catch(() => null) : null;
    /** The browser names a saved PDF after the title: the order's own number, never the address's id. */
    return {
        title: order ? t("documentTitle", { number: localDigits(String(order.order_number), locale) }) : t("title"),
        robots: { index: false },
    };
}

/**
 * Print stylesheet: only the invoice reaches paper (site header, footer, bottom nav and the account
 * rail are hidden), A4 margins, and backgrounds kept so the table header shading survives.
 */
const PRINT_CSS = `@media print {
  @page { size: A4; margin: 12mm; }
  header, footer, nav, a[href="#main"], [data-account-aside] { display: none !important; }
  main { padding: 0 !important; margin: 0 !important; max-width: none !important; }
  [data-invoice] { border: 0 !important; box-shadow: none !important; padding: 0 !important; }
  * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
}`;

function addressLine(address: OrderInvoice["buyer"]["billing_address"], regionName: string | null): string {
    if (!address) return "";
    return [regionName ?? address.region_text, address.city, address.address_line_1, address.address_line_2]
        .filter(Boolean)
        .join("، ");
}

/**
 * Printable invoice (فاکتور فروش) for one of the shopper's orders: shop identity, buyer with national
 * ID and address, lines with net subtotal / discount / tax / total, shipping and fees, and the order
 * totals exactly as the API computed them. "Save as PDF" from the browser's print dialog is the
 * download. An unpaid order prints as a proforma (پیش‌فاکتور).
 */
async function InvoicePageContent({ params }: { params: Params }) {
    const { locale, id } = await params;
    setRequestLocale(locale);
    const orderId = Number(id);
    if (!Number.isInteger(orderId) || orderId <= 0) notFound();

    const [t, activeLocale, regions] = await Promise.all([getTranslations("invoice"), getLocale(), getRegions()]);
    let invoice: OrderInvoice | null = null;
    let unavailable = false;
    try {
        invoice = await getInvoice(orderId);
    } catch (error) {
        if (apiError(error).code === "E_INVOICE_UNAVAILABLE") unavailable = true;
        else throw error;
    }
    const Back = activeLocale === "fa" ? ArrowRight : ArrowLeft;
    const backLink = (
        <Link href={routes.account.order.generate({ id: orderId })} className={buttonClass("ghost", "sm")}>
            <Back aria-hidden="true" className="size-4" />
            {t("back")}
        </Link>
    );
    if (unavailable) {
        return (
            <div className="space-y-4">
                {backLink}
                <Notice tone="info">{t("unavailable")}</Notice>
            </div>
        );
    }
    if (!invoice) notFound();

    const region = (rid: number | null) => regions.find((r) => r.id === rid)?.name ?? null;
    const address = invoice.buyer.shipping_address ?? invoice.buyer.billing_address;
    const num = (value: number) => formatNumber(value, activeLocale);
    const { totals } = invoice;

    return (
        <div className="space-y-4">
            {/* oxlint-disable-next-line react/no-danger -- static print stylesheet authored here, no user input */}
            <style dangerouslySetInnerHTML={{ __html: PRINT_CSS }} />
            <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
                {backLink}
                <div className="flex items-center gap-3">
                    <span className="hidden text-xs text-muted-foreground sm:inline">{t("pdfHint")}</span>
                    <PrintButton />
                </div>
            </div>

            <article data-invoice className="rounded-xl border border-border bg-surface p-5 text-sm text-foreground sm:p-8">
                <div className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-foreground pb-4">
                    <div className="flex items-center gap-3">
                        {invoice.shop.logo_url ? (
                            /* oxlint-disable-next-line nextjs/no-img-element -- printed document: a plain img prints reliably, next/image lazy-loading can leave it blank */
                            <img src={invoice.shop.logo_url} alt="" className="h-12 w-auto max-w-32 object-contain" />
                        ) : null}
                        <div>
                            <p className="text-lg font-extrabold">{invoice.shop.name}</p>
                            <p className="text-xs text-muted-foreground">{t("seller")}</p>
                        </div>
                    </div>
                    <div className="text-end">
                        <h1 className="text-xl font-extrabold">{invoice.is_paid ? t("title") : t("proforma")}</h1>
                        <dl className="mt-1 space-y-0.5 text-xs text-muted-foreground">
                            <div className="flex justify-end gap-1.5">
                                <dt>{t("orderNumber")}</dt>
                                <dd className="font-bold text-foreground tabular-nums">
                                    {localDigits(invoice.order.order_number, activeLocale)}
                                </dd>
                            </div>
                            <div className="flex justify-end gap-1.5">
                                <dt>{t("date")}</dt>
                                <dd className="font-bold text-foreground">
                                    {formatDate(invoice.order.created_at, activeLocale)}
                                </dd>
                            </div>
                            {invoice.order.date_paid_at ? (
                                <div className="flex justify-end gap-1.5">
                                    <dt>{t("paidOn")}</dt>
                                    <dd className="font-bold text-foreground">
                                        {formatDate(invoice.order.date_paid_at, activeLocale)}
                                    </dd>
                                </div>
                            ) : null}
                        </dl>
                    </div>
                </div>

                <section className="mt-5 rounded-lg border border-border">
                    <h2 className="border-b border-border bg-muted px-4 py-2 text-xs font-bold">{t("buyer")}</h2>
                    <dl className="grid gap-x-6 gap-y-2 p-4 sm:grid-cols-3">
                        <div>
                            <dt className="text-xs text-muted-foreground">{t("name")}</dt>
                            <dd className="font-semibold">{invoice.buyer.name ?? "—"}</dd>
                        </div>
                        <div>
                            <dt className="text-xs text-muted-foreground">{t("nationalId")}</dt>
                            <dd className="font-semibold tabular-nums">
                                {invoice.buyer.national_id ? localDigits(invoice.buyer.national_id, activeLocale) : "—"}
                            </dd>
                        </div>
                        <div>
                            <dt className="text-xs text-muted-foreground">{t("phone")}</dt>
                            <dd dir="ltr" className="text-start font-semibold tabular-nums">
                                {invoice.buyer.phone ? localDigits(invoice.buyer.phone, activeLocale) : "—"}
                            </dd>
                        </div>
                        <div className="sm:col-span-2">
                            <dt className="text-xs text-muted-foreground">{t("address")}</dt>
                            <dd className="font-semibold">{addressLine(address, region(address?.region_id ?? null)) || "—"}</dd>
                        </div>
                        <div>
                            <dt className="text-xs text-muted-foreground">{t("postcode")}</dt>
                            <dd className="font-semibold tabular-nums">
                                {address?.postcode ? localDigits(address.postcode, activeLocale) : "—"}
                            </dd>
                        </div>
                    </dl>
                </section>

                <div className="mt-5 overflow-x-auto">
                    <table className="w-full min-w-[40rem] border-collapse text-xs">
                        <thead>
                            <tr className="bg-muted text-muted-foreground">
                                <th className="border border-border px-2 py-2 text-center font-bold">#</th>
                                <th className="border border-border px-2 py-2 text-start font-bold">{t("item")}</th>
                                <th className="border border-border px-2 py-2 text-center font-bold">{t("qty")}</th>
                                <th className="border border-border px-2 py-2 text-end font-bold">{t("unitPrice")}</th>
                                <th className="border border-border px-2 py-2 text-end font-bold">{t("discount")}</th>
                                <th className="border border-border px-2 py-2 text-end font-bold">{t("tax")}</th>
                                <th className="border border-border px-2 py-2 text-end font-bold">{t("lineTotal")}</th>
                            </tr>
                        </thead>
                        <tbody>
                            {invoice.lines.map((line, index) => {
                                const labels = snapshotLabels(line.attributes);
                                return (
                                    <tr key={line.id}>
                                        <td className="border border-border px-2 py-2 text-center tabular-nums">
                                            {num(index + 1)}
                                        </td>
                                        <td className="border border-border px-2 py-2">
                                            <p className="font-semibold">{line.name}</p>
                                            {labels.length > 0 ? (
                                                <p className="text-muted-foreground">{labels.join(" · ")}</p>
                                            ) : null}
                                            {line.sku ? (
                                                <p dir="ltr" className="text-start text-muted-foreground">
                                                    {line.sku}
                                                </p>
                                            ) : null}
                                        </td>
                                        <td className="border border-border px-2 py-2 text-center tabular-nums">
                                            {num(line.quantity)}
                                        </td>
                                        <td className="border border-border px-2 py-2 text-end">
                                            <Price value={line.unit_price} />
                                        </td>
                                        <td className="border border-border px-2 py-2 text-end">
                                            {line.discount > 0 ? <Price value={line.discount} /> : "—"}
                                        </td>
                                        <td className="border border-border px-2 py-2 text-end">
                                            <Price value={line.tax} />
                                        </td>
                                        <td className="border border-border px-2 py-2 text-end font-bold">
                                            <Price value={line.total} />
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>

                <div className="mt-5 flex flex-wrap items-start justify-between gap-6">
                    <dl className="space-y-1 text-xs text-muted-foreground">
                        <div className="flex gap-1.5">
                            <dt>{t("paymentMethod")}</dt>
                            <dd className="font-semibold text-foreground">{invoice.order.payment_method_title ?? "—"}</dd>
                        </div>
                        {invoice.order.transaction_id ? (
                            <div className="flex gap-1.5">
                                <dt>{t("reference")}</dt>
                                <dd dir="ltr" className="font-mono text-foreground">
                                    {invoice.order.transaction_id}
                                </dd>
                            </div>
                        ) : null}
                        {invoice.coupon_codes.length > 0 ? (
                            <div className="flex gap-1.5">
                                <dt>{t("coupons")}</dt>
                                <dd dir="ltr" className="font-mono text-foreground">
                                    {invoice.coupon_codes.join(", ")}
                                </dd>
                            </div>
                        ) : null}
                        <p className="pt-2">{invoice.order.prices_include_tax ? t("taxIncluded") : t("taxAdded")}</p>
                    </dl>
                    <dl className="w-full max-w-xs space-y-1.5 text-sm">
                        <div className="flex justify-between gap-4">
                            <dt className="text-muted-foreground">{t("itemsTotal")}</dt>
                            <dd>
                                <Price value={totals.items_total + totals.items_tax_total} />
                            </dd>
                        </div>
                        {totals.discount_total > 0 ? (
                            <div className="flex justify-between gap-4 text-success-ink">
                                <dt>{t("discountTotal")}</dt>
                                <dd>
                                    − <Price value={totals.discount_total} />
                                </dd>
                            </div>
                        ) : null}
                        {invoice.shipping_lines.map((line, index) => (
                            <div key={`ship-${index}`} className="flex justify-between gap-4">
                                <dt className="text-muted-foreground">{line.title ?? t("shipping")}</dt>
                                <dd>{line.total > 0 ? <Price value={line.total} /> : t("free")}</dd>
                            </div>
                        ))}
                        {invoice.fee_lines.map((fee, index) => (
                            <div key={`fee-${index}`} className="flex justify-between gap-4">
                                <dt className="text-muted-foreground">{fee.name ?? t("fee")}</dt>
                                <dd>
                                    <Price value={fee.total} />
                                </dd>
                            </div>
                        ))}
                        <div className="flex justify-between gap-4">
                            <dt className="text-muted-foreground">{t("taxTotal")}</dt>
                            <dd>
                                <Price value={totals.tax_total} />
                            </dd>
                        </div>
                        <div className="flex justify-between gap-4 border-t-2 border-foreground pt-2 text-base font-extrabold">
                            <dt>{t("grandTotal")}</dt>
                            <dd>
                                <Price value={totals.grand_total} />
                            </dd>
                        </div>
                        {totals.refunded_total > 0 ? (
                            <div className="flex justify-between gap-4 text-danger-ink">
                                <dt>{t("refunded")}</dt>
                                <dd>
                                    − <Price value={totals.refunded_total} />
                                </dd>
                            </div>
                        ) : null}
                    </dl>
                </div>
                <p className="mt-8 border-t border-border pt-3 text-center text-[0.7rem] text-muted-foreground">
                    {t("footer", { shop: invoice.shop.name, date: formatDate(invoice.issued_at, activeLocale, true) })}
                </p>
            </article>
        </div>
    );
}

/** The personal content streams in under the account rail (signed-in only; a guest goes to the sign-in). */
export default function InvoicePage(props: { params: Params }) {
    return (
        <ShopperHole
            returnTo={props.params.then(({ id }) => routes.account.orderInvoice.generate({ id }))}
            fallback={<AccountSkeleton />}
        >
            {() => <InvoicePageContent {...props} />}
        </ShopperHole>
    );
}
