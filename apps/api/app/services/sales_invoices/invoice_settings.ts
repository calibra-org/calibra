import { INVOICE_LIMITS } from "@raayti/invoicing";

import { isSalesInvoicePdfTemplate, type SalesInvoicePdfTemplate } from "#services/sales_invoices/document_html";
import SettingsService from "#services/settings_service";

/**
 * The shop's invoice settings (`docs/invoices.md` §6.6): the editor's defaults and the seller block
 * printed on every document. Stored in the `sales_invoices` settings storage group through
 * `SettingsService`, behind a bespoke controller (media ids are tenant-checked there), so the group is
 * NOT in `SETTINGS_GROUPS` and the generic `/settings/:group` routes never serve it (§5.5).
 */
export const SALES_INVOICE_SETTINGS_GROUP = "sales_invoices";

/** Bounds of the stored values. The PATCH validator and the admin form use the same numbers. */
export const SALES_INVOICE_SETTINGS_LIMITS = {
    validityHours: INVOICE_LIMITS.validityHours,
    taxRateBp: INVOICE_LIMITS.taxRateBp,
    sellerName: { max: 200 },
    /** شناسهٔ ملی of a legal person: 11 digits. */
    nationalId: { length: 11 },
    /** کد اقتصادی: 12 digits (14 for the newer format), kept as entered within this bound. */
    economicCode: { max: 14 },
    /** شمارهٔ ثبت. */
    registrationNumber: { max: 20 },
    /** کد پستی: 10 digits. */
    postalCode: { length: 10 },
    address: { max: 500 },
    phone: { max: 20 },
    footerNote: { max: 1000 },
} as const;

/** The seller block snapshotted onto a document (`sales_invoices.seller`); every field optional. */
export interface SalesInvoiceSeller {
    name: string | null;
    national_id: string | null;
    economic_code: string | null;
    registration_number: string | null;
    postal_code: string | null;
    address: string | null;
    phone: string | null;
    stamp_media_id: number | null;
    signature_media_id: number | null;
    footer_note: string | null;
    show_logo: boolean;
}

/** Everything the settings hold, normalised. */
export interface SalesInvoiceSettings {
    /** Default «مهلت پرداخت» in hours. */
    validityHours: number;
    /** Default VAT rate for new rows, in basis points (10 % = 1000). */
    taxRateBp: number;
    taxEnabled: boolean;
    pricesIncludeTax: boolean;
    reminderEnabled: boolean;
    /** The printed layout a PDF uses unless the member picks another when exporting; the customer's download always uses it. */
    pdfTemplate: SalesInvoicePdfTemplate;
    seller: SalesInvoiceSeller;
}

/** Defaults before the first save. `pricesIncludeTax` falls back to the shop's tax setting instead. */
export const SALES_INVOICE_SETTINGS_DEFAULTS = {
    validityHours: 48,
    taxRateBp: 1000,
    taxEnabled: true,
    reminderEnabled: true,
    showLogo: true,
    pdfTemplate: "modern",
} as const;

/** Storage keys inside {@link SALES_INVOICE_SETTINGS_GROUP}. */
export const SALES_INVOICE_SETTINGS_KEYS = {
    validityHours: "validity_hours",
    taxRateBp: "tax_rate_bp",
    taxEnabled: "tax_enabled",
    pricesIncludeTax: "prices_include_tax",
    reminderEnabled: "reminder_enabled",
    pdfTemplate: "pdf_template",
    sellerName: "seller_name",
    sellerNationalId: "seller_national_id",
    sellerEconomicCode: "seller_economic_code",
    sellerRegistrationNumber: "seller_registration_number",
    sellerPostalCode: "seller_postal_code",
    sellerAddress: "seller_address",
    sellerPhone: "seller_phone",
    stampMediaId: "stamp_media_id",
    signatureMediaId: "signature_media_id",
    footerNote: "footer_note",
    showLogo: "show_logo",
} as const;

const K = SALES_INVOICE_SETTINGS_KEYS;

/**
 * Normalises the stored group: a missing, mistyped or out-of-range value reads as its default, so a
 * hand-edited row can never reach the money math or the PDF. Pure (unit-tested).
 */
export function normalizeSalesInvoiceSettings(
    values: Record<string, unknown>,
    shopPricesIncludeTax: boolean,
): SalesInvoiceSettings {
    const limits = SALES_INVOICE_SETTINGS_LIMITS;
    return {
        validityHours: intIn(values[K.validityHours], limits.validityHours, SALES_INVOICE_SETTINGS_DEFAULTS.validityHours),
        taxRateBp: intIn(values[K.taxRateBp], limits.taxRateBp, SALES_INVOICE_SETTINGS_DEFAULTS.taxRateBp),
        taxEnabled: bool(values[K.taxEnabled], SALES_INVOICE_SETTINGS_DEFAULTS.taxEnabled),
        pricesIncludeTax: bool(values[K.pricesIncludeTax], shopPricesIncludeTax),
        reminderEnabled: bool(values[K.reminderEnabled], SALES_INVOICE_SETTINGS_DEFAULTS.reminderEnabled),
        pdfTemplate: pdfTemplate(values[K.pdfTemplate]),
        seller: {
            name: text(values[K.sellerName], limits.sellerName.max),
            national_id: text(values[K.sellerNationalId], limits.nationalId.length),
            economic_code: text(values[K.sellerEconomicCode], limits.economicCode.max),
            registration_number: text(values[K.sellerRegistrationNumber], limits.registrationNumber.max),
            postal_code: text(values[K.sellerPostalCode], limits.postalCode.length),
            address: text(values[K.sellerAddress], limits.address.max),
            phone: text(values[K.sellerPhone], limits.phone.max),
            stamp_media_id: mediaId(values[K.stampMediaId]),
            signature_media_id: mediaId(values[K.signatureMediaId]),
            footer_note: text(values[K.footerNote], limits.footerNote.max),
            show_logo: bool(values[K.showLogo], SALES_INVOICE_SETTINGS_DEFAULTS.showLogo),
        },
    };
}

/** The active shop's invoice settings (cached per group by `SettingsService`). */
export async function readSalesInvoiceSettings(): Promise<SalesInvoiceSettings> {
    const settings = new SettingsService();
    const [values, shopPricesIncludeTax] = await Promise.all([
        settings.all(SALES_INVOICE_SETTINGS_GROUP),
        settings.get<boolean>("tax", "prices_include_tax", true),
    ]);
    return normalizeSalesInvoiceSettings(values, shopPricesIncludeTax !== false);
}

function pdfTemplate(value: unknown): SalesInvoicePdfTemplate {
    return isSalesInvoicePdfTemplate(value) ? value : SALES_INVOICE_SETTINGS_DEFAULTS.pdfTemplate;
}

function intIn(value: unknown, range: { min: number; max: number }, fallback: number): number {
    const n = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
    if (typeof n !== "number" || !Number.isSafeInteger(n) || n < range.min || n > range.max) return fallback;
    return n;
}

function bool(value: unknown, fallback: boolean): boolean {
    return typeof value === "boolean" ? value : fallback;
}

function text(value: unknown, max: number): string | null {
    if (typeof value !== "string") return null;
    const trimmed = value.trim();
    if (trimmed === "" || [...trimmed].length > max) return null;
    return trimmed;
}

function mediaId(value: unknown): number | null {
    const n = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value;
    return typeof n === "number" && Number.isSafeInteger(n) && n > 0 ? n : null;
}
