import { test } from "@japa/runner";

import {
    renderSalesInvoiceHtml,
    SALES_INVOICE_PDF_TEMPLATES,
    type SalesInvoicePdfTemplate,
} from "#services/sales_invoices/document_html";
import { safeColor } from "#services/sales_invoices/templates/parts";
import { documentAssets, documentLine, documentView } from "#tests/helpers/sales_invoice_document";

/** The printed document (`docs/invoices.md` §8.2, §8.7) in both templates: what each state shows, and that nobody's text becomes markup. */

const page = (view = documentView(), assets = documentAssets(), template: SalesInvoicePdfTemplate = "modern") =>
    renderSalesInvoiceHtml(view, assets, template);

const evil = `<img src=x onerror=1>"'&`;

function hostileView() {
    const view = documentView();
    return documentView({
        seller: { ...view.seller, name: evil, address: evil, phone: evil, footer_note: evil, national_id: evil },
        buyer: { ...view.buyer, first_name: evil, last_name: evil, phone: evil, national_code: evil },
        address: {
            recipient_name: evil,
            recipient_phone: evil,
            country: "IR",
            region_id: null,
            region_text: evil,
            region: evil,
            city: evil,
            address_line_1: evil,
            address_line_2: evil,
            postcode: evil,
            plaque: evil,
            unit: evil,
            source: "customer",
        },
        lines: [
            documentLine({ name: evil, sku: evil, unit: evil, note: evil, variant_terms: [{ attribute: evil, term: evil }] }),
        ],
        shippingTitle: evil,
        notesCustomer: evil,
    });
}

