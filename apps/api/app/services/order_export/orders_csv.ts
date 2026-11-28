import type Order from "#models/order";
import type OrderAddress from "#models/order_address";
import type OrderCouponLine from "#models/order_coupon_line";
import type OrderLineItem from "#models/order_line_item";

/** Columns of the orders CSV, in order. Money columns are integer Rial minor units, like the API. */
export const ORDER_CSV_COLUMNS = [
    "order_number",
    "status",
    "created_at",
    "paid_at",
    "completed_at",
    "customer_name",
    "billing_email",
    "billing_phone",
    "billing_city",
    "billing_country",
    "item_count",
    "items_total_rial",
    "shipping_total_rial",
    "discount_total_rial",
    "tax_total_rial",
    "grand_total_rial",
    "payment_method",
    "coupon_codes",
    "created_via",
] as const;

export type OrderCsvColumn = (typeof ORDER_CSV_COLUMNS)[number];
export type OrderCsvRow = Record<OrderCsvColumn, string | number>;

type ExportableOrder = Order & {
    lineItems?: OrderLineItem[];
    couponLines?: OrderCouponLine[];
    billingAddress?: OrderAddress | null;
};

/**
 * One CSV row per order. `statusLabel` localises the status (Persian operators read `در حال پردازش`,
 * not `processing`); timestamps stay ISO-8601 UTC so spreadsheets sort them correctly.
 */
export function orderToCsvRow(order: ExportableOrder, statusLabel: (status: string) => string): OrderCsvRow {
    const billing = order.billingAddress ?? null;
    const lines = order.lineItems ?? [];
    return {
        order_number: Number(order.orderNumber),
        status: statusLabel(order.status),
        created_at: order.createdAt?.toUTC().toISO() ?? "",
        paid_at: order.datePaidAt?.toUTC().toISO() ?? "",
        completed_at: order.dateCompletedAt?.toUTC().toISO() ?? "",
        customer_name: billing ? `${billing.firstName ?? ""} ${billing.lastName ?? ""}`.trim() : "",
        billing_email: order.billingEmail ?? billing?.email ?? "",
        billing_phone: billing?.phone ?? "",
        billing_city: billing?.city ?? "",
        billing_country: billing?.country ?? "",
        item_count: lines.reduce((sum, line) => sum + (line.quantity ?? 0), 0),
        items_total_rial: Number(order.itemsTotal),
        shipping_total_rial: Number(order.shippingTotal),
        discount_total_rial: Number(order.discountTotal),
        tax_total_rial: Number(order.taxTotal),
        grand_total_rial: Number(order.grandTotal),
        payment_method: order.paymentMethodTitleSnapshot ?? "",
        coupon_codes: (order.couponLines ?? [])
            .map((line) => line.codeSnapshot ?? "")
            .filter((code) => code.length > 0)
            .join("; "),
        created_via: order.createdVia ?? "",
    };
}

/**
 * RFC 4180 cell: quoted when it holds a comma, quote, CR or LF. Cells starting with `=`, `+`, `-`
 * or `@` get a leading apostrophe so a spreadsheet never evaluates customer-supplied text as a
 * formula (CSV injection). Plain signed numbers such as an E.164 phone (`+98912…`) can't be a
 * formula and are left as typed.
 */
export function csvCell(value: string | number | null | undefined): string {
    if (value === null || value === undefined) return "";
    if (typeof value === "number") return Number.isFinite(value) ? String(value) : "";
    const guarded = /^[=+\-@]/.test(value) && !/^[+-]?\d[\d\s]*$/.test(value) ? `'${value}` : value;
    return /[",\r\n]/.test(guarded) ? `"${guarded.replaceAll('"', '""')}"` : guarded;
}

/** The UTF-8 byte-order mark Excel needs to open a CSV as UTF-8 (otherwise Persian text garbles). */
export const UTF8_BOM = "\uFEFF";

/** One CRLF-terminated header line. The streaming job writes this once, then {@link csvRowLine}s. */
export function csvHeaderLine(headers: readonly string[]): string {
    return `${headers.map(csvCell).join(",")}\r\n`;
}

/** One CRLF-terminated data line, cells in `headers` order. */
export function csvRowLine(headers: readonly string[], row: Readonly<Record<string, string | number>>): string {
    return `${headers.map((h) => csvCell(row[h])).join(",")}\r\n`;
}

/** Serialises a header line plus rows (CRLF line endings, as RFC 4180 and Excel expect). */
export function toCsvLines(headers: readonly string[], rows: readonly Record<string, string | number>[]): string {
    return csvHeaderLine(headers) + rows.map((row) => csvRowLine(headers, row)).join("");
}
