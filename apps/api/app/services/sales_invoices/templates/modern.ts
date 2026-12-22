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
    rowColumns,
    safeColor,
    stateLabel,
    termsText,
    text,
    textBlock,
    watermark,
} from "#services/sales_invoices/templates/parts";

/**
 * «مدرن»: the shop's own document. A4 portrait in the storefront's accent colour: a branded header,
 * the key facts as a strip, the two parties as soft cards, a hairline table, and the payable amount in
 * a solid accent block. Only what is filled in is printed.
 */

const STATE_TONE: Record<SalesInvoiceDocumentView["mark"], string> = {
    draft: "neutral",
    open: "accent",
    paying: "accent",
    paid: "success",
    expired: "warning",
    cancelled: "danger",
    superseded: "neutral",
};

/** A label over its value; nothing when the value is missing. */
function fact(label: string, value: string | null, className = ""): string {
    return value === null
        ? ""
        : `<div class="fact ${className}"><span class="k">${label}</span><span class="v">${value}</span></div>`;
}

function line(label: string, value: string | null): string {
    return value === null ? "" : `<div class="pl"><span class="k">${label}</span><span class="v">${value}</span></div>`;
}

function sellerCard(view: SalesInvoiceDocumentView): string {
    const { seller } = view;
    return [
        `<p class="who">${text(seller.name ?? "")}</p>`,
        line("شناسهٔ ملی", filled(seller.national_id, digits)),
        line("کد اقتصادی", filled(seller.economic_code, digits)),
        line("شمارهٔ ثبت", filled(seller.registration_number, digits)),
        line("تلفن", filled(seller.phone, phone)),
        line("کد پستی", filled(seller.postal_code, digits)),
        line("نشانی", filled(seller.address, text)),
    ].join("");
}

function buyerCard(view: SalesInvoiceDocumentView): string {
    const { buyer, address } = view;
    const company = buyer.kind === "company";
    const person = buyerPerson(view);
    const name = company ? buyer.company_name : person;
    const recipient = address?.recipient_name.trim() || null;
    const rows = [
        name ? `<p class="who">${text(name)}</p>` : "",
        company ? line("نماینده", filled(person, text)) : "",
        company
            ? line("شناسهٔ ملی", filled(buyer.company_national_id, digits))
            : line("کد ملی", filled(buyer.national_code, digits)),
        company ? line("کد اقتصادی", filled(buyer.economic_code, digits)) : "",
        company ? line("شمارهٔ ثبت", filled(buyer.registration_number, digits)) : "",
        line("تلفن", filled(buyer.phone, phone)),
        line("کد پستی", filled(address?.postcode ?? buyer.postal_code, digits)),
        line("نشانی صورت‌حساب", filled(view.order?.billingAddress, text)),
        address ? line("نشانی تحویل", filled(addressText(address), text)) : "",
        recipient !== null && recipient !== person ? line("گیرنده", text(recipient)) : "",
        address && address.recipient_phone !== buyer.phone ? line("تلفن گیرنده", filled(address.recipient_phone, phone)) : "",
    ].join("");
    return rows === "" ? `<p class="empty">—</p>` : rows;
}

/** `photos`: some row has one, so a row without keeps the same indent and the names stay in one line. */
function lineRow(
    item: DocumentLine,
    index: number,
    view: SalesInvoiceDocumentView,
    photo: string | null,
    photos: boolean,
): string {
    const amount = (rial: number) => money(rial, view.currencyDisplay);
    const terms = termsText(item);
    const details = [terms ? text(terms) : "", item.sku ? `کد ${code(item.sku)}` : ""].filter(Boolean).join(" · ");
    const discount = item.line_discount;
    const columns = rowColumns(view);
    const rate =
        view.taxEnabled && item.tax_rate_bp > 0 ? `<span class="rate">٪${percent.format(item.tax_rate_bp / 100)}</span>` : "";
    return `<tr>
<td class="idx">${number.format(index + 1)}</td>
<td class="desc"><div class="item">${photos ? `<span class="photo">${image(photo, "thumb")}</span>` : ""}<div class="about"><span class="name">${text(item.name)}</span>${details ? `<span class="sub">${details}</span>` : ""}${item.note ? `<span class="sub note">${escapeHtml(item.note)}</span>` : ""}</div></div></td>
<td class="qty">${formatQuantity(item.quantity_milli, "fa-IR")}${item.unit ? `<span class="unit">${text(item.unit)}</span>` : ""}</td>
<td class="n">${amount(item.unit_price)}</td>
${columns.discount ? `<td class="n muted">${discount === 0 ? "—" : `${amount(discount)}−`}</td>` : ""}
${columns.tax ? `<td class="n muted">${item.tax === 0 ? "—" : amount(item.tax)}${rate}</td>` : ""}
<td class="n strong">${amount(item.total)}</td>
</tr>`;
}

