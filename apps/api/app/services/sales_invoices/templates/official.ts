import { formatQuantity } from "@raayti/invoicing";

import type { SalesInvoiceDocumentAssets } from "#services/sales_invoices/document_html";
import type { SalesInvoiceDocumentView } from "#services/sales_invoices/document_view";
import {
    addressText,
    amountLabel,
    amountSize,
    baseStyles,
    buyerPerson,
    code,
    currencyName,
    deadline,
    deadlineLabel,
    digits,
    docNumber,
    type DocumentLine,
    escapeHtml,
    filled,
    image,
    inWords,
    jalali,
    money,
    number,
    paidStamp,
    percent,
    phone,
    qrCaption,
    stateLabel,
    termsText,
    text,
    watermark,
} from "#services/sales_invoices/templates/parts";

/**
 * «رسمی»: the layout of the standard Iranian «صورتحساب فروش کالا و خدمات» form. A4 landscape, black
 * on white, every party field printed with its label even when blank (an accountant expects the box),
 * and the goods table with the form's eleven columns and their sums.
 */

/** One labelled cell of a party grid; a blank value keeps the cell. */
function cell(label: string, value: string | null, span = 1): string {
    return `<div class="cell" style="grid-column: span ${span}"><span class="label">${label}:</span><span class="value">${value ?? ""}</span></div>`;
}

function sellerGrid(view: SalesInvoiceDocumentView): string {
    const { seller } = view;
    return [
        cell("نام شخص حقیقی / حقوقی", filled(seller.name, text), 2),
        cell("شمارهٔ اقتصادی", filled(seller.economic_code, digits)),
        cell("شمارهٔ ثبت / شناسهٔ ملی", filled(seller.registration_number ?? seller.national_id, digits)),
        cell("نشانی کامل", filled(seller.address, text), 2),
        cell("کد پستی ده‌رقمی", filled(seller.postal_code, digits)),
        cell("تلفن / نمابر", filled(seller.phone, phone)),
    ].join("");
}

function buyerGrid(view: SalesInvoiceDocumentView): string {
    const { buyer, address } = view;
    const company = buyer.kind === "company";
    const person = buyerPerson(view);
    const name = company ? filled(buyer.company_name, text) : filled(person, text);
    const nationalId = company
        ? filled(buyer.registration_number ?? buyer.company_national_id, digits)
        : filled(buyer.national_code, digits);
    return [
        cell("نام شخص حقیقی / حقوقی", name, 2),
        cell("شمارهٔ اقتصادی", filled(buyer.economic_code, digits)),
        cell(company ? "شمارهٔ ثبت / شناسهٔ ملی" : "کد ملی", nationalId),
        cell("نشانی کامل", filled(view.order?.billingAddress, text) ?? (address ? filled(addressText(address), text) : null), 2),
        cell(
            "کد پستی ده‌رقمی",
            filled(view.order?.billingAddress ? buyer.postal_code : (address?.postcode ?? buyer.postal_code), digits),
        ),
        cell("تلفن / نمابر", filled(buyer.phone, phone)),
    ].join("");
}

/** The form's amounts for one row. Inclusive prices keep the tax inside «پس از تخفیف». */
function lineAmounts(line: DocumentLine) {
    const discount = line.base - line.taxable;
    return { gross: line.base, discount, afterDiscount: line.taxable, tax: line.tax, total: line.total };
}

function lineRow(line: DocumentLine, index: number, view: SalesInvoiceDocumentView): string {
    const amount = (rial: number) => money(rial, view.currencyDisplay);
    const values = lineAmounts(line);
    const terms = termsText(line);
    const description = [
        `<span class="name">${text(line.name)}</span>`,
        terms ? `<span class="sub">${text(terms)}</span>` : "",
        line.note ? `<span class="sub note">${escapeHtml(line.note)}</span>` : "",
    ].join("");
    const rate =
        view.taxEnabled && line.tax_rate_bp > 0 ? `<span class="sub">٪${percent.format(line.tax_rate_bp / 100)}</span>` : "";
    return `<tr>
<td class="c">${number.format(index + 1)}</td>
<td class="c">${line.sku ? code(line.sku) : ""}</td>
<td class="desc">${description}</td>
<td class="c">${formatQuantity(line.quantity_milli, "fa-IR")}</td>
<td class="c">${line.unit ? text(line.unit) : "عدد"}</td>
<td class="n">${amount(line.unit_price)}</td>
<td class="n">${amount(values.gross)}</td>
<td class="n">${values.discount === 0 ? "۰" : amount(values.discount)}</td>
<td class="n">${amount(values.afterDiscount)}</td>
<td class="n">${amount(values.tax)}${rate}</td>
<td class="n strong">${amount(values.total)}</td>
</tr>`;
}

