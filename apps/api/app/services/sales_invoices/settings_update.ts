import type { HttpContext } from "@adonisjs/core/http";

import { salesInvoiceError } from "#exceptions/sales_invoice_error";
import Media from "#models/media";
import type { SettingValueType } from "#models/setting";
import { recordAudit } from "#services/admin_audit_log_service";
import { toLatinDigits } from "#services/messaging/phone";
import {
    readSalesInvoiceSettings,
    SALES_INVOICE_SETTINGS_GROUP,
    SALES_INVOICE_SETTINGS_KEYS,
    SALES_INVOICE_SETTINGS_LIMITS,
    type SalesInvoiceSettings,
} from "#services/sales_invoices/invoice_settings";
import SettingsService from "#services/settings_service";
import { currentTenantId } from "#services/tenant_context";
import type { SalesInvoiceSettingsUpdatePayload } from "#validators/admin/sales_invoice_validator";

/**
 * `PATCH /admin/settings/sales-invoices` (`docs/invoices.md` §6.6): the editor's defaults and the
 * seller block. Partial: a field left out keeps its value, `null` or an empty string clears a seller
 * field. Digit fields take Persian digits and are stored in Latin form; a value of the wrong shape is
 * 422 `E_SALES_INVOICE_SETTINGS_INVALID` with the field; a stamp or signature must be an image of this
 * shop's media library (`E_MEDIA_NOT_FOUND`). Values equal to the stored ones write nothing, and a
 * PATCH that changes nothing answers `changed: false` with no audit row (the same-value rule).
 */

const K = SALES_INVOICE_SETTINGS_KEYS;
const L = SALES_INVOICE_SETTINGS_LIMITS;

/** A cleared field (`null`, blank) reads as `null`; anything else trimmed. */
function blankToNull(value: string | null | undefined): string | null {
    if (value === null || value === undefined) return null;
    const trimmed = value.trim();
    return trimmed === "" ? null : trimmed;
}

/** Digits only, in Latin form, of a seller code; `pattern` is its exact shape. */
function digitsField(value: string | null | undefined, field: string, pattern: RegExp): string | null {
    const raw = blankToNull(value);
    if (raw === null) return null;
    const digits = toLatinDigits(raw).replace(/[\s-]/g, "");
    if (!pattern.test(digits)) throw salesInvoiceError("E_SALES_INVOICE_SETTINGS_INVALID", { field });
    return digits;
}

/** A phone as typed (Latin digits), with only digits, spaces, `+`, `-` and parentheses. */
function phoneField(value: string | null | undefined): string | null {
    const raw = blankToNull(value);
    if (raw === null) return null;
    const phone = toLatinDigits(raw);
    if (!/^[0-9+\-\s()]+$/.test(phone) || phone.replace(/\D/g, "").length < 3 || phone.length > L.phone.max) {
        throw salesInvoiceError("E_SALES_INVOICE_SETTINGS_INVALID", { field: "seller.phone" });
    }
    return phone;
}

/** A stamp or signature: an image in this shop's library (an explicit tenant filter on top of RLS). */
async function imageMedia(id: number | null, field: string): Promise<number | null> {
    if (id === null) return null;
    const media = await Media.query().where("id", id).where("tenant_id", String(currentTenantId())).first();
    if (!media || !(media.mime ?? "").startsWith("image/")) throw salesInvoiceError("E_MEDIA_NOT_FOUND", { field });
    return id;
}

/** One stored setting: the storage key, its value type, and the stored and requested values. */
interface Change {
    key: string;
    type: SettingValueType;
    before: unknown;
    after: unknown;
}

/** The writes a payload asks for, each already checked and normalised. */
async function plannedChanges(payload: SalesInvoiceSettingsUpdatePayload, current: SalesInvoiceSettings): Promise<Change[]> {
    const changes: Change[] = [];
    const want = (key: string, type: SettingValueType, before: unknown, after: unknown) => {
        if (after !== undefined) changes.push({ key, type, before, after });
    };
    want(K.validityHours, "number", current.validityHours, payload.validity_hours);
    want(K.taxRateBp, "number", current.taxRateBp, payload.tax_rate_bp);
    want(K.taxEnabled, "boolean", current.taxEnabled, payload.tax_enabled);
    want(K.pricesIncludeTax, "boolean", current.pricesIncludeTax, payload.prices_include_tax);
    want(K.reminderEnabled, "boolean", current.reminderEnabled, payload.reminder_enabled);
    want(K.pdfTemplate, "string", current.pdfTemplate, payload.pdf_template);

    const seller = payload.seller;
    if (seller) {
        const before = current.seller;
        const has = (field: keyof typeof seller) => seller[field] !== undefined;
        if (has("name")) want(K.sellerName, "string", before.name, blankToNull(seller.name));
        if (has("national_id")) {
            want(
                K.sellerNationalId,
                "string",
                before.national_id,
                digitsField(seller.national_id, "seller.national_id", /^\d{11}$/),
            );
        }
        if (has("economic_code")) {
            const pattern = new RegExp(`^\\d{1,${L.economicCode.max}}$`);
            want(
                K.sellerEconomicCode,
                "string",
                before.economic_code,
                digitsField(seller.economic_code, "seller.economic_code", pattern),
            );
        }
        if (has("registration_number")) {
            const value = blankToNull(seller.registration_number);
            want(K.sellerRegistrationNumber, "string", before.registration_number, value === null ? null : toLatinDigits(value));
        }
        if (has("postal_code")) {
            want(
                K.sellerPostalCode,
                "string",
                before.postal_code,
                digitsField(seller.postal_code, "seller.postal_code", /^\d{10}$/),
            );
        }
        if (has("address")) want(K.sellerAddress, "string", before.address, blankToNull(seller.address));
        if (has("phone")) want(K.sellerPhone, "string", before.phone, phoneField(seller.phone));
        if (has("footer_note")) want(K.footerNote, "string", before.footer_note, blankToNull(seller.footer_note));
        if (has("show_logo")) want(K.showLogo, "boolean", before.show_logo, seller.show_logo);
        if (has("stamp_media_id")) {
            want(
                K.stampMediaId,
                "number",
                before.stamp_media_id,
                await imageMedia(seller.stamp_media_id ?? null, "seller.stamp_media_id"),
            );
        }
        if (has("signature_media_id")) {
            want(
                K.signatureMediaId,
                "number",
                before.signature_media_id,
                await imageMedia(seller.signature_media_id ?? null, "seller.signature_media_id"),
            );
        }
    }
    return changes.filter((change) => change.after !== change.before);
}

/** Applies a settings PATCH; `changed` says whether anything was written. */
export async function updateSalesInvoiceSettings(
    ctx: HttpContext,
    payload: SalesInvoiceSettingsUpdatePayload,
): Promise<{ changed: boolean }> {
    const current = await readSalesInvoiceSettings();
    const changes = await plannedChanges(payload, current);
    if (changes.length === 0) return { changed: false };
    const settings = new SettingsService();
    for (const change of changes) {
        await settings.set(SALES_INVOICE_SETTINGS_GROUP, change.key, change.after, change.type);
    }
    await recordAudit({
        ctx,
        action: "sales_invoice_settings.update",
        entityKind: "settings",
        entityId: null,
        payload: { fields: changes.map((change) => change.key) },
    });
    return { changed: true };
}