test.group("sales invoice document HTML: both templates", () => {
    for (const template of SALES_INVOICE_PDF_TEMPLATES) {
        test(`${template}: number, Jalali date, deadline, both parties, amounts in Toman and in words`, ({ assert }) => {
            const html = page(documentView(), documentAssets(), template);
            assert.include(html, `<html lang="fa" dir="rtl">`);
            assert.include(html, "۱۰۲۴");
            assert.include(html, "۱۴۰۵/۰۹/۲۳");
            assert.include(html, "معتبر تا");
            assert.include(html, "۲۵ آذر ساعت ۱۸");
            assert.include(html, "۰۹۱۲۱۲۳۴۵۶۷");
            assert.include(html, "۰۴۹۹۳۷۰۸۹۹");
            assert.include(html, "۱٫۵");
            assert.include(html, "۳۳۰٬۰۰۰");
            assert.include(html, "سیصد و سی هزار تومان");
            assert.include(html, "برای مشاهده و پرداخت آنلاین اسکن کنید");
            assert.notInclude(html, `class="watermark`);
            assert.notInclude(html, `class="paid"`);
        });

        test(`${template}: a Rial shop reads Rial everywhere`, ({ assert }) => {
            const html = page(documentView({ currencyDisplay: "IRR" }), documentAssets(), template);
            assert.include(html, "۳٬۳۰۰٬۰۰۰");
            assert.include(html, "سه میلیون و سیصد هزار ریال");
            assert.notInclude(html, "تومان");
        });

        test(`${template}: every value a person typed is escaped`, ({ assert }) => {
            const html = page(hostileView(), documentAssets(), template);
            assert.notInclude(html, "<img src=x");
            assert.include(html, "&lt;img src=x onerror=1&gt;&quot;&#39;&amp;");
            assert.notInclude(html, "<script");
        });

        test(`${template}: each state carries its own mark`, ({ assert }) => {
            const paid = page(
                documentView({
                    kind: "invoice",
                    number: 1007,
                    proformaNumber: 1024,
                    mark: "paid",
                    paidAt: new Date("2026-12-15T08:00:00Z"),
                }),
                documentAssets(),
                template,
            );
            assert.include(paid, template === "official" ? "صورتحساب فروش کالا و خدمات" : "فاکتور فروش");
            assert.include(paid, "۱۰۰۷");
            assert.include(paid, "۱۰۲۴");
            assert.include(paid, "<strong>پرداخت شد</strong><span>۱۴۰۵/۰۹/۲۴</span>");
            assert.include(paid, "اعتبارسنجی فاکتور");
            assert.notInclude(paid, "معتبر تا");

            assert.include(page(documentView({ mark: "cancelled" }), documentAssets(), template), "<span>لغو شده</span>");
            const draft = page(documentView({ mark: "draft", issuedAt: null }), documentAssets({ qr: null }), template);
            assert.include(draft, `class="watermark draft"`);
            assert.notInclude(draft, "qr.svg");
            assert.notInclude(draft, "معتبر تا");
            const earlier = page(documentView({ mark: "superseded", version: 2 }), documentAssets({ qr: null }), template);
            assert.include(earlier, "نسخهٔ قبلی");
            assert.include(earlier, "نسخه");
        });

        test(`${template}: pages are numbered in Persian digits and nothing points at the network`, ({ assert }) => {
            const html = page(documentView(), documentAssets(), template);
            assert.include(html, `content: "صفحهٔ " counter(page, persian) " از " counter(pages, persian)`);
            assert.notMatch(html, /https?:\/\//);
        });
    }
});

test.group("sales invoice document HTML: modern", () => {
    test("wears the shop's accent, tagline and storefront host", ({ assert }) => {
        const html = page();
        assert.include(html, "--accent: oklch(60% 0.15 190)");
        assert.include(html, "فروشگاه لوازم الکترونیکی");
        assert.include(html, "electro.raayti.com");
        assert.include(html, "A4;");
    });

    test("amount columns grow with their amounts, and very long amounts print smaller", ({ assert }) => {
        const huge = documentView({ lines: [documentLine({ total: 46_529_999_890_000 })] });
        for (const template of ["modern", "official"] as const) {
            const size = (html: string) => Number(/td\.n \{ font-size: ([\d.]+)px/.exec(html)?.[1]);
            assert.notInclude(page(huge, documentAssets(), template), "table-layout: fixed");
            assert.isBelow(size(page(huge, documentAssets(), template)), size(page(documentView(), documentAssets(), template)));
        }
    });

    test("rows carry their product photo; a row without one keeps the indent, and no photos means no column", ({ assert }) => {
        const view = documentView({ lines: [documentLine({ kind: "product" }), documentLine()] });
        const assets = documentAssets({ lineImages: ["line-1.webp", null] });
        const html = page(view, assets);
        assert.include(html, `<span class="photo"><img class="thumb" src="line-1.webp" alt=""></span>`);
        assert.include(html, `<span class="photo"></span>`);
        assert.notInclude(page(view), `class="photo"`);
        assert.notInclude(page(view, assets, "official"), "line-1.webp");
    });

    test("legal fields print only when filled, a company with its own", ({ assert }) => {
        const view = documentView();
        const person = page(documentView({ buyer: { ...view.buyer, national_code: null } }));
        assert.notInclude(person, "کد ملی");
        assert.notInclude(person, "کد اقتصادی");
        const company = page(
            documentView({
                buyer: {
                    ...view.buyer,
                    kind: "company",
                    company_name: "شرکت آریا",
                    company_national_id: "10101234567",
                    economic_code: "411111111111",
                },
            }),
        );
        assert.include(company, "شرکت آریا");
        assert.include(company, "۱۰۱۰۱۲۳۴۵۶۷");
        assert.include(company, "۴۱۱۱۱۱۱۱۱۱۱۱");
        assert.include(company, "نماینده");
    });

    test("tax and discount rows follow the document", ({ assert }) => {
        const view = documentView();
        const discounted = page(documentView({ totals: { ...view.totals, discount_total: 500_000 } }));
        assert.include(discounted, "۵۰٬۰۰۰−");
        assert.include(page(documentView({ pricesIncludeTax: true })), "مالیات (در قیمت‌ها)");
        const untaxed = page(documentView({ taxEnabled: false }));
        assert.notInclude(untaxed, `<th class="n">مالیات</th>`);
        assert.notInclude(untaxed, "مالیات بر ارزش افزوده");
    });
});

test.group("sales invoice document HTML: official", () => {
    test("the standard form: landscape, every party box labelled even when blank, eleven columns with sums", ({ assert }) => {
        const view = documentView();
        const html = page(documentView({ buyer: { ...view.buyer, national_code: null } }), documentAssets(), "official");
        assert.include(html, "A4 landscape");
        assert.include(html, "پیش‌فاکتور فروش کالا و خدمات");
        assert.include(html, "مشخصات فروشنده");
        assert.include(html, "مشخصات خریدار");
        assert.include(html, "مشخصات کالا یا خدمات مورد معامله");
        assert.include(html, "کد ملی:");
        assert.include(html, "شمارهٔ اقتصادی:");
        assert.equal(html.match(/<th>/g)?.length, 11);
        assert.include(html, `class="sums"`);
        assert.include(html, "مهر و امضای خریدار");
        assert.notInclude(html, "--accent");
        assert.include(
            page(documentView({ kind: "invoice", number: 1007 }), documentAssets(), "official"),
            "صورتحساب فروش کالا و خدمات",
        );
    });

    test("discount and tax columns add up to the payable total", ({ assert }) => {
        const view = documentView({
            lines: [
                documentLine({
                    base: 3_000_000,
                    line_discount: 300_000,
                    net: 2_700_000,
                    invoice_discount_share: 200_000,
                    taxable: 2_500_000,
                    tax: 250_000,
                    total: 2_750_000,
                }),
            ],
            totals: {
                subtotal: 2_700_000,
                line_discount_total: 300_000,
                discount_total: 500_000,
                tax_total: 250_000,
                shipping_total: 0,
                grand_total: 2_750_000,
            },
        });
        const html = page(view, documentAssets(), "official");
        assert.include(html, "۵۰٬۰۰۰");
        assert.include(html, "۲۵۰٬۰۰۰");
        assert.include(html, "۲۷۵٬۰۰۰");
    });
});

test.group("sales invoice document HTML: shop colours", () => {
    test("only plain colour values reach the page's CSS", ({ assert }) => {
        assert.equal(safeColor("oklch(60% 0.15 190)", "x"), "oklch(60% 0.15 190)");
        assert.equal(safeColor("#0ea5e9", "x"), "#0ea5e9");
        assert.equal(safeColor("red; } body { display:none", "x"), "x");
        assert.equal(safeColor("oklch(1 2 3)</style><script>", "x"), "x");
        assert.equal(safeColor("url(https://evil)", "x"), "x");
        const html = page(
            documentView(),
            documentAssets({ brand: { accent: "red;}</style>", accentInk: "#fff", tagline: null, website: null } }),
        );
        assert.notInclude(html, "</style>}");
        assert.include(html, "--accent: oklch(55% 0.17 265)");
    });
});
