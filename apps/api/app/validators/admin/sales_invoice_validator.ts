import { INVOICE_LIMITS } from "@raayti/invoicing";
import vine from "@vinejs/vine";

import { SALES_INVOICE_PDF_TEMPLATES } from "#services/sales_invoices/document_html";
import {
    SALES_INVOICE_BUYER_KINDS,
    SALES_INVOICE_DISCOUNT_KINDS,
    SALES_INVOICE_KINDS,
    SALES_INVOICE_LINE_KINDS,
    SALES_INVOICE_SHIPPING_MODES,
} from "#services/sales_invoices/invoice_rules";
import { adminSalesInvoicesView } from "#table_views/admin/sales_invoices";

/**
 * Request shapes of the admin sales-invoice routes (`docs/invoices.md` §5.1). Lengths here are a
 * coarse first gate; the money input (amounts, quantities, rates, row texts) is checked by
 * `@raayti/invoicing`, which answers the `E_SALES_INVOICE_*` codes with the field and bound, so the
 * editor and the API explain a bad number the same way.
 */

/** The list tabs «همه · پیش‌نویس · در انتظار پرداخت · منقضی‌شده · پرداخت‌شده · لغوشده». */
export const SALES_INVOICE_LIST_TABS = ["all", "draft", "open", "expired", "paid", "cancelled"] as const;
export type SalesInvoiceListTab = (typeof SALES_INVOICE_LIST_TABS)[number];

/** `GET /admin/sales-invoices` (+ `/counts`): TableView grammar plus the tab and the search. */
export const salesInvoiceListValidator = adminSalesInvoicesView.compileStrict({
    extras: {
        tab: vine.enum(SALES_INVOICE_LIST_TABS).optional(),
        q: vine.string().trim().maxLength(120).optional(),
    },
});

const id = () => vine.number().withoutDecimals().min(1);
/** A money / quantity / rate value: any integer; its range and step are the money package's. */
const amount = () => vine.number().withoutDecimals();
const text = (max: number) => vine.string().trim().maxLength(max);

const discount = () =>
    vine.object({
        kind: vine.enum(SALES_INVOICE_DISCOUNT_KINDS),
        value: amount(),
    });

const buyer = () =>
    vine.object({
        phone: text(32).nullable().optional(),
        first_name: text(80).nullable().optional(),
        last_name: text(80).nullable().optional(),
        kind: vine.enum(SALES_INVOICE_BUYER_KINDS).optional(),
        company_name: text(200).nullable().optional(),
        national_code: text(10)
            .regex(/^[0-9۰-۹]{10}$/)
            .nullable()
            .optional(),
        company_national_id: text(11)
            .regex(/^[0-9۰-۹]{11}$/)
            .nullable()
            .optional(),
        economic_code: text(14)
            .regex(/^[0-9۰-۹]{1,14}$/)
            .nullable()
            .optional(),
        registration_number: text(20).nullable().optional(),
        postal_code: text(10)
            .regex(/^[0-9۰-۹]{10}$/)
            .nullable()
            .optional(),
    });

const address = () =>
    vine.object({
        recipient_name: text(120).minLength(1),
        recipient_phone: text(32).nullable().optional(),
        country: vine.string().trim().fixedLength(2).optional(),
        region_id: id().nullable().optional(),
        region_text: text(120).nullable().optional(),
        city: text(120).nullable().optional(),
        /** The width of the order address the document becomes at the pay click. */
        address_line_1: text(255).minLength(1),
        address_line_2: text(255).nullable().optional(),
        postcode: text(20).nullable().optional(),
        plaque: text(20).nullable().optional(),
        unit: text(20).nullable().optional(),
    });

const line = () =>
    vine.object({
        /** A row of the stored document this row continues (keeps its catalog snapshot). */
        id: id().optional(),
        kind: vine.enum(SALES_INVOICE_LINE_KINDS),
        product_id: id().nullable().optional(),
        variation_id: id().nullable().optional(),
        name: vine.string().trim().maxLength(1000).optional(),
        sku: text(120).nullable().optional(),
        unit: vine.string().trim().maxLength(200).nullable().optional(),
        quantity_milli: amount(),
        unit_price: amount().optional(),
        discount: discount().optional(),
        tax_rate_bp: amount().optional(),
        note: vine.string().trim().maxLength(2000).nullable().optional(),
    });

const shipping = () =>
    vine.object({
        mode: vine.enum(SALES_INVOICE_SHIPPING_MODES),
        method_code: text(64).nullable().optional(),
        title: text(200).nullable().optional(),
        amount: amount().optional(),
    });

/** The fields of `SalesInvoiceWriteRequest` both writes share. */
function writeFields() {
    return {
        customer_id: id().nullable().optional(),
        buyer: buyer().optional(),
        address: address().nullable().optional(),
        lines: vine.array(line()).maxLength(INVOICE_LIMITS.lines.max * 2),
        discount: discount().optional(),
        shipping: shipping().optional(),
        tax_enabled: vine.boolean().optional(),
        prices_include_tax: vine.boolean().optional(),
        validity_hours: vine
            .number()
            .withoutDecimals()
            .range([INVOICE_LIMITS.validityHours.min, INVOICE_LIMITS.validityHours.max])
            .optional(),
        reminder_enabled: vine.boolean().optional(),
        notes_customer: text(INVOICE_LIMITS.notesCustomer.max).nullable().optional(),
        notes_internal: text(INVOICE_LIMITS.notesInternal.max).nullable().optional(),
    };
}

