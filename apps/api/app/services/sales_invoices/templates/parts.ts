import { numberToPersianWords } from "@raayti/invoicing";

import { escapeHtml } from "#mails/_layout";
import type { SalesInvoiceDocumentAssets } from "#services/sales_invoices/document_html";
import type { SalesInvoiceDocumentMark, SalesInvoiceDocumentView } from "#services/sales_invoices/document_view";
import { deadlineText, persianDigits } from "#services/sales_invoices/share_texts";

/** Formatting and fragments both printed templates share. Pure. */

export { escapeHtml };

export const number = new Intl.NumberFormat("fa-IR");
export const percent = new Intl.NumberFormat("fa-IR", { maximumFractionDigits: 2 });
export const jalali = new Intl.DateTimeFormat("fa-IR-u-ca-persian", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    timeZone: "Asia/Tehran",
});

export type DocumentLine = SalesInvoiceDocumentView["lines"][number];

/** A document number without the thousands mark (`۱۰۲۴`, not `۱٬۰۲۴`). */
export function docNumber(value: number): string {
    return number.format(value).replaceAll("٬", "");
}

/** Stored amounts are Rial; the document prints the shop's display currency. */
export function money(rial: number, currency: string): string {
    return number.format(currency === "IRR" ? rial : Math.round(rial / 10));
}

/**
 * The type size of the amounts in the items table. Its columns grow with their amounts; past thirteen
 * characters (hundreds of billions) the digits also shrink, so the description keeps room to read.
 */
export function amountSize(view: SalesInvoiceDocumentView, base: number): string {
    const amounts = view.lines.flatMap((line) => [line.unit_price, line.base, line.tax, line.total]);
    const longest = Math.max(0, ...[...amounts, view.totals.grand_total].map((rial) => money(rial, view.currencyDisplay).length));
    if (longest <= 13) return `${base}px`;
    return `${longest <= 16 ? base - 1 : base - 2}px`;
}

export function currencyName(view: SalesInvoiceDocumentView): string {
    return view.currencyDisplay === "IRR" ? "ریال" : "تومان";
}

/** A code, phone or SKU: kept left-to-right and unbroken by the Persian text around it. */
export function code(value: string): string {
    return `<bdi dir="ltr" class="code">${escapeHtml(value)}</bdi>`;
}

/** Free text that keeps its own direction. */
export function text(value: string): string {
    return `<bdi>${escapeHtml(value)}</bdi>`;
}

/** `+98912…` as people write it, `0912…`, in Persian digits. */
export function phone(value: string): string {
    return code(persianDigits(value.replace(/^\+98/, "0")));
}

export function digits(value: string): string {
    return code(persianDigits(value));
}

/** A stored optional value as HTML, or `null` when it is blank. */
export function filled(value: string | null | undefined, format: (value: string) => string): string | null {
    return value === null || value === undefined || value.trim() === "" ? null : format(value);
}

export function image(name: string | null, className: string): string {
    return name === null ? "" : `<img class="${className}" src="${escapeHtml(name)}" alt="">`;
}

export function documentTitle(view: SalesInvoiceDocumentView): string {
    return view.kind === "proforma" ? "پیش‌فاکتور" : "فاکتور فروش";
}

/** The delivery address on one line: province, city, street, plate and unit. */
export function addressText(address: NonNullable<SalesInvoiceDocumentView["address"]>): string {
    const parts = [
        address.region,
        address.city,
        address.address_line_1,
        address.address_line_2,
        address.plaque ? `پلاک ${persianDigits(address.plaque)}` : null,
        address.unit ? `واحد ${persianDigits(address.unit)}` : null,
    ];
    return parts.filter((part): part is string => part !== null && part.trim() !== "").join("، ");
}

/** The buyer's printed name: the company, else the person. */
export function buyerPerson(view: SalesInvoiceDocumentView): string | null {
    return [view.buyer.first_name, view.buyer.last_name].filter(Boolean).join(" ") || null;
}

/** «رنگ: مشکی، حافظه: ۱۲۸ گیگابایت». */
export function termsText(line: DocumentLine): string {
    return line.variant_terms.map((term) => (term.attribute ? `${term.attribute}: ${term.term}` : term.term)).join("، ");
}

/** The grand total in words, in the currency it is printed in. */
export function inWords(view: SalesInvoiceDocumentView): string {
    const rial = view.totals.grand_total;
    return `${numberToPersianWords(view.currencyDisplay === "IRR" ? rial : Math.round(rial / 10))} ${currencyName(view)}`;
}

/** Whether the customer can still pay, so the deadline is worth printing. */
export function awaitingPayment(view: SalesInvoiceDocumentView): boolean {
    return view.mark === "open" || view.mark === "paying" || view.mark === "expired";
}

export function deadlineLabel(view: SalesInvoiceDocumentView): string {
    return view.kind === "proforma" ? "معتبر تا" : "مهلت پرداخت";
}

export function deadline(view: SalesInvoiceDocumentView): string | null {
    return awaitingPayment(view) && view.expiresAt !== null ? deadlineText(view.expiresAt.toISOString(), "fa") : null;
}

