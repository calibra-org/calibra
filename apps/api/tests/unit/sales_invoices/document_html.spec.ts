import { test } from "@japa/runner";

import { renderSalesInvoiceHtml } from "#services/sales_invoices/document_html";
import { documentAssets, documentLine, documentView } from "#tests/helpers/sales_invoice_document";

/** The printed document (`docs/invoices.md` §8.2): what each state shows, and that nobody's text becomes markup. */

const page = (view = documentView(), assets = documentAssets()) => renderSalesInvoiceHtml(view, assets);

test.group("sales invoice document HTML", () => {
    test("an open proforma: number, Jalali date, deadline, both parties, amounts in Toman and in words", ({ assert }) => {
        const html = page();
        assert.include(html, `<html lang="fa" dir="rtl">`);
        assert.include(html, "<h1>پیش‌فاکتور</h1>");
        assert.include(html, "۱۰۲۴");
        assert.include(html, "۱۴۰۵/۰۹/۲۳");
        assert.include(html, "معتبر تا:</dt><dd>۲۵ آذر ساعت ۱۸");
        assert.include(html, "مشخصات فروشنده");
        assert.include(html, "مشخصات خریدار");
        assert.include(html, "۰۹۱۲۱۲۳۴۵۶۷");
        assert.include(html, "۰۴۹۹۳۷۰۸۹۹");
        assert.include(html, "۱٫۵");
        assert.include(html, "۳۳۰٬۰۰۰ تومان");
        assert.include(html, "سیصد و سی هزار تومان");
        assert.include(html, "مبالغ به تومان");
        assert.include(html, "برای مشاهده و پرداخت آنلاین اسکن کنید");
        assert.notInclude(html, `class="watermark`);
        assert.notInclude(html, `class="paid"`);
    });

    test("a Rial shop reads Rial everywhere", ({ assert }) => {
        const html = page(documentView({ currencyDisplay: "IRR" }));
        assert.include(html, "مبالغ به ریال");
        assert.include(html, "۳٬۳۰۰٬۰۰۰ ریال");
        assert.include(html, "سه میلیون و سیصد هزار ریال");
        assert.notInclude(html, "تومان");
    });

    test("every value a person typed is escaped", ({ assert }) => {
        const evil = `<img src=x onerror=1>"'&`;
        const view = documentView();
        const html = page(
            documentView({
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
                    documentLine({
                        name: evil,
                        sku: evil,
                        unit: evil,
                        note: evil,
                        variant_terms: [{ attribute: evil, term: evil }],
                    }),
                ],
                shippingTitle: evil,
                notesCustomer: evil,
            }),
        );
        assert.notInclude(html, "<img src=x");
        assert.include(html, "&lt;img src=x onerror=1&gt;&quot;&#39;&amp;");
        assert.notInclude(html, "<script");
    });

    test("each state carries its own mark", ({ assert }) => {
        const paid = page(
            documentView({
                kind: "invoice",
                number: 1007,
                proformaNumber: 1024,
                mark: "paid",
                paidAt: new Date("2026-12-15T08:00:00Z"),
            }),
        );
        assert.include(paid, "<h1>فاکتور فروش</h1>");
        assert.include(paid, "۱۰۰۷");
        assert.include(paid, "شمارهٔ پیش‌فاکتور:</dt><dd>۱۰۲۴");
        assert.include(paid, "<strong>پرداخت شد</strong><span>۱۴۰۵/۰۹/۲۴</span>");
        assert.include(paid, "اعتبارسنجی فاکتور");
        assert.notInclude(paid, "معتبر تا");

        assert.include(page(documentView({ mark: "cancelled" })), "<span>لغو شده</span>");
        const draft = page(documentView({ mark: "draft", issuedAt: null }), documentAssets({ qr: null }));
        assert.include(draft, "<span>پیش‌نویس</span>");
        assert.notInclude(draft, "qr.svg");
        assert.notInclude(draft, "معتبر تا");
        const earlier = page(documentView({ mark: "superseded", version: 2 }), documentAssets({ qr: null }));
        assert.include(earlier, "نسخهٔ قبلی");
        assert.include(earlier, "نسخه:</dt><dd>۲");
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
        assert.notInclude(page(), "سهم هر ردیف از تخفیف کلی");
        const discounted = page(documentView({ totals: { ...view.totals, discount_total: 500_000 } }));
        assert.include(discounted, "سهم هر ردیف از تخفیف کلی");
        assert.include(discounted, "۵۰٬۰۰۰−");
        assert.include(page(documentView({ pricesIncludeTax: true })), "در قیمت‌ها لحاظ شده");
        assert.notInclude(page(documentView({ taxEnabled: false })), "<span>مالیات</span>");
    });

    test("pages are numbered in Persian digits and nothing points at the network", ({ assert }) => {
        assert.include(page(), `content: "صفحهٔ " counter(page, persian) " از " counter(pages, persian)`);
        assert.notMatch(page(), /https?:\/\//);
    });
});
