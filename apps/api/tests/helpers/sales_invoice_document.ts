import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import type { SalesInvoiceDocumentAssets } from "#services/sales_invoices/document_html";
import type { SalesInvoiceDocumentView } from "#services/sales_invoices/document_view";

/** A printed document for the PDF specs, built without a database. */

type Line = SalesInvoiceDocumentView["lines"][number];

export function fontBytes(file: string): Buffer {
    return readFileSync(fileURLToPath(new URL(`../../resources/fonts/vazirmatn/${file}`, import.meta.url)));
}

export function documentLine(overrides: Partial<Line> = {}): Line {
    return {
        position: 0,
        kind: "custom",
        product_id: null,
        variation_id: null,
        name: "خدمات نصب",
        sku: null,
        unit: "ساعت",
        quantity_milli: 1500,
        unit_price: 2_000_000,
        discount: { kind: "none", value: 0 },
        tax_rate_bp: 1000,
        note: null,
        variant_terms: [],
        base: 3_000_000,
        line_discount: 0,
        net: 3_000_000,
        invoice_discount_share: 0,
        taxable: 3_000_000,
        tax: 300_000,
        total: 3_300_000,
        ...overrides,
    };
}

export function documentView(overrides: Partial<SalesInvoiceDocumentView> = {}): SalesInvoiceDocumentView {
    return {
        kind: "proforma",
        number: 1024,
        proformaNumber: null,
        mark: "open",
        version: 1,
        issuedAt: new Date("2026-12-14T08:00:00Z"),
        expiresAt: new Date("2026-12-16T14:30:00Z"),
        paidAt: null,
        currencyDisplay: "IRT",
        seller: {
            name: "فروشگاه ولتا",
            national_id: "14001234567",
            economic_code: null,
            registration_number: null,
            postal_code: null,
            address: "تهران، خیابان ولیعصر، کوچهٔ لاله، پلاک ۱۲",
            phone: "02188776655",
            footer_note: null,
        },
        buyer: {
            kind: "person",
            first_name: "علی",
            last_name: "رضایی",
            phone: "+989121234567",
            company_name: null,
            national_code: "0499370899",
            company_national_id: null,
            economic_code: null,
            registration_number: null,
            postal_code: null,
        },
        address: null,
        lines: [documentLine()],
        shippingTitle: null,
        taxEnabled: true,
        pricesIncludeTax: false,
        notesCustomer: null,
        totals: {
            subtotal: 3_000_000,
            line_discount_total: 0,
            discount_total: 0,
            tax_total: 300_000,
            shipping_total: 0,
            grand_total: 3_300_000,
        },
        ...overrides,
    };
}

export function documentAssets(overrides: Partial<SalesInvoiceDocumentAssets> = {}): SalesInvoiceDocumentAssets {
    return {
        logo: null,
        stamp: null,
        signature: null,
        qr: "qr.svg",
        lineImages: [],
        fontRegular: "vazirmatn-regular.ttf",
        fontBold: "vazirmatn-bold.ttf",
        brand: {
            accent: "oklch(60% 0.15 190)",
            accentInk: "#ffffff",
            tagline: "فروشگاه لوازم الکترونیکی",
            website: "electro.raayti.com",
        },
        ...overrides,
    };
}