function totals(view: SalesInvoiceDocumentView): string {
    const { totals: sums } = view;
    const amount = (rial: number) => money(rial, view.currencyDisplay);
    const row = (label: string, value: string, className = "") =>
        `<div class="tr ${className}"><span>${label}</span><span class="n">${value}</span></div>`;
    const shipping = view.shippingTitle ? `ارسال (${text(view.shippingTitle)})` : "هزینهٔ ارسال";
    return [
        row("جمع اقلام", amount(sums.subtotal)),
        sums.discount_total > 0
            ? row(
                  view.order?.discountCodes ? `تخفیف (${text(view.order.discountCodes)})` : "تخفیف",
                  `${amount(sums.discount_total)}−`,
                  "off",
              )
            : "",
        view.taxEnabled
            ? row(view.pricesIncludeTax ? "مالیات (در قیمت‌ها)" : "مالیات بر ارزش افزوده", amount(sums.tax_total))
            : "",
        sums.shipping_total > 0 || view.shippingTitle ? row(shipping, amount(sums.shipping_total)) : "",
        ...(view.order?.fees ?? []).map((fee) => row(text(fee.label), amount(fee.amount))),
    ].join("");
}

function styles(view: SalesInvoiceDocumentView, assets: SalesInvoiceDocumentAssets): string {
    const accent = safeColor(assets.brand.accent, "oklch(55% 0.17 265)");
    const ink = safeColor(assets.brand.accentInk, "#ffffff");
    return `${baseStyles(assets, { size: "A4", margin: "14mm 14mm 16mm", ink: "#71717a" })}
:root { --accent: ${accent}; --on-accent: ${ink}; --tint: color-mix(in oklch, var(--accent) 7%, white); --tint-2: color-mix(in oklch, var(--accent) 14%, white); --line: #e4e4e7; --muted: #71717a; --text: #18181b; }
body { font-size: 9.5px; line-height: 1.75; color: var(--text); }
.bar { height: 5px; border-radius: 3px; background: var(--accent); margin-bottom: 16px; }
header { display: flex; justify-content: space-between; align-items: flex-start; gap: 24px; }
.brand { display: flex; align-items: center; gap: 12px; min-width: 0; }
.logo { max-width: 120px; max-height: 54px; object-fit: contain; }
.brand h2 { font-size: 16px; line-height: 1.5; overflow-wrap: anywhere; }
.brand .tag { color: var(--muted); font-size: 9px; }
.doc { text-align: end; flex: none; }
.doc h1 { font-size: 24px; line-height: 1.3; color: var(--accent); letter-spacing: -0.2px; }
.doc .no { font-size: 11px; color: var(--muted); }
.doc .no b { color: var(--text); }
.pill { display: inline-block; margin-top: 6px; padding: 1px 10px; border-radius: 999px; font-size: 8.5px; font-weight: 700; }
.pill.accent { background: var(--tint-2); color: var(--accent); }
.pill.success { background: #dcfce7; color: #15803d; }
.pill.warning { background: #fef3c7; color: #b45309; }
.pill.danger { background: #fee2e2; color: #b91c1c; }
.pill.neutral { background: #f4f4f5; color: #52525b; }
.facts { display: flex; margin: 18px 0 14px; border: 1px solid var(--line); border-radius: 10px; overflow: hidden; break-inside: avoid; }
.fact { flex: 1; padding: 7px 12px; display: flex; flex-direction: column; min-width: 0; }
.fact + .fact { border-inline-start: 1px solid var(--line); }
.fact .k { color: var(--muted); font-size: 8.5px; }
.fact .v { font-weight: 700; font-size: 10.5px; }
.fact.due { flex: 1 0 auto; white-space: nowrap; background: var(--accent); color: var(--on-accent); }
.fact.due .k { color: var(--on-accent); opacity: 0.8; }
.parties { display: flex; gap: 12px; break-inside: avoid; }
.card { flex: 1; min-width: 0; background: var(--tint); border-radius: 10px; padding: 10px 14px; }
.card h3 { font-size: 8.5px; color: var(--accent); font-weight: 700; margin-bottom: 2px; }
.who { font-size: 11.5px; font-weight: 700; margin-bottom: 3px; overflow-wrap: anywhere; }
.pl { display: flex; gap: 6px; }
.pl .k { flex: none; color: var(--muted); }
.pl .v { min-width: 0; overflow-wrap: anywhere; }
.empty { color: var(--muted); }
table { width: 100%; border-collapse: collapse; margin-top: 16px; }
th { background: var(--tint-2); color: var(--text); font-size: 8.5px; font-weight: 700; padding: 6px 8px; text-align: start; }
th:first-child { border-start-start-radius: 8px; border-end-start-radius: 8px; }
th:last-child { border-start-end-radius: 8px; border-end-end-radius: 8px; }
th.n { text-align: end; }
td { padding: 7px 8px; border-bottom: 1px solid var(--line); vertical-align: top; overflow-wrap: anywhere; }
tbody tr:nth-child(even) td { background: #fafafa; }
.idx { color: var(--muted); text-align: center; }
th.idx { color: var(--text); }
tbody tr { break-inside: avoid; }
.item { display: flex; gap: 8px; align-items: flex-start; }
.photo { flex: none; width: 36px; height: 36px; }
.thumb { display: block; width: 36px; height: 36px; object-fit: contain; background: #ffffff; border: 1px solid var(--line); border-radius: 6px; padding: 1px; }
.about { min-width: 110px; flex: 1; }
.sub .code { white-space: normal; }
td.n { font-size: ${amountSize(view, 9.5)}; }
.desc .name { display: block; font-weight: 700; }
.sub { display: block; color: var(--muted); font-size: 8.5px; }
.note { white-space: pre-line; }
.qty { text-align: center; }
.unit { display: block; color: var(--muted); font-size: 8px; }
.n { text-align: end; white-space: nowrap; font-variant-numeric: tabular-nums; }
.muted { color: var(--muted); }
.strong { font-weight: 700; }
.rate { display: block; font-size: 8px; color: var(--muted); }
.summary { display: flex; gap: 20px; align-items: flex-start; margin-top: 14px; break-inside: avoid; }
.left { flex: 1; min-width: 0; }
.words { background: var(--tint); border-radius: 10px; padding: 8px 12px; }
.words .k { color: var(--muted); font-size: 8.5px; }
.words p { font-weight: 700; }
.box { min-width: 260px; flex: none; }
.tr { display: flex; justify-content: space-between; gap: 12px; padding: 3px 4px; }
.tr.off .n { color: #15803d; }
.grand { margin-top: 6px; background: var(--accent); color: var(--on-accent); border-radius: 10px; padding: 9px 14px; display: flex; justify-content: space-between; align-items: baseline; gap: 12px; }
.grand span:first-child { font-size: 10px; }
.grand .n { font-size: 15px; font-weight: 700; }
.grand small { font-size: 9px; font-weight: 400; margin-inline-start: 3px; }
.after { margin-top: 4px; }
.notice { margin-top: 10px; border: 1px solid var(--accent); border-radius: 10px; padding: 7px 12px; font-weight: 700; }
.text { margin-top: 12px; border-inline-start: 3px solid var(--accent); padding-inline-start: 10px; break-inside: avoid; }
.text h3 { font-size: 9px; color: var(--accent); }
.text p { white-space: pre-line; overflow-wrap: anywhere; }
.foot { display: flex; justify-content: space-between; align-items: flex-end; gap: 24px; margin-top: 18px; break-inside: avoid; }
.scan { display: flex; align-items: center; gap: 10px; border: 1px dashed var(--line); border-radius: 10px; padding: 8px 10px; max-width: 250px; }
.scan p { font-size: 8.5px; color: var(--muted); }
.scan b { display: block; color: var(--text); font-size: 9.5px; }
.qr { width: 80px; height: 80px; }
.signing { width: 210px; text-align: center; }
.marks { display: flex; justify-content: center; align-items: center; height: 84px; }
.stamp, .signature { max-width: 100px; max-height: 80px; object-fit: contain; }
.signature { margin-inline-start: -24px; }
.signing p { border-top: 1px solid var(--line); padding-top: 3px; color: var(--muted); font-size: 8.5px; }
.thanks { margin-top: 16px; padding-top: 8px; border-top: 1px solid var(--line); display: flex; justify-content: space-between; color: var(--muted); font-size: 8.5px; break-inside: avoid; }
.thanks b { color: var(--accent); }
.paid { position: absolute; top: 58px; inset-inline-end: 160px; transform: rotate(-10deg); border: 2px solid #15803d; border-radius: 8px; padding: 1px 14px; color: #15803d; text-align: center; opacity: 0.9; }
.paid strong { display: block; font-size: 15px; line-height: 1.5; }
.wrap { position: relative; }
`;
}

