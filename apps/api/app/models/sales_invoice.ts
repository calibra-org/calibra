import { belongsTo, column, hasMany } from "@adonisjs/lucid/orm";
import type { BelongsTo, HasMany } from "@adonisjs/lucid/types/relations";

import { SalesInvoiceSchema } from "#database/schema";
import Customer from "#models/customer";
import Order from "#models/order";
import SalesInvoiceEvent from "#models/sales_invoice_event";
import SalesInvoiceLine from "#models/sales_invoice_line";
import type {
    SalesInvoiceBuyerKind,
    SalesInvoiceCreatedVia,
    SalesInvoiceKind,
    SalesInvoiceShippingMode,
    SalesInvoiceStatus,
} from "#services/sales_invoices/invoice_rules";
import type { SalesInvoiceSeller } from "#services/sales_invoices/invoice_settings";

/** The buyer snapshot (`sales_invoices.buyer`). `phone` is E.164 (`+98…`) once resolved. */
export interface SalesInvoiceBuyer {
    first_name?: string | null;
    last_name?: string | null;
    phone?: string | null;
    kind?: SalesInvoiceBuyerKind;
    company_name?: string | null;
    national_code?: string | null;
    company_national_id?: string | null;
    economic_code?: string | null;
    registration_number?: string | null;
    postal_code?: string | null;
}

/** The delivery address snapshot, in order-address shape (`sales_invoices.address`). */
export interface SalesInvoiceAddress {
    recipient_name: string;
    recipient_phone: string | null;
    country: string;
    region_id: number | null;
    region_text: string | null;
    city: string | null;
    address_line_1: string;
    address_line_2: string | null;
    postcode: string | null;
    plaque: string | null;
    unit: string | null;
    /** Entered by a member in the editor, or by the customer on the pay page (no version bump). */
    source: "member" | "customer";
}

/** Serialises a jsonb object column (node-pg would send arrays as Postgres array literals). */
const jsonObject = { prepare: (value: unknown) => JSON.stringify(value ?? {}) };
const jsonNullable = { prepare: (value: unknown) => (value === null || value === undefined ? null : JSON.stringify(value)) };

/**
 * A sales invoice or proforma (`docs/invoices.md` §2.1). Tenant-scoped (FORCE RLS); queries ride the
 * request transaction. Status moves only through `#services/sales_invoices/invoice_rules#transition`;
 * the cached total columns are rewritten from `@raayti/invoicing` on every content write. The link
 * token itself is never stored: `token_hash` (sha256) for lookup, `token_ciphertext` for re-display.
 */
export default class SalesInvoice extends SalesInvoiceSchema {
    static table = "sales_invoices";

    declare kind: SalesInvoiceKind;
    declare status: SalesInvoiceStatus;
    declare shippingMode: SalesInvoiceShippingMode;
    declare discountKind: "none" | "percent" | "fixed";
    declare createdVia: SalesInvoiceCreatedVia;

    @column(jsonObject)
    declare buyer: SalesInvoiceBuyer;

    @column(jsonNullable)
    declare address: SalesInvoiceAddress | null;

    @column(jsonNullable)
    declare seller: SalesInvoiceSeller | null;

    @column(jsonObject)
    declare attributes: Record<string, unknown>;

    @hasMany(() => SalesInvoiceLine, { foreignKey: "invoiceId" })
    declare lines: HasMany<typeof SalesInvoiceLine>;

    @hasMany(() => SalesInvoiceEvent, { foreignKey: "invoiceId" })
    declare events: HasMany<typeof SalesInvoiceEvent>;

    @belongsTo(() => Customer, { foreignKey: "customerId" })
    declare customer: BelongsTo<typeof Customer>;

    @belongsTo(() => Order, { foreignKey: "orderId" })
    declare order: BelongsTo<typeof Order>;
}
