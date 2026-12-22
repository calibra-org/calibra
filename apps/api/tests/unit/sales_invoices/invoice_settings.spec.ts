import { test } from "@japa/runner";

import { normalizeSalesInvoiceSettings, SALES_INVOICE_SETTINGS_DEFAULTS } from "#services/sales_invoices/invoice_settings";

/** The invoice settings reader (`docs/invoices.md` §6.6): defaults, and bad stored values reading as defaults. */
test.group("sales invoice settings: normalisation", () => {
    test("an empty group reads as the defaults, prices-include-tax from the shop", ({ assert }) => {
        const settings = normalizeSalesInvoiceSettings({}, false);
        assert.equal(settings.validityHours, SALES_INVOICE_SETTINGS_DEFAULTS.validityHours);
        assert.equal(settings.taxRateBp, 1000);
        assert.isTrue(settings.taxEnabled);
        assert.isFalse(settings.pricesIncludeTax, "follows the shop's tax.prices_include_tax");
        assert.isTrue(settings.reminderEnabled);
        assert.deepEqual(settings.seller, {
            name: null,
            national_id: null,
            economic_code: null,
            registration_number: null,
            postal_code: null,
            address: null,
            phone: null,
            stamp_media_id: null,
            signature_media_id: null,
            footer_note: null,
            show_logo: true,
        });
        assert.isTrue(normalizeSalesInvoiceSettings({}, true).pricesIncludeTax);
        assert.equal(normalizeSalesInvoiceSettings({}, true).pdfTemplate, "modern");
        assert.equal(normalizeSalesInvoiceSettings({ pdf_template: "fancy" }, true).pdfTemplate, "modern");
    });

    test("stored values win, trimmed", ({ assert }) => {
        const settings = normalizeSalesInvoiceSettings(
            {
                validity_hours: 72,
                tax_rate_bp: "900",
                tax_enabled: false,
                prices_include_tax: false,
                reminder_enabled: false,
                pdf_template: "official",
                seller_name: "  فروشگاه ولتا ",
                seller_national_id: "10101010101",
                seller_postal_code: "1234567890",
                stamp_media_id: 12,
                signature_media_id: "13",
                footer_note: "گارانتی ۱۸ ماهه",
                show_logo: false,
            },
            true,
        );
        assert.equal(settings.validityHours, 72);
        assert.equal(settings.taxRateBp, 900);
        assert.equal(settings.pdfTemplate, "official");
        assert.isFalse(settings.taxEnabled);
        assert.isFalse(settings.pricesIncludeTax);
        assert.isFalse(settings.reminderEnabled);
        assert.equal(settings.seller.name, "فروشگاه ولتا");
        assert.equal(settings.seller.national_id, "10101010101");
        assert.equal(settings.seller.stamp_media_id, 12);
        assert.equal(settings.seller.signature_media_id, 13);
        assert.isFalse(settings.seller.show_logo);
    });

    test("mistyped or out-of-range values fall back", ({ assert }) => {
        const settings = normalizeSalesInvoiceSettings(
            {
                validity_hours: 0,
                tax_rate_bp: 10_001,
                tax_enabled: "yes",
                seller_name: "x".repeat(201),
                seller_phone: "   ",
                stamp_media_id: -1,
                signature_media_id: 1.5,
            },
            true,
        );
        assert.equal(settings.validityHours, 48);
        assert.equal(settings.taxRateBp, 1000);
        assert.isTrue(settings.taxEnabled);
        assert.isNull(settings.seller.name);
        assert.isNull(settings.seller.phone);
        assert.isNull(settings.seller.stamp_media_id);
        assert.isNull(settings.seller.signature_media_id);
        assert.equal(normalizeSalesInvoiceSettings({ validity_hours: 721 }, true).validityHours, 48);
        assert.equal(normalizeSalesInvoiceSettings({ validity_hours: 720 }, true).validityHours, 720);
    });
});
