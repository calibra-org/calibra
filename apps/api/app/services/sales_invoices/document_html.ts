import { formatQuantity, numberToPersianWords } from "@raayti/invoicing";

import { escapeHtml } from "#mails/_layout";
import type { SalesInvoiceDocumentMark, SalesInvoiceDocumentView } from "#services/sales_invoices/document_view";
import { deadlineText, persianDigits } from "#services/sales_invoices/share_texts";

/**
 * The printed sales invoice (`docs/invoices.md` §8.2): one A4, right-to-left, Persian HTML document
 * with inline CSS and no scripts. Pure, so the specs read exactly what
 * the PDF service prints. Every value that came from a person goes through {@link escapeHtml}.
 */

/** Names of the uploaded files the page refers to; `null` leaves the image out. */
export interface SalesInvoiceDocumentAssets {
    logo: string | null;
    stamp: string | null;
    signature: string | null;
    /** The QR code of the link; a draft has no link. */
    qr: string | null;
    /** The body's font files. */
    fontRegular: string;
    fontBold: string;
}

const number = new Intl.NumberFormat("fa-IR");
const percent = new Intl.NumberFormat("fa-IR", { maximumFractionDigits: 2 });
const jalali = new Intl.DateTimeFormat("fa-IR-u-ca-persian", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    timeZone: "Asia/Tehran",
});

/** The big words behind the page, by state. */
const WATERMARKS: Partial<Record<SalesInvoiceDocumentMark, string>> = {
    draft: "پیش‌نویس",
    cancelled: "لغو شده",
    superseded: "نسخهٔ قبلی",
};

/** Stored amounts are Rial; the document prints the shop's display currency. */
function money(rial: number, currency: string): string {
    return number.format(currency === "IRR" ? rial : rial / 10);
}

/** A code, phone or SKU: kept left-to-right and unbroken by the Persian text around it. */
function code(value: string): string {
    return `<bdi dir="ltr" class="code">${escapeHtml(value)}</bdi>`;
}

/** Free text that keeps its own direction. */
function text(value: string): string {
    return `<bdi>${escapeHtml(value)}</bdi>`;
}

/** `+98912…` as people write it, `0912…`, in Persian digits. */
function phone(value: string): string {
    return code(persianDigits(value.replace(/^\+98/, "0")));
}

function digits(value: string): string {
    return code(persianDigits(value));
}

/** A label and its value; nothing when the value is missing. `value` is ready HTML. */
function field(label: string, value: string | null, wide = false): string {
    if (value === null || value === "") return "";
    return `<div class="field${wide ? " wide" : ""}"><dt>${label}:</dt><dd>${value}</dd></div>`;
}

/** {@link field} for an optional stored value. */
function optional(label: string, value: string | null, format: (value: string) => string, wide = false): string {
    return field(label, value === null || value.trim() === "" ? null : format(value), wide);
}

function sellerBox(view: SalesInvoiceDocumentView): string {
    const { seller } = view;
    return [
        optional("نام", seller.name, text, true),
        optional("شناسهٔ ملی", seller.national_id, digits),
        optional("کد اقتصادی", seller.economic_code, digits),
        optional("شمارهٔ ثبت", seller.registration_number, digits),
        optional("تلفن", seller.phone, phone),
        optional("کد پستی", seller.postal_code, digits),
        optional("نشانی", seller.address, text, true),
    ].join("");
}

