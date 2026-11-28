import { InvoiceSchema } from "#database/schema";

/**
 * An operator-issued invoice (global control-plane data). Writes go through `InvoiceService`; the
 * model exists so the billing hub list can ride the TableView primitive.
 */
export default class Invoice extends InvoiceSchema {
    static table = "invoices";
}
