import { formatNumber, type MoneyFormatConfig } from "#/lib/format";

import type { PublicSalesInvoice } from "./view-state";

/**
 * How a sales invoice reads on its page, shared by both templates. Money is only formatted here: every
 * amount is one the API sent, and nothing is added up.
 */

/** Which paper the document is now, its number, and the proforma a paid one came from. */
export interface SalesInvoiceHeading {
    kind: "proforma" | "invoice";
    number: number | null;
    /** «بر اساس پیش‌فاکتور …»: a proforma that became an invoice when it was paid. */
    basedOn: number | null;
}

export function salesInvoiceHeading(
    invoice: Pick<PublicSalesInvoice, "kind" | "state" | "proforma_number" | "invoice_number">,
): SalesInvoiceHeading {
    if (invoice.kind === "invoice") return { kind: "invoice", number: invoice.invoice_number, basedOn: null };
    if (invoice.state === "paid" && invoice.invoice_number !== null) {
        return { kind: "invoice", number: invoice.invoice_number, basedOn: invoice.proforma_number };
    }
    return { kind: "proforma", number: invoice.proforma_number, basedOn: null };
}

/** Thousandths as people write a quantity: `1500` → «۱٫۵», `2000` → «۲». */
export function formatQuantity(milli: number, locale: string): string {
    const whole = Math.trunc(milli / 1000);
    const fraction = String(milli % 1000)
        .padStart(3, "0")
        .replace(/0+$/, "");
    const head = formatNumber(whole, locale);
    if (fraction === "") return head;
    return `${head}${locale === "fa" ? "٫" : "."}${formatNumber(fraction, locale)}`;
}

/** Basis points as a percent: `1000` → «۱۰», `950` → «۹٫۵». */
export function formatPercent(basisPoints: number, locale: string): string {
    return formatQuantity(basisPoints * 10, locale);
}

const UNITS = {
    IRT: { baseRatio: 10, fa: "تومان", en: "Toman" },
    IRR: { baseRatio: 1, fa: "ریال", en: "Rial" },
} as const;

/**
 * The money format of the document: it keeps the unit it was written in (`currency_display`), whatever the
 * shop shows its prices in today. The shop's own format is used as is while the two agree.
 */
export function salesInvoiceMoney(
    display: PublicSalesInvoice["currency_display"],
    shop: MoneyFormatConfig,
    locale: string,
): MoneyFormatConfig {
    const unit = UNITS[display];
    if (shop.baseRatio === unit.baseRatio) return shop;
    return { ...shop, baseRatio: unit.baseRatio, decimals: 0, symbol: locale === "fa" ? unit.fa : unit.en };
}

/** The buyer as the document addresses them: the company, else the person. */
export function buyerName(buyer: PublicSalesInvoice["buyer"]): string | null {
    const person = [buyer.first_name, buyer.last_name].filter(Boolean).join(" ").trim();
    return (buyer.kind === "company" ? buyer.company_name?.trim() : null) || person || null;
}

export type SalesInvoiceTotalKey = "subtotal" | "discount" | "tax" | "taxIncluded" | "shipping";

/** The rows above the payable amount, as the PDF prints them; a row with nothing to say is left out. */
export function salesInvoiceTotalRows(
    invoice: Pick<PublicSalesInvoice, "totals" | "tax_enabled" | "prices_include_tax" | "shipping_title">,
): { key: SalesInvoiceTotalKey; amount: number; label: string | null }[] {
    const { totals } = invoice;
    const rows: { key: SalesInvoiceTotalKey; amount: number; label: string | null }[] = [
        { key: "subtotal", amount: totals.subtotal, label: null },
    ];
    if (totals.discount_total > 0) rows.push({ key: "discount", amount: totals.discount_total, label: null });
    if (invoice.tax_enabled) {
        rows.push({ key: invoice.prices_include_tax ? "taxIncluded" : "tax", amount: totals.tax_total, label: null });
    }
    if (totals.shipping_total > 0 || invoice.shipping_title) {
        rows.push({ key: "shipping", amount: totals.shipping_total, label: invoice.shipping_title });
    }
    return rows;
}

/** A `tel:` link for a phone as the shop typed it, or `null` when it holds no digits. */
export function phoneHref(phone: string | null | undefined): string | null {
    const digits = (phone ?? "")
        .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
        .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
        .replace(/(?!^\+)\D/g, "");
    return /\d{3}/.test(digits) ? `tel:${digits}` : null;
}

/**
 * The page's title and preview texts. Messengers fetch a link to build a preview, so nothing about the
 * buyer, the number or the amount is in them, and they are the same for every link of a shop.
 */
export function salesInvoiceMetadata(input: { shop: string; logoUrl: string | null; label: string; description: string }) {
    const title = `${input.shop} · ${input.label}`;
    return {
        title: { absolute: title },
        description: input.description,
        robots: { index: false, follow: false },
        referrer: "no-referrer" as const,
        openGraph: {
            title,
            description: input.description,
            siteName: input.shop,
            type: "website" as const,
            ...(input.logoUrl ? { images: [{ url: input.logoUrl, alt: input.shop }] } : {}),
        },
    };
}