function sumsRow(view: SalesInvoiceDocumentView): string {
    const amount = (rial: number) => money(rial, view.currencyDisplay);
    const all = view.lines.map(lineAmounts);
    const sum = (pick: (values: ReturnType<typeof lineAmounts>) => number) =>
        all.reduce((total, values) => total + pick(values), 0);
    return `<tr class="sums">
<td colspan="6" class="label-cell">جمع کل</td>
<td class="n">${amount(sum((values) => values.gross))}</td>
<td class="n">${amount(sum((values) => values.discount))}</td>
<td class="n">${amount(sum((values) => values.afterDiscount))}</td>
<td class="n">${amount(sum((values) => values.tax))}</td>
<td class="n strong">${amount(sum((values) => values.total))}</td>
</tr>`;
}

/** The discount, fees and tax an order holds on itself; the form's columns only show what its rows carry. */
function orderRows(view: SalesInvoiceDocumentView, row: (label: string, value: string) => string) {
    if (!view.order) return { before: "", after: "" };
    const amount = (rial: number) => money(rial, view.currencyDisplay);
    const { discount_total: discount, tax_total: tax } = view.totals;
    const codes = view.order.discountCodes;
    const restOfTax = view.pricesIncludeTax ? 0 : tax - view.lines.reduce((sum, line) => sum + line.tax, 0);
    return {
        before: discount > 0 ? row(`تخفیف سفارش${codes ? ` (${text(codes)})` : ""}`, `${amount(discount)}−`) : "",
        after: [
            ...view.order.fees.map((fee) => row(text(fee.label), amount(fee.amount))),
            restOfTax > 0 ? row("مالیات و عوارض ارزش افزوده", amount(restOfTax)) : "",
        ].join(""),
    };
}

/** Shipping and the payable total under the table, as the form's last rows. */
function closingRows(view: SalesInvoiceDocumentView): string {
    const amount = (rial: number) => money(rial, view.currencyDisplay);
    const row = (label: string, value: string) =>
        `<tr><td colspan="10" class="label-cell">${label}</td><td class="n">${value}</td></tr>`;
    const shipping =
        view.totals.shipping_total > 0 || view.shippingTitle
            ? `<tr><td colspan="10" class="label-cell">هزینهٔ ارسال${view.shippingTitle ? ` (${text(view.shippingTitle)})` : ""}</td><td class="n">${amount(view.totals.shipping_total)}</td></tr>`
            : "";
    return `${orderRows(view, row).before}${shipping}${orderRows(view, row).after}<tr class="grand"><td colspan="10" class="label-cell"><div class="grand-label"><span>${amountLabel(view)}</span><span class="words">به حروف: ${inWords(view)}</span></div></td><td class="n">${amount(view.totals.grand_total)}</td></tr>`;
}

function terms(view: SalesInvoiceDocumentView): string {
    const parts = [
        `<span><b>شرایط و نحوهٔ فروش:</b> ${view.order ? (filled(view.order.paymentMethod, text) ?? "—") : "نقدی، پرداخت آنلاین"}</span>`,
        view.order?.refunded
            ? `<span><b>بازگشت وجه:</b> ${money(view.order.refunded, view.currencyDisplay)} ${currencyName(view)}</span>`
            : "",
        view.order?.notice ? `<span><b>${view.order.notice}</b></span>` : "",
        view.pricesIncludeTax ? "<span>قیمت‌ها شامل مالیات بر ارزش افزوده است.</span>" : "",
        view.mark === "paid" && view.paidAt !== null ? `<span><b>تاریخ پرداخت:</b> ${jalali.format(view.paidAt)}</span>` : "",
    ];
    const notes = [view.notesCustomer, view.seller.footer_note].filter(
        (note): note is string => note !== null && note.trim() !== "",
    );
    return `<div class="terms">
<div class="row">${parts.join("")}</div>
${notes.length === 0 ? "" : `<div class="row notes"><b>توضیحات:</b><p>${notes.map(escapeHtml).join("\n")}</p></div>`}
</div>`;
}

