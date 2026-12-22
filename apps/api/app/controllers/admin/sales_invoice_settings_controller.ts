import type { HttpContext } from "@adonisjs/core/http";

import Media from "#models/media";
import { readSalesInvoiceSettings, type SalesInvoiceSettings } from "#services/sales_invoices/invoice_settings";
import { salesInvoiceSmsAvailable } from "#services/sales_invoices/sending";
import { updateSalesInvoiceSettings } from "#services/sales_invoices/settings_update";
import { currentTenantId } from "#services/tenant_context";
import type { BrandingMediaRef } from "#transformers/branding_settings_transformer";
import { salesInvoiceSettingsUpdateValidator } from "#validators/admin/sales_invoice_validator";

/** A stamp or signature id as `{ id, url }`, or `null` when unset or gone (this shop's rows only). */
async function mediaRef(id: number | null): Promise<BrandingMediaRef | null> {
    if (id === null) return null;
    const media = await Media.query().where("id", id).where("tenant_id", String(currentTenantId())).first();
    return media ? { id, url: media.url } : null;
}

/** `SalesInvoiceSettings`: the editor's defaults, the seller block with its images, and whether SMS works. */
async function settingsView(settings: SalesInvoiceSettings) {
    const [stamp, signature, smsAvailable] = await Promise.all([
        mediaRef(settings.seller.stamp_media_id),
        mediaRef(settings.seller.signature_media_id),
        salesInvoiceSmsAvailable(),
    ]);
    const { stamp_media_id: _stamp, signature_media_id: _signature, ...seller } = settings.seller;
    return {
        validity_hours: settings.validityHours,
        tax_rate_bp: settings.taxRateBp,
        tax_enabled: settings.taxEnabled,
        prices_include_tax: settings.pricesIncludeTax,
        reminder_enabled: settings.reminderEnabled,
        pdf_template: settings.pdfTemplate,
        seller: { ...seller, stamp, signature },
        sms_available: smsAvailable,
    };
}

/**
 * The shop's invoice settings «فاکتور» (`docs/invoices.md` §6.6): every member who sells reads them
 * (the editor's defaults, `sales_invoices.manage`); owners and admins change them (`settings.manage`).
 * A bespoke controller rather than the generic settings group routes, because the stamp and signature
 * ids are checked against the shop's media library. Never cached beyond `SettingsService`'s own path.
 */
export default class SalesInvoiceSettingsController {
    /** `GET /api/v1/admin/settings/sales-invoices`. */
    async show() {
        return { data: await settingsView(await readSalesInvoiceSettings()) };
    }

    /** `PATCH /api/v1/admin/settings/sales-invoices` — partial; a same-value PATCH answers `changed: false`. */
    async update(ctx: HttpContext) {
        const payload = await ctx.request.validateUsing(salesInvoiceSettingsUpdateValidator);
        const { changed } = await updateSalesInvoiceSettings(ctx, payload);
        return { data: await settingsView(await readSalesInvoiceSettings()), changed };
    }
}
