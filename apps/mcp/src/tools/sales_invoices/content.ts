import { z } from "zod";

import { fitItems, TARGET_BYTES } from "../../conventions/budget";
import { maybeMoneyOut, moneyOutput } from "../../conventions/money";
import { clip, untrustedLine, untrustedLineOutput } from "../../conventions/text";
import { num, text } from "../common";
import type { ShopContext } from "../shop_context";

import { percentOf, quantityOf, type Row, rowOf, rowsOf, SHOWN_ROWS } from "./shared";

/**
 * A sales invoice's content as `sales_invoice_get` answers it, for the current document and an earlier
 * version alike (`docs/mcp.md` §5.12), within the response budget of §6.5.
 */

const ADDRESS_SOURCE = "sales_invoice.address";

const discount = z.object({ kind: z.string(), percent: z.number().nullable(), amount: moneyOutput.nullable() });

export const contentFields = {
    kind: z.string(),
    buyer: z.object({
        kind: z.string(),
        first_name: z.string().nullable(),
        last_name: z.string().nullable(),
        phone: z.string().nullable(),
        company_name: z.string().nullable(),
        national_code: z.string().nullable(),
        company_national_id: z.string().nullable(),
        economic_code: z.string().nullable(),
        registration_number: z.string().nullable(),
        postal_code: z.string().nullable(),
    }),
    address: z
        .object({
            recipient_name: untrustedLineOutput,
            recipient_phone: z.string().nullable(),
            province: untrustedLineOutput,
            city: untrustedLineOutput,
            address_1: untrustedLineOutput,
            address_2: untrustedLineOutput,
            plaque: untrustedLineOutput,
            unit: untrustedLineOutput,
            postcode: z.string().nullable(),
        })
        .nullable(),
    lines: z.array(
        z.object({
            /** The row's id in the current document; absent in an earlier version. */
            id: z.number().optional(),
            kind: z.string(),
            product_id: z.number().nullable(),
            variation_id: z.number().nullable(),
            name: z.string(),
            sku: z.string().nullable(),
            unit: z.string().nullable(),
            quantity: z.number(),
            unit_price: moneyOutput.nullable(),
            discount,
            tax_percent: z.number().nullable(),
            total: moneyOutput.nullable(),
            note: z.string().nullable(),
        }),
    ),
    lines_truncated: z.boolean().optional(),
    discount,
    shipping: z.object({ mode: z.string(), title: z.string().nullable(), amount: moneyOutput.nullable() }),
    tax_enabled: z.boolean(),
    prices_include_tax: z.boolean(),
    totals: z.object({
        subtotal: moneyOutput.nullable(),
        line_discount: moneyOutput.nullable(),
        discount: moneyOutput.nullable(),
        tax: moneyOutput.nullable(),
        shipping: moneyOutput.nullable(),
        grand_total: moneyOutput.nullable(),
    }),
    notes_customer: z.string().nullable(),
};
export const contentOutput = z.object(contentFields);
export type Content = z.infer<typeof contentOutput>;

function addressOf(value: unknown): Content["address"] {
    if (typeof value !== "object" || value === null) return null;
    const row = value as Row;
    const wrapped = (key: string) => untrustedLine(ADDRESS_SOURCE, text(row[key]));
    return {
        recipient_name: wrapped("recipient_name"),
        recipient_phone: text(row.recipient_phone),
        province: wrapped("region"),
        city: wrapped("city"),
        address_1: wrapped("address_line_1"),
        address_2: wrapped("address_line_2"),
        plaque: wrapped("plaque"),
        unit: wrapped("unit"),
        postcode: text(row.postcode),
    };
}

/**
 * The part of a document the customer sees, from the current document or a version snapshot, with its
 * first {@link SHOWN_ROWS} rows.
 */
function wholeContentOf(row: Row, context: ShopContext): Content {
    const money = (value: unknown) => maybeMoneyOut(num(value), context.money);
    const discountOf = (value: unknown) => {
        const stored = rowOf(value);
        const kind = text(stored.kind) ?? "none";
        return {
            kind,
            percent: kind === "percent" ? percentOf(stored.value) : null,
            amount: kind === "fixed" ? money(stored.value) : null,
        };
    };
    const buyer = rowOf(row.buyer);
    const shipping = rowOf(row.shipping);
    const totals = rowOf(row.totals);
    return {
        kind: text(row.kind) ?? "unknown",
        buyer: {
            kind: text(buyer.kind) ?? "person",
            first_name: text(buyer.first_name),
            last_name: text(buyer.last_name),
            phone: text(buyer.phone),
            company_name: text(buyer.company_name),
            national_code: text(buyer.national_code),
            company_national_id: text(buyer.company_national_id),
            economic_code: text(buyer.economic_code),
            registration_number: text(buyer.registration_number),
            postal_code: text(buyer.postal_code),
        },
        address: addressOf(row.address),
        lines: rowsOf(row.lines)
            .slice(0, SHOWN_ROWS)
            .map((line) => {
                const id = num(line.id);
                const note = text(line.note);
                return {
                    ...(id === null ? {} : { id }),
                    kind: text(line.kind) ?? "custom",
                    product_id: num(line.product_id),
                    variation_id: num(line.variation_id),
                    name: clip(text(line.name) ?? "—", 200),
                    sku: text(line.sku),
                    unit: text(line.unit),
                    quantity: quantityOf(line.quantity_milli),
                    unit_price: money(line.unit_price),
                    discount: discountOf(line.discount),
                    tax_percent: percentOf(line.tax_rate_bp),
                    total: money(line.total),
                    note: note === null ? null : clip(note, 200),
                };
            }),
        discount: discountOf(row.discount),
        shipping: { mode: text(shipping.mode) ?? "none", title: text(shipping.title), amount: money(shipping.amount) },
        tax_enabled: row.tax_enabled === true,
        prices_include_tax: row.prices_include_tax === true,
        totals: {
            subtotal: money(totals.subtotal),
            line_discount: money(totals.line_discount_total),
            discount: money(totals.discount_total),
            tax: money(totals.tax_total),
            shipping: money(totals.shipping_total),
            grand_total: money(totals.grand_total),
        },
        notes_customer: text(row.notes_customer),
    };
}

/**
 * {@link wholeContentOf} with its rows cut between rows until `build(content)` fits `budget` bytes. By
 * default only the content itself is measured, so how many rows of the current document an answer lists
 * follows from the content alone, never from the warnings, history or version beside it:
 * `sales_invoice_update_draft` can then tell whether the client could see every row.
 */
export function contentOf(
    row: Row,
    context: ShopContext,
    build: (content: Content) => unknown = (content) => content,
    budget = TARGET_BYTES,
): Content {
    const content = wholeContentOf(row, context);
    const total = rowsOf(row.lines).length;
    const withLines = (lines: readonly Content["lines"][number][]): Content => ({
        ...content,
        lines: [...lines],
        ...(lines.length < total ? { lines_truncated: true } : {}),
    });
    return withLines(fitItems(content.lines, (kept) => build(withLines(kept)), budget).kept);
}
