import type Order from "#models/order";
import { code128Bars } from "#services/orders/documents/barcode";
import {
    collectOnDelivery,
    deliverySlotOf,
    documentAddress,
    lineTerms,
    shippingMethodOf,
} from "#services/orders/documents/order_document_view";
import type { SalesInvoiceDocumentAssets } from "#services/sales_invoices/document_html";
import type { SalesInvoiceSeller } from "#services/sales_invoices/invoice_settings";
import {
    addressText,
    baseStyles,
    code,
    digits,
    docNumber,
    escapeHtml,
    filled,
    image,
    jalali,
    number,
    phone,
    text,
} from "#services/sales_invoices/templates/parts";

/**
 * «برگهٔ بسته‌بندی»: what the packer checks and what travels in the box. A4 portrait in black, so it reads
 * the same from any printer: the recipient in large type, the order number as a barcode, one tick box per
 * row, and no price except what the courier has to collect.
 */

/** The order number as a Code 128 barcode for the courier's scanner. */
function barcode(orderNumber: string): string {
    const { bars, modules } = code128Bars(orderNumber);
    const quiet = 10;
    const width = modules + quiet * 2;
    const rects = bars.map(([x, w]) => `<rect x="${x + quiet}" y="0" width="${w}" height="40"/>`).join("");
    return `<svg class="barcode" viewBox="0 0 ${width} 40" width="${width * 1.5}" height="40" preserveAspectRatio="none" shape-rendering="crispEdges">${rects}</svg>`;
}

function fact(label: string, value: string | null, className = ""): string {
    return value === null
        ? ""
        : `<div class="fact ${className}"><span class="k">${label}</span><span class="v">${value}</span></div>`;
}

function party(title: string, rows: (string | null)[], className = ""): string {
    return `<section class="card ${className}"><h3>${title}</h3>${rows.filter(Boolean).join("")}</section>`;
}

const row = (label: string, value: string | null) => (value === null ? null : `<p><span class="k">${label}</span> ${value}</p>`);

function styles(assets: SalesInvoiceDocumentAssets): string {
    return `${baseStyles(assets, { size: "A4", margin: "14mm 14mm 16mm", ink: "#52525b" })}
body { font-size: 10px; line-height: 1.75; color: #000; }
header { display: flex; justify-content: space-between; align-items: flex-start; gap: 24px; padding-bottom: 12px; border-bottom: 2px solid #000; }
.brand { display: flex; align-items: center; gap: 10px; min-width: 0; }
.brand h2 { font-size: 13px; overflow-wrap: anywhere; }
.logo { max-width: 100px; max-height: 44px; object-fit: contain; }
h1 { font-size: 20px; line-height: 1.4; }
.order { text-align: end; flex: none; }
.order p { font-size: 11px; }
.barcode { display: block; margin-top: 6px; margin-inline-start: auto; }
.facts { display: flex; margin: 14px 0; border: 1px solid #000; border-radius: 8px; overflow: hidden; break-inside: avoid; }
.fact { flex: 1; min-width: 0; padding: 6px 12px; display: flex; flex-direction: column; }
.fact + .fact { border-inline-start: 1px solid #000; }
.k { color: #52525b; font-size: 9px; }
.fact .v { font-weight: 700; font-size: 11px; overflow-wrap: anywhere; }
.fact.collect { flex: 1 0 auto; background: #000; color: #fff; white-space: nowrap; }
.fact.collect .k { color: #fff; }
.parties { display: flex; gap: 12px; break-inside: avoid; }
.card { flex: 1; min-width: 0; border: 1px solid #a1a1aa; border-radius: 8px; padding: 10px 14px; overflow-wrap: anywhere; }
.card.to { flex: 1.8; border: 2px solid #000; font-size: 12px; }
.card h3 { font-size: 9px; color: #52525b; }
.who { font-weight: 700; font-size: 12px; }
.to .who { font-size: 17px; line-height: 1.6; }
.to .place { font-size: 13px; }
.customer { margin-top: 12px; border: 1px dashed #000; border-radius: 8px; padding: 8px 14px; break-inside: avoid; }
.customer h3 { font-size: 9px; color: #52525b; }
.customer p { white-space: pre-line; overflow-wrap: anywhere; font-weight: 700; }
table { width: 100%; border-collapse: collapse; margin-top: 14px; }
th { font-size: 9px; padding: 5px 8px; text-align: start; border-bottom: 1.5px solid #000; }
td { padding: 8px; border-bottom: 1px solid #d4d4d8; vertical-align: middle; overflow-wrap: anywhere; }
.tick { width: 34px; }
.tick span { display: block; width: 15px; height: 15px; border: 1.5px solid #000; border-radius: 3px; }
.photo { width: 60px; padding-inline-end: 0; }
.thumb { display: block; width: 44px; height: 44px; object-fit: contain; }
.name { display: block; font-weight: 700; font-size: 11px; }
.terms { display: block; font-weight: 700; }
.sku { display: block; color: #52525b; font-size: 9px; }
.qty { width: 80px; text-align: center; }
td.qty { font-size: 16px; font-weight: 700; }
.done { display: flex; gap: 32px; margin-top: 22px; break-inside: avoid; }
.done span { flex: 1; border-bottom: 1px dotted #52525b; padding-bottom: 3px; color: #52525b; }
`;
}

