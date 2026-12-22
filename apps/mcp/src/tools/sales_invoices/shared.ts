import { z } from "zod";

import { toolError } from "../../api/errors";
import { fitItems } from "../../conventions/budget";
import { maybeMoneyOut, moneyInput, moneyOutput, toRial } from "../../conventions/money";
import { clip } from "../../conventions/text";
import { num, shopOutput, text } from "../common";
import type { ShopContext } from "../shop_context";

/**
 * Pieces the sales-invoice tools share (`docs/mcp.md` §5.12): the row, discount and shipping inputs
 * with their API bodies, and the document pieces every answer shows. An AI app writes drafts only; a
 * person sends, renews and cancels in the dashboard, and the API enforces it for every grant.
 */

export const SALES_INVOICES_PATH = "/api/v1/admin/sales-invoices";

export type Row = Record<string, unknown>;

/** The API stores quantities in thousandths and percents in basis points. */
const QUANTITY_SCALE = 1_000;
const BASIS_POINTS_PER_PERCENT = 100;
/** The API's row limit (`INVOICE_LIMITS.lines.max` in `@raayti/invoicing`). */
export const MAX_ROWS = 200;
/**
 * The most rows an answer lists; long rows are cut earlier (`contentOf`). A longer document's rows are changed in the dashboard only: `lines`
 * replaces the whole list, so a client that saw part of it would drop the rest.
 */
export const SHOWN_ROWS = 50;
/** The most row warnings an answer lists, so they leave room for the rows. */
const SHOWN_ROW_WARNINGS = 10;

export const idInput = z.number().int().positive();
export const invoiceIdInput = idInput.describe("Document id (from sales_invoices_list), not its number.");

export const discountInput = z
    .union([z.object({ percent: z.number().min(0).max(100) }).strict(), z.object({ amount: moneyInput }).strict()])
    .describe("{ percent } or { amount: { amount, unit } }.");
type DiscountInput = z.infer<typeof discountInput>;

export const shippingInput = z
    .object({
        amount: moneyInput,
        title: z.string().trim().min(1).max(200).optional().describe("Shown to the customer; default «هزینهٔ ارسال»."),
    })
    .strict()
    .describe("Shipping cost (هزینهٔ ارسال). A document with shipping asks the customer for an address.");
type ShippingInput = z.infer<typeof shippingInput>;

/** The fields of a row both writes take. */
const rowFields = {
    product_id: idInput.optional().describe("A catalog product; leave out for a free row (خدمات، اجرت)."),
    variation_id: idInput.optional().describe("Required for a variable product."),
    name: z.string().trim().min(1).max(255).optional().describe("Required for a free row; a product row defaults to its name."),
    unit: z.string().trim().min(1).max(24).optional().describe("Unit label (عدد، متر، ساعت); default «عدد»."),
    unit_price: moneyInput
        .optional()
        .describe("Price of one unit; required for a free row, a product row defaults to its current price."),
    discount: discountInput.nullable().optional().describe("Discount on this row; null removes it."),
    note: z.string().trim().max(500).nullable().optional(),
};
const quantityInput = z.number().positive().max(1_000_000).describe("Whole for a product; up to 3 decimals for a free row.");

export const newLineInput = z.object({ ...rowFields, quantity: quantityInput }).strict();
export const lineInput = z
    .object({
        id: idInput
            .optional()
            .describe("A row the draft already has: the fields you leave out keep their values. Not with product_id."),
        ...rowFields,
        quantity: quantityInput
            .optional()
            .describe("Required for a new row. Whole for a product, up to 3 decimals for a free row."),
    })
    .strict();
type LineInput = z.infer<typeof lineInput>;

function scaled(value: number, scale: number, field: string, message: string): number {
    const raw = value * scale;
    const rounded = Math.round(raw);
    if (Math.abs(raw - rounded) > 1e-6) throw toolError("INVALID_INPUT", message, { field, fix: `Fix \`${field}\`.` });
    return rounded;
}

/** A discount as the API takes it (`{ kind, value }`, percent in basis points, money in Rial). */
export function discountBody(discount: DiscountInput | null, field: string): Row {
    if (discount === null) return { kind: "none", value: 0 };
    if ("percent" in discount) {
        const name = `${field}.percent`;
        const message = "A percent takes at most two decimal places.";
        return { kind: "percent", value: scaled(discount.percent, BASIS_POINTS_PER_PERCENT, name, message) };
    }
    return { kind: "fixed", value: toRial(discount.amount, `${field}.amount`) };
}

/**
 * A shipping cost as the API takes it; `null` is no shipping. The API resets what a shipping block
 * leaves out, so an amount without a title keeps the title and the shop method of `stored`, the
 * draft's own shipping. A title makes it a typed cost of its own.
 */