/** The delivery address on one line: province, city, street, plate and unit. */
function addressText(address: NonNullable<SalesInvoiceDocumentView["address"]>): string {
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

function buyerBox(view: SalesInvoiceDocumentView): string {
    const { buyer, address } = view;
    const person = [buyer.first_name, buyer.last_name].filter(Boolean).join(" ") || null;
    const company = buyer.kind === "company";
    const recipient = address?.recipient_name.trim() || null;
    const rows = [
        company ? optional("نام شرکت", buyer.company_name, text, true) : optional("نام", person, text, true),
        company ? optional("شناسهٔ ملی", buyer.company_national_id, digits) : optional("کد ملی", buyer.national_code, digits),
        company ? optional("کد اقتصادی", buyer.economic_code, digits) : "",
        company ? optional("شمارهٔ ثبت", buyer.registration_number, digits) : "",
        company ? optional("نماینده", person, text) : "",
        optional("تلفن", buyer.phone, phone),
        optional("کد پستی", address?.postcode ?? buyer.postal_code, digits),
        address ? optional("نشانی تحویل", addressText(address), text, true) : "",
        recipient !== null && recipient !== person ? optional("گیرنده", recipient, text) : "",
        address && address.recipient_phone !== buyer.phone ? optional("تلفن گیرنده", address.recipient_phone, phone) : "",
    ].join("");
    return rows === "" ? `<div class="field wide muted">—</div>` : rows;
}

function lineRow(line: SalesInvoiceDocumentView["lines"][number], index: number, view: SalesInvoiceDocumentView): string {
    const amount = (rial: number) => money(rial, view.currencyDisplay);
    const orDash = (rial: number) => (rial === 0 ? "—" : amount(rial));
    const terms = line.variant_terms.map((term) => (term.attribute ? `${term.attribute}: ${term.term}` : term.term)).join("، ");
    const description = [
        `<div class="name">${text(line.name)}</div>`,
        terms ? `<div class="sub">${text(terms)}</div>` : "",
        line.sku ? `<div class="sub">کد کالا: ${code(line.sku)}</div>` : "",
        line.note ? `<div class="sub note">${escapeHtml(line.note)}</div>` : "",
    ].join("");
    const unit = line.unit ? ` <span class="unit">${text(line.unit)}</span>` : "";
    const rate =
        view.taxEnabled && line.tax_rate_bp > 0 ? `<div class="sub">٪${percent.format(line.tax_rate_bp / 100)}</div>` : "";
    return `<tr>
<td class="center">${number.format(index + 1)}</td>
<td class="description">${description}</td>
<td class="center">${formatQuantity(line.quantity_milli, "fa-IR")}${unit}</td>
<td>${amount(line.unit_price)}</td>
<td>${orDash(line.line_discount)}</td>
<td>${amount(line.net)}</td>
<td>${orDash(line.tax)}${rate}</td>
<td class="strong">${amount(line.total)}</td>
</tr>`;
}

function totalsTable(view: SalesInvoiceDocumentView, currency: string): string {
    const { totals } = view;
    const amount = (rial: number) => money(rial, view.currencyDisplay);
    const row = (label: string, value: string) => `<div class="total"><span>${label}</span><span>${value}</span></div>`;
    const taxLabel = view.pricesIncludeTax ? "مالیات (در قیمت‌ها لحاظ شده)" : "مالیات";
    const shipping = view.shippingTitle ? `هزینهٔ ارسال (${text(view.shippingTitle)})` : "هزینهٔ ارسال";
    return [
        row("جمع", amount(totals.subtotal)),
        totals.discount_total > 0 ? row("تخفیف", `${amount(totals.discount_total)}−`) : "",
        view.taxEnabled ? row(taxLabel, amount(totals.tax_total)) : "",
        totals.shipping_total > 0 || view.shippingTitle ? row(shipping, amount(totals.shipping_total)) : "",
        `<div class="total grand"><span>مبلغ قابل پرداخت</span><span>${amount(totals.grand_total)} ${currency}</span></div>`,
    ].join("");
}

/** The grand total in words, in the currency it is printed in. */
function inWords(view: SalesInvoiceDocumentView, currency: string): string {
    const rial = view.totals.grand_total;
    return `${numberToPersianWords(view.currencyDisplay === "IRR" ? rial : rial / 10)} ${currency}`;
}

function headerFacts(view: SalesInvoiceDocumentView): string {
    const deadline = view.kind === "proforma" ? "معتبر تا" : "مهلت پرداخت";
    const waiting = view.mark === "open" || view.mark === "paying" || view.mark === "expired";
    return [
        field("شماره", view.number === null ? null : number.format(view.number).replaceAll("٬", "")),
        view.proformaNumber === null ? "" : field("شمارهٔ پیش‌فاکتور", number.format(view.proformaNumber).replaceAll("٬", "")),
        field("تاریخ", view.issuedAt === null ? null : jalali.format(view.issuedAt)),
        waiting && view.expiresAt !== null ? field(deadline, deadlineText(view.expiresAt.toISOString(), "fa")) : "",
        view.mark === "superseded" ? field("نسخه", number.format(view.version)) : "",
    ].join("");
}

function qrCaption(mark: SalesInvoiceDocumentMark): string {
    if (mark === "paid") return "اعتبارسنجی فاکتور";
    if (mark === "cancelled" || mark === "expired") return "برای مشاهدهٔ آنلاین اسکن کنید";
    return "برای مشاهده و پرداخت آنلاین اسکن کنید";
}

function image(name: string | null, className: string): string {
    return name === null ? "" : `<img class="${className}" src="${escapeHtml(name)}" alt="">`;
}

/**
 * The page numbers are a CSS margin box: Chromium's own footer template prints Latin digits and never
 * applies a font it is given, while a margin box uses the page's font and the `persian` counter style.
 */
function styles(assets: SalesInvoiceDocumentAssets): string {
    return `
@font-face { font-family: Vazirmatn; font-weight: 400; src: url("${assets.fontRegular}") format("truetype"); }
@font-face { font-family: Vazirmatn; font-weight: 700; src: url("${assets.fontBold}") format("truetype"); }
@page { size: A4; margin: 0.5in 0.5in 0.6in; @bottom-center { font-family: Vazirmatn; font-size: 9px; color: #52525b; content: "صفحهٔ " counter(page, persian) " از " counter(pages, persian); } }
* { box-sizing: border-box; margin: 0; padding: 0; }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { font-family: Vazirmatn, sans-serif; font-size: 10px; line-height: 1.8; color: #18181b; background: #fff; }
bdi { unicode-bidi: isolate; }
.code { white-space: nowrap; }
.muted { color: #71717a; }
header { display: flex; justify-content: space-between; align-items: flex-start; gap: 24px; padding-bottom: 12px; border-bottom: 2px solid #18181b; }
.brand { flex: 1; display: flex; align-items: center; gap: 12px; min-width: 0; }
.brand h2 { font-size: 15px; line-height: 1.6; overflow-wrap: anywhere; }
.logo { max-width: 120px; max-height: 56px; object-fit: contain; }
.title { flex: none; min-width: 200px; }
.title h1 { font-size: 18px; line-height: 1.6; }
dl .field { display: flex; gap: 4px; }
dt { flex: none; color: #71717a; }
dd { min-width: 0; overflow-wrap: anywhere; }
.parties { display: flex; gap: 12px; margin: 12px 0; break-inside: avoid; }
.party { flex: 1; min-width: 0; border: 1px solid #d4d4d8; border-radius: 6px; padding: 8px 12px; }
.party h3 { font-size: 11px; margin-bottom: 4px; }
.party dl { display: flex; flex-wrap: wrap; column-gap: 16px; }
.party .wide { flex-basis: 100%; }
table { width: 100%; border-collapse: collapse; table-layout: fixed; }
thead { display: table-header-group; }
tr { break-inside: avoid; }
th, td { border: 1px solid #d4d4d8; padding: 5px 6px; vertical-align: top; text-align: start; overflow-wrap: anywhere; }
th { background: #f4f4f5; font-size: 9px; line-height: 1.6; }
.center { text-align: center; }
.strong { font-weight: 700; }
.name { font-weight: 700; }
.sub, .unit { color: #52525b; font-size: 9px; }
.note { white-space: pre-line; }
.closing { break-inside: avoid; break-before: avoid; }
.hint { display: flex; justify-content: space-between; gap: 12px; margin-top: 4px; font-size: 9px; color: #52525b; }
.summary { display: flex; gap: 16px; align-items: flex-start; margin-top: 10px; }
.words { flex: 1; min-width: 0; }
.words p + p { margin-top: 2px; }
.totals { flex: none; width: 290px; border: 1px solid #d4d4d8; border-radius: 6px; overflow: hidden; }
.total { display: flex; justify-content: space-between; gap: 12px; padding: 4px 12px; }
.total span:first-child { min-width: 0; overflow-wrap: anywhere; }
.total span:last-child { flex: none; }
.grand { background: #f4f4f5; font-weight: 700; font-size: 12px; border-top: 1px solid #d4d4d8; padding: 7px 12px; }
.text { margin-top: 12px; }
.text h3 { font-size: 10px; }
.text p { white-space: pre-line; overflow-wrap: anywhere; }
.band { display: flex; justify-content: space-between; align-items: flex-end; gap: 24px; margin-top: 16px; break-inside: avoid; }
.scan { display: flex; align-items: center; gap: 10px; max-width: 280px; }
.qr { width: 92px; height: 92px; }
.signing { margin-inline-start: auto; width: 230px; text-align: center; }
.marks { position: relative; display: flex; justify-content: center; align-items: center; height: 96px; }
.stamp, .signature { max-width: 110px; max-height: 92px; object-fit: contain; }
.signature { margin-inline-start: -28px; }
.signing p { border-top: 1px solid #a1a1aa; padding-top: 4px; }
.paid { flex: none; margin-top: 8px; transform: rotate(-8deg); border: 2px solid #15803d; border-radius: 6px; padding: 2px 14px; color: #15803d; text-align: center; opacity: 0.85; }
.paid strong { display: block; font-size: 16px; line-height: 1.6; }
.watermark { position: fixed; inset: 0; display: flex; align-items: center; justify-content: center; z-index: 1; pointer-events: none; }
.watermark span { transform: rotate(-32deg); font-size: 110px; font-weight: 700; line-height: 1.6; white-space: nowrap; color: #71717a; opacity: 0.16; }
.watermark.cancelled span { color: #b91c1c; }
`;
}

/** The page of one document. */
export function renderSalesInvoiceHtml(view: SalesInvoiceDocumentView, assets: SalesInvoiceDocumentAssets): string {
    const title = view.kind === "proforma" ? "پیش‌فاکتور" : "فاکتور فروش";
    const currency = view.currencyDisplay === "IRR" ? "ریال" : "تومان";
    const watermark = WATERMARKS[view.mark];
    const paidOn = view.paidAt === null ? "" : `<span>${jalali.format(view.paidAt)}</span>`;
    const shared = view.totals.discount_total > 0 ? "<span>سهم هر ردیف از تخفیف کلی در ستون «جمع» کم شده است.</span>" : "";
    const words =
        view.totals.grand_total > 0 ? `<p class="muted">مبلغ به حروف:</p><p class="strong">${inWords(view, currency)}</p>` : "";
    const block = (heading: string, body: string | null) =>
        body === null || body.trim() === ""
            ? ""
            : `<section class="text">${heading ? `<h3>${heading}</h3>` : ""}<p>${escapeHtml(body)}</p></section>`;

    return `<!doctype html>
<html lang="fa" dir="rtl">
<head><meta charset="utf-8"><title>${title}</title><style>${styles(assets)}</style></head>
<body>
${watermark ? `<div class="watermark ${view.mark}"><span>${watermark}</span></div>` : ""}
<header>
<div class="brand">${image(assets.logo, "logo")}<h2>${text(view.seller.name ?? "")}</h2></div>
${view.mark === "paid" ? `<div class="paid"><strong>پرداخت شد</strong>${paidOn}</div>` : ""}
<div class="title"><h1>${title}</h1><dl>${headerFacts(view)}</dl></div>
</header>
<div class="parties">
<section class="party"><h3>مشخصات فروشنده</h3><dl>${sellerBox(view)}</dl></section>
<section class="party"><h3>مشخصات خریدار</h3><dl>${buyerBox(view)}</dl></section>
</div>
<table>
<colgroup><col style="width:5%"><col style="width:29%"><col style="width:10%"><col style="width:12%"><col style="width:10%"><col style="width:12%"><col style="width:9%"><col style="width:13%"></colgroup>
<thead><tr><th class="center">ردیف</th><th>شرح کالا/خدمت</th><th class="center">تعداد/مقدار</th><th>مبلغ واحد</th><th>تخفیف</th><th>مبلغ پس از تخفیف</th><th>مالیات</th><th>جمع</th></tr></thead>
<tbody>
${view.lines.map((line, position) => lineRow(line, position, view)).join("\n")}
</tbody>
</table>
<div class="closing">
<div class="hint"><span>مبالغ به ${currency}</span>${shared}</div>
<div class="summary"><div class="words">${words}</div><div class="totals">${totalsTable(view, currency)}</div></div>
</div>
${block("توضیحات", view.notesCustomer)}
${block("", view.seller.footer_note)}
<div class="band">
${assets.qr === null ? "" : `<div class="scan">${image(assets.qr, "qr")}<p>${qrCaption(view.mark)}</p></div>`}
<div class="signing"><div class="marks">${image(assets.stamp, "stamp")}${image(assets.signature, "signature")}</div><p>مهر و امضای فروشنده</p></div>
</div>
</body>
</html>`;
}
