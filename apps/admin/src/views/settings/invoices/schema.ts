import type { SalesInvoicePdfTemplate, SalesInvoiceSettings, SalesInvoiceSettingsUpdate } from "#/lib/queries/sales-invoices";

/** The seller's plain text fields, in the order the card shows them. */
export const SELLER_FIELDS = [
    "name",
    "phone",
    "national_id",
    "economic_code",
    "registration_number",
    "postal_code",
    "address",
    "footer_note",
] as const;
export type SellerField = (typeof SELLER_FIELDS)[number];

export interface InvoiceSettingsForm {
    validity_hours: number;
    tax_rate_bp: number;
    tax_enabled: boolean;
    prices_include_tax: boolean;
    reminder_enabled: boolean;
    pdf_template: SalesInvoicePdfTemplate;
    seller: Record<SellerField, string>;
    show_logo: boolean;
    stamp: { id: number; url: string } | null;
    signature: { id: number; url: string } | null;
}

export function toForm(settings: SalesInvoiceSettings): InvoiceSettingsForm {
    const { seller } = settings;
    const image = (media: typeof seller.stamp) => (media === null ? null : { id: media.id, url: media.url });
    return {
        validity_hours: settings.validity_hours,
        tax_rate_bp: settings.tax_rate_bp,
        tax_enabled: settings.tax_enabled,
        prices_include_tax: settings.prices_include_tax,
        reminder_enabled: settings.reminder_enabled,
        pdf_template: settings.pdf_template,
        seller: Object.fromEntries(SELLER_FIELDS.map((field) => [field, seller[field] ?? ""])) as Record<SellerField, string>,
        show_logo: seller.show_logo,
        stamp: image(seller.stamp),
        signature: image(seller.signature),
    };
}

/** The whole form as one PATCH; the API skips values that did not change. */
export function toUpdate(form: InvoiceSettingsForm): SalesInvoiceSettingsUpdate {
    const text = Object.fromEntries(
        SELLER_FIELDS.map((field) => [field, form.seller[field].trim() === "" ? null : form.seller[field].trim()]),
    ) as Record<SellerField, string | null>;
    return {
        validity_hours: form.validity_hours,
        tax_rate_bp: form.tax_rate_bp,
        tax_enabled: form.tax_enabled,
        prices_include_tax: form.prices_include_tax,
        reminder_enabled: form.reminder_enabled,
        pdf_template: form.pdf_template,
        seller: {
            ...text,
            show_logo: form.show_logo,
            stamp_media_id: form.stamp?.id ?? null,
            signature_media_id: form.signature?.id ?? null,
        },
    };
}

/** How many settings differ from the saved ones («۳ تغییر ذخیره‌نشده»). */
export function changedCount(form: InvoiceSettingsForm, saved: InvoiceSettingsForm): number {
    const plain = (
        [
            "validity_hours",
            "tax_rate_bp",
            "tax_enabled",
            "prices_include_tax",
            "reminder_enabled",
            "pdf_template",
            "show_logo",
        ] as const
    ).filter((key) => form[key] !== saved[key]).length;
    const text = SELLER_FIELDS.filter((field) => form.seller[field] !== saved.seller[field]).length;
    const images = (["stamp", "signature"] as const).filter((key) => form[key]?.id !== saved[key]?.id).length;
    return plain + text + images;
}