function styles(view: SalesInvoiceDocumentView, assets: SalesInvoiceDocumentAssets): string {
    return `${baseStyles(assets, { size: "A4 landscape", margin: "10mm 10mm 12mm", ink: "#3f3f46" })}
body { font-size: 9px; line-height: 1.7; color: #000; }
.top { display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; gap: 16px; margin-bottom: 8px; }
.logo-slot { display: flex; align-items: center; gap: 10px; min-height: 48px; }
.logo { max-width: 110px; max-height: 48px; object-fit: contain; }
.title { text-align: center; }
.title h1 { font-size: 15px; line-height: 1.5; }
.title .kind { font-size: 10px; color: #3f3f46; }
.facts { justify-self: end; border: 1px solid #000; min-width: 210px; }
.facts div { display: flex; justify-content: space-between; gap: 12px; padding: 2px 8px; }
.facts div + div { border-top: 1px solid #000; }
.facts b { font-weight: 700; }
.party { border: 1px solid #000; border-bottom: 0; break-inside: avoid; }
.party h2, .band { background: #e4e4e7; text-align: center; font-size: 9.5px; font-weight: 700; padding: 2px; border-bottom: 1px solid #000; }
.party .grid { display: grid; grid-template-columns: repeat(4, 1fr); }
.cell { display: flex; gap: 4px; padding: 3px 8px; min-height: 22px; border-bottom: 1px solid #a1a1aa; min-width: 0; }
.cell + .cell { border-inline-start: 1px solid #a1a1aa; }
.cell:nth-child(4) { border-inline-start: 0; }
.cell .label { flex: none; color: #3f3f46; }
.cell .value { min-width: 0; overflow-wrap: anywhere; font-weight: 700; }
.band { border: 1px solid #000; border-bottom: 0; }
table { width: 100%; border-collapse: collapse; }
th, td { border: 1px solid #000; padding: 3px 4px; vertical-align: middle; overflow-wrap: anywhere; }
th { background: #f4f4f5; font-size: 8px; line-height: 1.5; text-align: center; font-weight: 700; overflow-wrap: normal; }
td.c { text-align: center; }
td.c .code { white-space: normal; }
td.desc { min-width: 130px; }
td.n { font-size: ${amountSize(view, 9)}; text-align: left; direction: ltr; unicode-bidi: plaintext; white-space: nowrap; font-variant-numeric: tabular-nums; }
td.n .sub { display: block; text-align: left; }
td.desc .name { display: block; font-weight: 700; }
.sub { display: block; color: #3f3f46; font-size: 8px; }
.note { white-space: pre-line; }
.strong { font-weight: 700; }
.sums td { background: #f4f4f5; font-weight: 700; }
.label-cell { text-align: start; font-weight: 700; }
.grand td { background: #e4e4e7; font-weight: 700; font-size: 10.5px; }
.grand-label { display: flex; justify-content: space-between; gap: 16px; }
.grand .words { font-weight: 400; font-size: 9px; }
.closing { break-inside: avoid; }
.terms { border: 1px solid #000; border-top: 0; }
.terms .row { display: flex; flex-wrap: wrap; gap: 6px 24px; padding: 4px 8px; }
.terms .row + .row { border-top: 1px solid #a1a1aa; }
.terms .notes { flex-wrap: nowrap; gap: 6px; }
.terms .notes p { white-space: pre-line; overflow-wrap: anywhere; }
.sign { display: grid; grid-template-columns: 1fr 1fr auto; border: 1px solid #000; border-top: 0; break-inside: avoid; }
.sign > div { min-height: 96px; padding: 4px 8px; display: flex; flex-direction: column; align-items: center; }
.sign > div + div { border-inline-start: 1px solid #000; }
.sign .marks { flex: 1; display: flex; align-items: center; justify-content: center; }
.stamp, .signature { max-width: 100px; max-height: 76px; object-fit: contain; }
.signature { margin-inline-start: -24px; }
.scan { width: 190px; flex-direction: row !important; gap: 8px; }
.scan p { font-size: 8px; color: #3f3f46; }
.qr { width: 78px; height: 78px; }
.paid { position: absolute; top: 6px; inset-inline-end: 250px; transform: rotate(-8deg); border: 2px solid #000; padding: 1px 12px; text-align: center; }
.paid strong { display: block; font-size: 13px; line-height: 1.5; }
.head-wrap { position: relative; }
`;
}