/** `POST /admin/sales-invoices` (`SalesInvoiceWriteRequest`). */
export const salesInvoiceCreateValidator = vine.compile(
    vine.object({
        client_ref: vine.string().uuid(),
        kind: vine.enum(SALES_INVOICE_KINDS),
        ...writeFields(),
        lines: writeFields().lines.optional(),
    }),
);

/**
 * `PUT /admin/sales-invoices/{id}` (`SalesInvoiceWriteRequest` + `expected_version`, `expected_updated_at`). A field left
 * out keeps its stored value; `lines`, when sent, is the whole row list.
 */
export const salesInvoiceUpdateValidator = vine.compile(
    vine.object({
        client_ref: vine.string().uuid().optional(),
        kind: vine.enum(SALES_INVOICE_KINDS).optional(),
        ...writeFields(),
        lines: writeFields().lines.optional(),
        expected_version: id().optional(),
        expected_updated_at: vine
            .string()
            .maxLength(40)
            .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/)
            .optional(),
    }),
);

export type SalesInvoiceWritePayload = Awaited<ReturnType<typeof salesInvoiceUpdateValidator.validate>>;
export type SalesInvoiceLinePayload = NonNullable<SalesInvoiceWritePayload["lines"]>[number];

/** `GET /admin/sales-invoices/customer-match?phone=`. */
export const salesInvoiceCustomerMatchValidator = vine.compile(
    vine.object({ phone: vine.string().trim().minLength(1).maxLength(32) }),
);

/** `GET /admin/sales-invoices/{id}/events`. */
export const salesInvoiceEventsValidator = vine.compile(
    vine.object({
        page: vine.number().withoutDecimals().min(1).optional(),
        limit: vine.number().withoutDecimals().range([1, 100]).optional(),
    }),
);

/** `GET /admin/sales-invoices/{id}/pdf`: an earlier version when `version` is given, in `template` (else the shop's default). */
export const salesInvoicePdfValidator = vine.compile(
    vine.object({
        version: vine.number().withoutDecimals().range([1, 999_999_999]).optional(),
        template: vine.enum(SALES_INVOICE_PDF_TEMPLATES).optional(),
    }),
);

const validityHours = () =>
    vine.number().withoutDecimals().range([INVOICE_LIMITS.validityHours.min, INVOICE_LIMITS.validityHours.max]);

/**
 * `POST /admin/sales-invoices/{id}/send` (`SalesInvoiceSendRequest`): text the link or only share it.
 * `phone` replaces the recipient (default the buyer's mobile); `validity_hours` counts on a first send
 * only; `save_buyer_profile` (default on) writes the buyer's legal ids onto the customer on a first send.
 */
export const salesInvoiceSendValidator = vine.compile(
    vine.object({
        sms: vine.boolean(),
        phone: text(32).nullable().optional(),
        validity_hours: validityHours().optional(),
        save_buyer_profile: vine.boolean().optional(),
    }),
);
export type SalesInvoiceSendPayload = Awaited<ReturnType<typeof salesInvoiceSendValidator.validate>>;

/** `POST /admin/sales-invoices/{id}/renew` (`SalesInvoiceRenewRequest`). */
export const salesInvoiceRenewValidator = vine.compile(
    vine.object({
        validity_hours: validityHours(),
        sms: vine.boolean().optional(),
    }),
);
export type SalesInvoiceRenewPayload = Awaited<ReturnType<typeof salesInvoiceRenewValidator.validate>>;

/** `POST /admin/sales-invoices/{id}/cancel`. */
export const salesInvoiceCancelValidator = vine.compile(
    vine.object({
        reason: text(300).nullable().optional(),
    }),
);

/** A seller text field: trimmed, cleared with `null` or an empty string. */
const sellerText = (max: number) => vine.string().trim().maxLength(max).nullable().optional();

/**
 * `PATCH /admin/settings/sales-invoices` (`SalesInvoiceSettingsUpdate`), partial. The digit fields
 * (national id, economic code, postal code) accept Persian digits; their exact shape is checked by the
 * settings service, which answers `E_SALES_INVOICE_SETTINGS_INVALID` with the field.
 */
export const salesInvoiceSettingsUpdateValidator = vine.compile(
    vine.object({
        validity_hours: validityHours().optional(),
        tax_rate_bp: vine
            .number()
            .withoutDecimals()
            .range([INVOICE_LIMITS.taxRateBp.min, INVOICE_LIMITS.taxRateBp.max])
            .optional(),
        tax_enabled: vine.boolean().optional(),
        prices_include_tax: vine.boolean().optional(),
        reminder_enabled: vine.boolean().optional(),
        pdf_template: vine.enum(SALES_INVOICE_PDF_TEMPLATES).optional(),
        seller: vine
            .object({
                name: sellerText(200),
                national_id: sellerText(32),
                economic_code: sellerText(32),
                registration_number: sellerText(20),
                postal_code: sellerText(32),
                address: sellerText(500),
                phone: sellerText(20),
                footer_note: sellerText(1000),
                show_logo: vine.boolean().optional(),
                stamp_media_id: id().nullable().optional(),
                signature_media_id: id().nullable().optional(),
            })
            .optional(),
    }),
);
export type SalesInvoiceSettingsUpdatePayload = Awaited<ReturnType<typeof salesInvoiceSettingsUpdateValidator.validate>>;