/** The packing slip of one order. */
export function renderPackingSlip(
    order: Order,
    seller: SalesInvoiceSeller,
    shopName: string,
    assets: SalesInvoiceDocumentAssets,
): string {
    const to = documentAddress(order.shippingAddress ?? order.billingAddress);
    const lines = order.lineItems ?? [];
    const pieces = lines.reduce((sum, line) => sum + line.quantity, 0);
    const photos = assets.lineImages.some((name) => name !== null);
    const collect = collectOnDelivery(order);
    const method = shippingMethodOf(order);
    const slot = deliverySlotOf(order);
    const place = to === null ? "" : addressText(to);
    const senderName = seller.name ?? shopName;
    const note = order.customerNote?.trim() || null;
    const createdAt = order.createdAt?.toJSDate() ?? null;

    return `<!doctype html>
<html lang="fa" dir="rtl">
<head><meta charset="utf-8"><title>برگهٔ بسته‌بندی</title><style>${styles(assets)}</style></head>
<body>
<header>
<div><div class="brand">${image(assets.logo, "logo")}<h2>${text(shopName)}</h2></div><h1>برگهٔ بسته‌بندی</h1></div>
<div class="order"><p>سفارش <b>${docNumber(Number(order.orderNumber))}</b>${createdAt === null ? "" : ` · ${jalali.format(createdAt)}`}</p>${barcode(String(order.orderNumber))}</div>
</header>
<div class="facts">
${fact("روش ارسال", method === null ? null : text(method))}
${fact("زمان تحویل", slot)}
${fact("اقلام", `${number.format(lines.length)} قلم، ${number.format(pieces)} عدد`)}
${fact("دریافت در محل", collect, "collect")}
</div>
<div class="parties">
${party(
    "گیرنده",
    [
        `<p class="who">${to?.recipient_name ? text(to.recipient_name) : "—"}</p>`,
        filled(place, (value) => `<p class="place">${text(value)}</p>`),
        row("کد پستی", filled(to?.postcode, digits)),
        row("تلفن", filled(to?.recipient_phone, phone)),
    ],
    "to",
)}
${party("فرستنده", [
    `<p class="who">${text(senderName)}</p>`,
    filled(seller.address, (value) => `<p>${text(value)}</p>`),
    row("کد پستی", filled(seller.postal_code, digits)),
    row("تلفن", filled(seller.phone, phone)),
])}
</div>
${note === null ? "" : `<section class="customer"><h3>یادداشت مشتری</h3><p>${escapeHtml(note)}</p></section>`}
<table>
<thead><tr><th class="tick"></th>${photos ? `<th class="photo"></th>` : ""}<th>کالا</th><th class="qty">تعداد</th></tr></thead>
<tbody>
${lines
    .map((line, position) => {
        const terms = lineTerms(line)
            .map((term) => (term.attribute ? `${term.attribute}: ${term.term}` : term.term))
            .join("، ");
        return `<tr>
<td class="tick"><span></span></td>
${photos ? `<td class="photo">${image(assets.lineImages[position] ?? null, "thumb")}</td>` : ""}
<td><span class="name">${text(line.nameSnapshot)}</span>${terms ? `<span class="terms">${text(terms)}</span>` : ""}${line.skuSnapshot ? `<span class="sku">کد ${code(line.skuSnapshot)}</span>` : ""}</td>
<td class="qty">${number.format(line.quantity)}</td>
</tr>`;
    })
    .join("\n")}
</tbody>
</table>
<div class="done"><span>بسته‌بندی:</span><span>تاریخ:</span></div>
</body>
</html>`;
}
