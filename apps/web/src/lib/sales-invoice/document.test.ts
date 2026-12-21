import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { FALLBACK_MONEY_CONFIG, formatPrice } from "#/lib/format";
import {
    buyerName,
    formatPercent,
    formatQuantity,
    phoneHref,
    salesInvoiceHeading,
    salesInvoiceMetadata,
    salesInvoiceMoney,
    salesInvoiceTotalRows,
} from "#/lib/sales-invoice/document";

const messages = (locale: string) =>
    JSON.parse(readFileSync(new URL(`../../../messages/${locale}.json`, import.meta.url), "utf8"));

describe("salesInvoiceHeading", () => {
    it("reads a proforma as an invoice once it is paid, naming the proforma", () => {
        const proforma = { kind: "proforma", proforma_number: 1024, invoice_number: null } as const;
        assert.deepEqual(salesInvoiceHeading({ ...proforma, state: "open" }), { kind: "proforma", number: 1024, basedOn: null });
        assert.deepEqual(salesInvoiceHeading({ ...proforma, state: "paid", invoice_number: 1007 }), {
            kind: "invoice",
            number: 1007,
            basedOn: 1024,
        });
    });

    it("keeps a direct invoice an invoice", () => {
        const heading = salesInvoiceHeading({ kind: "invoice", state: "open", proforma_number: null, invoice_number: 1008 });
        assert.deepEqual(heading, { kind: "invoice", number: 1008, basedOn: null });
    });
});

describe("quantities and percents", () => {
    it("prints thousandths without trailing zeros, in the page's digits", () => {
        assert.equal(formatQuantity(2000, "fa"), "۲");
        assert.equal(formatQuantity(1500, "fa"), "۱٫۵");
        assert.equal(formatQuantity(1_234_050, "fa"), "۱٬۲۳۴٫۰۵");
        assert.equal(formatQuantity(5, "en"), "0.005");
    });

    it("prints basis points as a percent", () => {
        assert.equal(formatPercent(1000, "fa"), "۱۰");
        assert.equal(formatPercent(950, "en"), "9.5");
    });
});

describe("salesInvoiceMoney", () => {
    it("keeps the unit the document was written in, whatever the shop shows today", () => {
        const rialShop = { ...FALLBACK_MONEY_CONFIG, symbol: "ریال", baseRatio: 1 };
        assert.equal(salesInvoiceMoney("IRT", FALLBACK_MONEY_CONFIG, "fa"), FALLBACK_MONEY_CONFIG);
        const shown = (unit: "IRT" | "IRR", shop: typeof rialShop) =>
            formatPrice(5_491_670, salesInvoiceMoney(unit, shop, "fa"), "fa").replace(/\s/g, " ");
        assert.equal(shown("IRT", rialShop), "۵۴۹٬۱۶۷ تومان");
        assert.equal(shown("IRR", FALLBACK_MONEY_CONFIG), "۵٬۴۹۱٬۶۷۰ ریال");
    });
});

describe("salesInvoiceTotalRows", () => {
    const totals = {
        subtotal: 100,
        line_discount_total: 30,
        discount_total: 0,
        tax_total: 10,
        shipping_total: 0,
        grand_total: 110,
    };

    it("lists only the rows that say something, with the API's amounts", () => {
        const rows = (over: object) =>
            salesInvoiceTotalRows({ totals, tax_enabled: false, prices_include_tax: false, shipping_title: null, ...over });
        assert.deepEqual(rows({}), [{ key: "subtotal", amount: 100, label: null }]);
        assert.deepEqual(
            rows({ tax_enabled: true, shipping_title: "پیک", totals: { ...totals, discount_total: 20 } }).map((r) => [
                r.key,
                r.amount,
                r.label,
            ]),
            [
                ["subtotal", 100, null],
                ["discount", 20, null],
                ["tax", 10, null],
                ["shipping", 0, "پیک"],
            ],
        );
        assert.equal(rows({ tax_enabled: true, prices_include_tax: true })[1]?.key, "taxIncluded");
    });
});

describe("names and phones", () => {
    it("names the company, else the person", () => {
        const person = { kind: "person", first_name: "سارا", last_name: "محمدی", company_name: null };
        assert.equal(buyerName(person as Parameters<typeof buyerName>[0]), "سارا محمدی");
        const company = { ...person, kind: "company", company_name: "آریا" };
        assert.equal(buyerName(company as Parameters<typeof buyerName>[0]), "آریا");
    });

    it("dials a phone however the shop typed it", () => {
        assert.equal(phoneHref("۰۲۱-۶۱۹۳ ۰۰۰۰"), "tel:02161930000");
        assert.equal(phoneHref("+98 21 6193"), "tel:+98216193");
        assert.equal(phoneHref("—"), null);
        assert.equal(phoneHref(null), null);
    });
});

describe("the link preview", () => {
    it("names the shop and the kind of page, never the buyer, a number or an amount", () => {
        for (const locale of ["fa", "en"]) {
            const { metaTitle, metaDescription } = messages(locale).salesInvoice;
            const meta = salesInvoiceMetadata({
                shop: "ولتا",
                logoUrl: "https://cdn.example/l.svg",
                label: metaTitle,
                description: metaDescription,
            });
            assert.equal(meta.title.absolute, `ولتا · ${metaTitle}`);
            assert.deepEqual(meta.openGraph.images, [{ url: "https://cdn.example/l.svg", alt: "ولتا" }]);
            assert.deepEqual([meta.robots, meta.referrer], [{ index: false, follow: false }, "no-referrer"]);
            for (const text of [metaTitle, metaDescription]) assert.doesNotMatch(text, /[{}\d۰-۹]/);
        }
    });
});
