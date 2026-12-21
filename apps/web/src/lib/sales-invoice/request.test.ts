import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { clientHeaders } from "#/composer/runtime/bff";
import { isSalesInvoicePath, SALES_INVOICE_HEADERS, salesInvoiceRequest } from "#/lib/sales-invoice/request";
import { TEMPLATES } from "#/lib/templates/registry";
import { buildTemplateRewrite } from "#/lib/templates/rewrite";

const LOCALES = { locales: ["fa", "en"], defaultLocale: "fa" };
const TOKEN = "Ab3_x-9KqLmN0pRsTuVwYz";
const target = (path: string) => salesInvoiceRequest(`https://electro.example${path}`, LOCALES)?.target ?? null;

describe("the payable link rewrite", () => {
    it("moves the token into the query, never into a segment", () => {
        assert.equal(target(`/i/${TOKEN}`), `https://electro.example/fa/i?t=${TOKEN}`);
        assert.equal(target(`/en/i/${TOKEN}`), `https://electro.example/en/i?t=${TOKEN}`);
    });

    it("keeps the gateway's return parameters", () => {
        assert.equal(
            target(`/i/${TOKEN}?payment=failed&reason=psp_cancelled`),
            `https://electro.example/fa/i?payment=failed&reason=psp_cancelled&t=${TOKEN}`,
        );
    });

    it("accepts the token in the query of /i itself, and lets a path token win", () => {
        assert.equal(target(`/i?t=${TOKEN}`), `https://electro.example/fa/i?t=${TOKEN}`);
        assert.equal(target(`/i/${TOKEN}?t=other`), `https://electro.example/fa/i?t=${TOKEN}`);
    });

    it("rewrites malformed tokens too: the API answers them", () => {
        assert.equal(target("/i/nope.png"), "https://electro.example/fa/i?t=nope.png");
        assert.equal(target("/i/a/b"), "https://electro.example/fa/i?t=a%2Fb");
        assert.equal(target("/i"), "https://electro.example/fa/i");
    });

    it("leaves every other path alone", () => {
        for (const path of ["/", "/en", "/iphone", "/en/info/x", "/product/i", "/pages/i/x"])
            assert.equal(target(path), null, path);
    });

    it("lands on the fixed page of each template's tree", () => {
        const rewrite = (template: (typeof TEMPLATES)[keyof typeof TEMPLATES]) =>
            buildTemplateRewrite({
                requestUrl: `https://electro.example/i/${TOKEN}`,
                intlRewrite: target(`/i/${TOKEN}`),
                template,
                tenantSlug: "electro",
                ...LOCALES,
            });
        assert.equal(rewrite(TEMPLATES.bazaar), `https://electro.example/bazaar/electro/fa/i?t=${TOKEN}`);
        assert.equal(rewrite(TEMPLATES.default), null);
    });

    it("is private, unindexed and sends no referrer", () => {
        assert.deepEqual(SALES_INVOICE_HEADERS, {
            "Cache-Control": "private, no-store",
            "X-Robots-Tag": "noindex, nofollow",
            "Referrer-Policy": "no-referrer",
        });
    });
});

describe("isSalesInvoicePath", () => {
    it("names payable links in both languages and nothing else", () => {
        for (const path of ["/i", `/i/${TOKEN}`, `/en/i/${TOKEN}`, "/fa/i/x"]) assert.equal(isSalesInvoicePath(path), true, path);
        for (const path of ["/", "/iphone", "/en", "/product/i"]) assert.equal(isSalesInvoicePath(path), false, path);
    });
});

describe("the caller details handed to the API", () => {
    const headers = new Headers({
        "x-real-ip": "203.0.113.7",
        "x-forwarded-for": "198.51.100.9, 203.0.113.7",
        "user-agent": "WhatsApp/2.23",
    });

    it("forwards the edge's client IP, never the browser's own X-Forwarded-For", () => {
        assert.deepEqual(clientHeaders(headers), { "x-forwarded-for": "203.0.113.7" });
    });

    it("adds the browser's user agent only when asked (the view beacon's bot check)", () => {
        assert.deepEqual(clientHeaders(headers, { userAgent: true }), {
            "x-forwarded-for": "203.0.113.7",
            "user-agent": "WhatsApp/2.23",
        });
    });

    it("sends nothing it does not know", () => {
        assert.deepEqual(clientHeaders(new Headers({ "x-forwarded-for": "198.51.100.9" }), { userAgent: true }), {});
        assert.deepEqual(clientHeaders(new Headers({ "x-real-ip": "1.2.3.4\r\nx: y".replace(/[\r\n]/g, " ") })), {});
    });
});