export function shippingBody(shipping: ShippingInput | null, stored: Row = {}): Row {
    if (shipping === null) return { mode: "none" };
    const amount = toRial(shipping.amount, "shipping.amount");
    if (shipping.title !== undefined) return { mode: "amount", amount, title: shipping.title };
    const title = text(stored.title);
    const kept = title === null ? {} : { title };
    if (stored.mode === "method") return { mode: "method", method_code: text(stored.method_code), amount, ...kept };
    return { mode: "amount", amount, ...kept };
}

/** The row fields a call gave, in the API's names and units. */
function givenFields(line: LineInput, field: string): Row {
    const body: Row = {};
    if (line.name !== undefined) body.name = line.name;
    if (line.unit !== undefined) body.unit = line.unit;
    if (line.note !== undefined) body.note = line.note;
    if (line.unit_price !== undefined) body.unit_price = toRial(line.unit_price, `${field}.unit_price`);
    if (line.discount !== undefined) body.discount = discountBody(line.discount, `${field}.discount`);
    if (line.quantity !== undefined) {
        const message = "A quantity takes at most three decimal places.";
        body.quantity_milli = scaled(line.quantity, QUANTITY_SCALE, `${field}.quantity`, message);
    }
    return body;
}

function missing(field: string, message: string) {
    return toolError("INVALID_INPUT", message, { field, fix: `Give \`${field}\` and call the tool again.` });
}

/**
 * The API's `lines` (always the whole list). The API resets a field a row leaves out, so a row
 * continued by `id` is filled from `stored` first; its product stays out of the body, which keeps the
 * row's catalog snapshot.
 */
export function linesBody(lines: readonly LineInput[], stored: readonly Row[] = []): Row[] {
    const storedById = new Map(stored.map((row) => [num(row.id), row]));
    return lines.map((line, index) => {
        const field = `lines.${index}`;
        const given = givenFields(line, field);
        if (line.id !== undefined) {
            const row = storedById.get(line.id);
            if (row === undefined) {
                throw toolError("INVALID_INPUT", `The draft has no row ${line.id}.`, {
                    field: `${field}.id`,
                    fix: "Row ids change on every save; read them again with sales_invoice_get.",
                });
            }
            if (line.product_id !== undefined || line.variation_id !== undefined) {
                throw toolError("INVALID_INPUT", "A stored row keeps its product.", {
                    field: `${field}.product_id`,
                    fix: "Leave out id to replace the row with another product.",
                });
            }
            const kept = Object.fromEntries(
                ["kind", "name", "sku", "unit", "quantity_milli", "unit_price", "discount", "tax_rate_bp", "note"].map((key) => [
                    key,
                    row[key],
                ]),
            );
            return { ...kept, ...given, id: line.id };
        }
        if (line.quantity === undefined) throw missing(`${field}.quantity`, "A new row needs a quantity.");
        if (line.product_id !== undefined) {
            const variation = line.variation_id === undefined ? {} : { variation_id: line.variation_id };
            return { kind: "product", product_id: line.product_id, ...variation, ...given };
        }
        if (line.variation_id !== undefined) throw missing(`${field}.product_id`, "A variation needs its product.");
        if (line.name === undefined) throw missing(`${field}.name`, "A free row needs a name.");
        if (line.unit_price === undefined) throw missing(`${field}.unit_price`, "A free row needs a unit price.");
        return { kind: "custom", ...given };
    });
}

export function rowsOf(value: unknown): Row[] {
    return Array.isArray(value) ? (value as Row[]) : [];
}

export function rowOf(value: unknown): Row {
    return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Row) : {};
}

/** The number of the document's own kind (`null`: a direct invoice has none before it is sent). */
export function numberOf(row: Row): number | null {
    return num(row.kind === "proforma" ? row.proforma_number : row.invoice_number);
}

/** `Proforma 1024 (draft)` / `Invoice (draft, no number yet)`. */
export function documentLabel(document: { kind: string; number: number | null; state: string }): string {
    const kind = document.kind === "proforma" ? "Proforma" : "Invoice";
    return document.number === null
        ? `${kind} (${document.state}, no number yet)`
        : `${kind} ${document.number} (${document.state})`;
}

export function percentOf(basisPoints: unknown): number | null {
    const value = num(basisPoints);
    return value === null ? null : value / BASIS_POINTS_PER_PERCENT;
}

export function quantityOf(milli: unknown): number {
    return (num(milli) ?? 0) / QUANTITY_SCALE;
}

export const warningOutput = z.object({
    code: z.string(),
    /** 1-based position of the row it is about; `null` for the whole document. */
    row: z.number().nullable(),
    name: z.string().nullable(),
    current_price: moneyOutput.nullable(),
});