/** The «مدرن» page of one document. */
export function renderModernInvoice(view: SalesInvoiceDocumentView, assets: SalesInvoiceDocumentAssets): string {
    const title = view.kind === "proforma" ? "پیش‌فاکتور" : "فاکتور فروش";
    const currency = currencyName(view);
    const amount = (rial: number) => money(rial, view.currencyDisplay);
    const due = deadline(view);
    const number_ = view.number === null ? null : docNumber(view.number);
    const facts = [
        fact(view.order ? "تاریخ سفارش" : "تاریخ صدور", view.issuedAt === null ? null : jalali.format(view.issuedAt)),
        due === null ? "" : fact(deadlineLabel(view), due),
        view.mark === "paid" && view.paidAt !== null ? fact("تاریخ پرداخت", jalali.format(view.paidAt)) : "",
        view.proformaNumber === null ? "" : fact("از پیش‌فاکتور", docNumber(view.proformaNumber)),
        view.mark === "superseded" ? fact("نسخه", number.format(view.version)) : "",
        fact("روش پرداخت", filled(view.order?.paymentMethod, text)),
        fact(amountLabel(view), `${amount(view.totals.grand_total)} ${currency}`, "due"),
    ].join("");
    const website = assets.brand.website;
    const columns = rowColumns(view);
    const state = view.order?.state ?? { label: stateLabel(view.mark), tone: STATE_TONE[view.mark] };
    const refunded = view.order?.refunded ?? 0;
    const photos = assets.lineImages.some((name) => name !== null);

    return `<!doctype html>
<html lang="fa" dir="rtl">
<head><meta charset="utf-8"><title>${title}</title><style>${styles(view, assets)}</style></head>
<body>
${watermark(view)}
<div class="wrap">
<div class="bar"></div>
<header>
<div class="brand">${image(assets.logo, "logo")}<div><h2>${text(view.seller.name ?? "")}</h2>${assets.brand.tagline ? `<p class="tag">${text(assets.brand.tagline)}</p>` : ""}</div></div>
<div class="doc"><h1>${title}</h1><p class="no">${view.order ? "سفارش" : "شماره"} <b>${number_ ?? "—"}</b></p><span class="pill ${state.tone}">${state.label}</span></div>
</header>
${paidStamp(view)}
</div>
<div class="facts">${facts}</div>
<div class="parties">
<section class="card"><h3>فروشنده</h3>${sellerCard(view)}</section>
<section class="card"><h3>خریدار</h3>${buyerCard(view)}</section>
</div>
<table>
<colgroup><col style="width:5%"><col style="width:${58 - (columns.discount ? 11 : 0) - (columns.tax ? 10 : 0)}%"><col style="width:10%"><col style="width:13%">${columns.discount ? `<col style="width:11%">` : ""}${columns.tax ? `<col style="width:10%">` : ""}<col style="width:14%"></colgroup>
<thead><tr><th class="idx">#</th><th>شرح کالا / خدمت</th><th class="qty">تعداد</th><th class="n">قیمت واحد</th>${columns.discount ? `<th class="n">تخفیف</th>` : ""}${columns.tax ? `<th class="n">مالیات</th>` : ""}<th class="n">جمع (${currency})</th></tr></thead>
<tbody>
${view.lines.map((item, position) => lineRow(item, position, view, assets.lineImages[position] ?? null, photos)).join("\n")}
</tbody>
</table>
<div class="summary">
<div class="left">
${view.totals.grand_total > 0 ? `<div class="words"><span class="k">مبلغ به حروف</span><p>${inWords(view)}</p></div>` : ""}
${view.order?.notice ? `<p class="notice">${view.order.notice}</p>` : ""}
${textBlock("توضیحات", view.notesCustomer)}
${textBlock("", view.seller.footer_note)}
</div>
<div class="box">${totals(view)}<div class="grand"><span>${amountLabel(view).replace("مبلغ ", "")}</span><span class="n">${amount(view.totals.grand_total)}<small>${currency}</small></span></div>${refunded > 0 ? `<div class="tr after"><span>بازگشت وجه</span><span class="n">${amount(refunded)}</span></div>` : ""}</div>
</div>
<div class="foot">
${assets.qr === null ? "<span></span>" : `<div class="scan">${image(assets.qr, "qr")}<p><b>${view.mark === "paid" ? "اعتبارسنجی فاکتور" : "پرداخت آنلاین"}</b>${view.mark === "paid" ? "برای بررسی اصالت اسکن کنید" : qrCaption(view.mark)}</p></div>`}
<div class="signing"><div class="marks">${image(assets.stamp, "stamp")}${image(assets.signature, "signature")}</div><p>مهر و امضای فروشنده</p></div>
</div>
<div class="thanks"><span>از خرید شما سپاسگزاریم.</span>${website ? `<span>${code(website)}</span>` : "<span></span>"}</div>
</body>
</html>`;
}
