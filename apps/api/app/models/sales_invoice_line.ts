import { belongsTo, column } from "@adonisjs/lucid/orm";
import type { BelongsTo } from "@adonisjs/lucid/types/relations";

import { SalesInvoiceLineSchema } from "#database/schema";
import SalesInvoice from "#models/sales_invoice";
import type { SalesInvoiceLineKind } from "#services/sales_invoices/invoice_rules";

/**
 * One row of a sales invoice, drag-ordered by `position` (unique per document, deferred so a reorder
 * can swap positions). A `product` row keeps `variation_id_snapshot` when its variation is deleted, so
 * the row reads as unavailable instead of silently becoming the parent product; a `custom` row never
 * touches stock. The money columns are the cached per-row results of `computeInvoice`.
 */
export default class SalesInvoiceLine extends SalesInvoiceLineSchema {
    static table = "sales_invoice_lines";

    declare kind: SalesInvoiceLineKind;
    declare discountKind: "none" | "percent" | "fixed";

    @column({ prepare: (value: unknown) => JSON.stringify(value ?? {}) })
    declare attributesSnapshot: Record<string, unknown>;

    @belongsTo(() => SalesInvoice, { foreignKey: "invoiceId" })
    declare invoice: BelongsTo<typeof SalesInvoice>;
}