export function qrCaption(mark: SalesInvoiceDocumentMark): string {
    if (mark === "paid") return "اعتبارسنجی فاکتور";
    if (mark === "cancelled" || mark === "expired") return "برای مشاهدهٔ آنلاین اسکن کنید";
    return "برای مشاهده و پرداخت آنلاین اسکن کنید";
}

/** The state as a short label, for a pill or a stamp. */
export function stateLabel(mark: SalesInvoiceDocumentMark): string {
    const labels: Record<SalesInvoiceDocumentMark, string> = {
        draft: "پیش‌نویس",
        open: "در انتظار پرداخت",
        paying: "در حال پرداخت",
        paid: "پرداخت شد",
        expired: "منقضی شده",
        cancelled: "لغو شده",
        superseded: "نسخهٔ قبلی",
    };
    return labels[mark];
}

/** The columns the rows need: an order usually keeps its discount and tax in the totals instead. */
export function rowColumns(view: SalesInvoiceDocumentView): { discount: boolean; tax: boolean } {
    if (!view.order) return { discount: true, tax: view.taxEnabled };
    return {
        discount: view.lines.some((line) => line.line_discount > 0),
        tax: view.lines.some((line) => line.tax > 0),
    };
}

/** What the grand total is called. */
export function amountLabel(view: SalesInvoiceDocumentView): string {
    return view.order?.amountLabel ?? (view.mark === "paid" ? "مبلغ پرداخت‌شده" : "مبلغ قابل پرداخت");
}

/** The big words behind the page, by state. */
const WATERMARKS: Partial<Record<SalesInvoiceDocumentMark, string>> = {
    draft: "پیش‌نویس",
    cancelled: "لغو شده",
    superseded: "نسخهٔ قبلی",
};

export function watermark(view: SalesInvoiceDocumentView): string {
    const words = WATERMARKS[view.mark];
    return words ? `<div class="watermark ${view.mark}"><span>${words}</span></div>` : "";
}

/** The «پرداخت شد» stamp with its date. */
export function paidStamp(view: SalesInvoiceDocumentView): string {
    if (view.mark !== "paid") return "";
    const on = view.paidAt === null ? "" : `<span>${jalali.format(view.paidAt)}</span>`;
    return `<div class="paid"><strong>پرداخت شد</strong>${on}</div>`;
}

/** A free-text block that keeps the writer's line breaks. */
export function textBlock(heading: string, body: string | null, className = "text"): string {
    if (body === null || body.trim() === "") return "";
    return `<section class="${className}">${heading ? `<h3>${heading}</h3>` : ""}<p>${escapeHtml(body)}</p></section>`;
}

/**
 * Fonts, page box and the rules every template needs. The page numbers are a CSS margin box: Chromium's
 * own footer template prints Latin digits and never applies a font it is given, while a margin box uses
 * the page's font and the `persian` counter style.
 */
export function baseStyles(assets: SalesInvoiceDocumentAssets, page: { size: string; margin: string; ink: string }): string {
    return `
@font-face { font-family: Vazirmatn; font-weight: 400; src: url("${assets.fontRegular}") format("truetype"); }
@font-face { font-family: Vazirmatn; font-weight: 700; src: url("${assets.fontBold}") format("truetype"); }
@page { size: ${page.size}; margin: ${page.margin}; @bottom-center { font-family: Vazirmatn; font-size: 8.5px; color: ${page.ink}; content: "صفحهٔ " counter(page, persian) " از " counter(pages, persian); } }
* { box-sizing: border-box; margin: 0; padding: 0; }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { font-family: Vazirmatn, sans-serif; font-feature-settings: "ss01"; background: #fff; }
bdi { unicode-bidi: isolate; }
.code { white-space: nowrap; }
thead { display: table-header-group; }
tfoot { display: table-row-group; }
tr { break-inside: avoid; }
.watermark { position: fixed; inset: 0; display: flex; align-items: center; justify-content: center; z-index: 1; pointer-events: none; }
.watermark span { transform: rotate(-32deg); font-size: 110px; font-weight: 700; line-height: 1.6; white-space: nowrap; color: #71717a; opacity: 0.14; }
.watermark.cancelled span { color: #b91c1c; }
`;
}

/**
 * A shop colour from the branding settings, kept only when it is a plain colour value: it is written
 * into the page's CSS, so anything else (a `;`, a `}`, a `url(`) is dropped for the fallback.
 */
export function safeColor(value: string | null | undefined, fallback: string): string {
    if (typeof value !== "string") return fallback;
    const trimmed = value.trim();
    const hex = /^#[0-9a-f]{3,8}$/i;
    const fn = /^(?:oklch|oklab|rgb|rgba|hsl|hsla|lch|lab)\(\s*[-0-9.%\s,/a-z]*\)$/i;
    return trimmed.length <= 64 && (hex.test(trimmed) || fn.test(trimmed)) ? trimmed : fallback;
}