export const warningsOutputFields = {
    warnings: z.array(warningOutput),
    /** More rows have warnings than are listed; the dashboard shows them all. */
    warnings_truncated: z.boolean().optional(),
};
type Warnings = z.infer<z.ZodObject<typeof warningsOutputFields>>;

/**
 * The API's warnings with the row they are about by its place and name: every document warning and the
 * first {@link SHOWN_ROW_WARNINGS} row warnings.
 */
export function warningsOf(document: Row, context: ShopContext): Warnings {
    const lines = rowsOf(document.lines);
    const all = rowsOf(document.warnings);
    const listed = new Set(all.filter((warning) => num(warning.line) !== null).slice(0, SHOWN_ROW_WARNINGS));
    const shown = all.filter((warning) => num(warning.line) === null || listed.has(warning));
    const warnings = shown.map((warning) => {
        const position = num(warning.line);
        const name = position === null ? null : text(lines[position]?.name);
        return {
            code: text(warning.code) ?? "unknown",
            row: position === null ? null : position + 1,
            name: name === null ? null : clip(name, 120),
            current_price: maybeMoneyOut(num(warning.current_price), context.money),
        };
    });
    return { warnings, ...(shown.length < all.length ? { warnings_truncated: true } : {}) };
}

export function warningsText(warnings: ReadonlyArray<z.infer<typeof warningOutput>>): string | null {
    if (warnings.length === 0) return null;
    const parts = warnings.slice(0, 6).map((entry) => (entry.row === null ? entry.code : `${entry.code} (row ${entry.row})`));
    const more = warnings.length > 6 ? " and more" : "";
    return `Warnings: ${parts.join(", ")}${more}.`;
}

/** What a draft write answers, so the merchant hears that nothing reached the customer. */
export const NEXT_STEP =
    "This is a draft: nothing was sent to the customer. A shop member must review and send it in the Raayti dashboard (admin_url).";

/** The document as a write answers it: the API masks the buyer's contact and legal details. */
export const writtenOutput = z.object({
    id: z.number(),
    kind: z.string(),
    state: z.string(),
    number: z.number().nullable(),
    shipping: z.object({ mode: z.string(), title: z.string().nullable(), amount: moneyOutput.nullable() }),
    grand_total: moneyOutput.nullable(),
    updated_at: z.string().nullable(),
    lines: z.array(
        z.object({
            id: z.number(),
            name: z.string(),
            quantity: z.number(),
            unit_price: moneyOutput.nullable(),
            total: moneyOutput.nullable(),
        }),
    ),
    lines_truncated: z.boolean().optional(),
});
export type Written = z.infer<typeof writtenOutput>;

export const writeOutputFields = {
    invoice: writtenOutput,
    ...warningsOutputFields,
    next_step: z.string(),
    admin_url: z.string(),
    shop: shopOutput,
};

export function writtenOf(document: Row, context: ShopContext): Written {
    const money = (value: unknown) => maybeMoneyOut(num(value), context.money);
    const lines = rowsOf(document.lines);
    const shipping = rowOf(document.shipping);
    const out: Written = {
        id: num(document.id) ?? 0,
        kind: text(document.kind) ?? "unknown",
        state: text(document.state) ?? "draft",
        number: numberOf(document),
        shipping: { mode: text(shipping.mode) ?? "none", title: text(shipping.title), amount: money(shipping.amount) },
        grand_total: money(document.grand_total),
        updated_at: text(document.updated_at),
        lines: lines.slice(0, SHOWN_ROWS).map((line) => ({
            id: num(line.id) ?? 0,
            name: clip(text(line.name) ?? "—", 200),
            quantity: quantityOf(line.quantity_milli),
            unit_price: money(line.unit_price),
            total: money(line.total),
        })),
    };
    out.lines = fitItems(out.lines, (kept) => ({ ...out, lines: kept })).kept;
    if (lines.length > out.lines.length) out.lines_truncated = true;
    return out;
}

/** The text block of a write: what the draft holds now, its warnings and what a person does next. */
export function writtenText(
    head: string,
    invoice: Written,
    warnings: ReadonlyArray<z.infer<typeof warningOutput>>,
    adminUrl: string,
    nextStep: string = NEXT_STEP,
): string {
    const rows = invoice.lines
        .slice(0, 6)
        .map((line) => `- ${line.quantity} × ${clip(line.name, 80)}: ${line.total?.display ?? "?"}`);
    if (invoice.lines.length > 6) rows.push(`… ${invoice.lines.length - 6} more row(s).`);
    if (invoice.shipping.mode !== "none") {
        rows.push(`Shipping: ${clip(invoice.shipping.title ?? "—", 80)}, ${invoice.shipping.amount?.display ?? "?"}.`);
    }
    return [head, ...rows, `Total: ${invoice.grand_total?.display ?? "?"}.`, warningsText(warnings), nextStep, adminUrl]
        .filter((part) => part !== null)
        .join("\n");
}