/** The «رسمی» page of one document. */
export function renderOfficialInvoice(view: SalesInvoiceDocumentView, assets: SalesInvoiceDocumentAssets): string {
    const title = view.kind === "proforma" ? "پیش‌فاکتور فروش کالا و خدمات" : "صورتحساب فروش کالا و خدمات";
    const currency = currencyName(view);
    const due = deadline(view);
    const facts = [
        `<div><b>${view.order ? "شمارهٔ سفارش" : "شمارهٔ سریال"}:</b><span>${view.number === null ? "—" : docNumber(view.number)}</span></div>`,
        view.proformaNumber === null ? "" : `<div><b>شمارهٔ پیش‌فاکتور:</b><span>${docNumber(view.proformaNumber)}</span></div>`,
        `<div><b>تاریخ:</b><span>${view.issuedAt === null ? "—" : jalali.format(view.issuedAt)}</span></div>`,
        due === null ? "" : `<div><b>${deadlineLabel(view)}:</b><span>${due}</span></div>`,
        view.mark === "superseded" ? `<div><b>نسخه:</b><span>${number.format(view.version)}</span></div>` : "",
    ].join("");
    const sellerSign = `${image(assets.stamp, "stamp")}${image(assets.signature, "signature")}`;

    return `<!doctype html>
<html lang="fa" dir="rtl">
<head><meta charset="utf-8"><title>${title}</title><style>${styles(view, assets)}</style></head>
<body>
${watermark(view)}
<div class="head-wrap">
<div class="top">
<div class="logo-slot">${image(assets.logo, "logo")}</div>
<div class="title"><h1>${title}</h1><div class="kind">${view.order?.state.label ?? stateLabel(view.mark)}</div></div>
<div class="facts">${facts}</div>
</div>
${paidStamp(view)}
</div>
<section class="party"><h2>مشخصات فروشنده</h2><div class="grid">${sellerGrid(view)}</div></section>
<section class="party"><h2>مشخصات خریدار</h2><div class="grid">${buyerGrid(view)}</div></section>
<div class="band">مشخصات کالا یا خدمات مورد معامله</div>
<table>
<colgroup><col style="width:3.5%"><col style="width:8%"><col style="width:20.5%"><col style="width:6%"><col style="width:6%"><col style="width:9%"><col style="width:9%"><col style="width:8.5%"><col style="width:9.5%"><col style="width:9%"><col style="width:11%"></colgroup>
<thead><tr>
<th>ردیف</th><th>کد کالا</th><th>شرح کالا یا خدمات</th><th>مقدار / تعداد</th><th>واحد اندازه‌گیری</th>
<th>مبلغ واحد (${currency})</th><th>مبلغ کل (${currency})</th><th>مبلغ تخفیف (${currency})</th><th>مبلغ کل پس از تخفیف (${currency})</th>
<th>جمع مالیات و عوارض ارزش افزوده (${currency})</th><th>جمع کل مبلغ کل پس از تخفیف و مالیات (${currency})</th>
</tr></thead>
<tbody>
${view.lines.map((line, position) => lineRow(line, position, view)).join("\n")}
</tbody>
<tbody class="closing">
${sumsRow(view)}
${closingRows(view)}
</tbody>
</table>
${terms(view)}
<div class="sign">
<div><span>مهر و امضای فروشنده</span><div class="marks">${sellerSign}</div></div>
<div><span>مهر و امضای خریدار</span><div class="marks"></div></div>
${assets.qr === null ? "" : `<div class="scan">${image(assets.qr, "qr")}<p>${qrCaption(view.mark)}</p></div>`}
</div>
</body>
</html>`;
}
