import { test } from "@japa/runner";

import { scrubLinkTokens, withoutLinkTokens } from "#lib/secret_paths";

const TOKEN = "Ab3_-Zk9QwErTyUiOpAsDf";

test.group("Link tokens in logs and error reports", () => {
    test("replaces the token in every URL that carries it, well-formed or not", ({ assert }) => {
        assert.equal(
            withoutLinkTokens(`/api/v1/storefront/sales-invoices/${TOKEN}/pay`),
            "/api/v1/storefront/sales-invoices/:token/pay",
        );
        assert.equal(withoutLinkTokens("/api/v1/storefront/sales-invoices/short"), "/api/v1/storefront/sales-invoices/:token");
        assert.equal(
            withoutLinkTokens(`https://a.raayti.com/i/${TOKEN}?payment=failed`),
            "https://a.raayti.com/i/:token?payment=failed",
        );
        assert.equal(withoutLinkTokens(`/api/invoice/${TOKEN}/pdf?locale=fa`), "/api/invoice/:token/pdf?locale=fa");
        assert.equal(withoutLinkTokens("/api/v1/admin/sales-invoices/12"), "/api/v1/admin/sales-invoices/12");
        assert.equal(withoutLinkTokens("/media/i/photo.webp"), "/media/i/photo.webp");
    });

    test("scrubs a nested event, cycles included", ({ assert }) => {
        const event: Record<string, unknown> = {
            request: { url: `http://api:3333/api/v1/storefront/sales-invoices/${TOKEN}` },
            breadcrumbs: [{ data: { url: `/i/${TOKEN}` } }],
        };
        event.self = event;
        scrubLinkTokens(event);
        assert.notInclude(JSON.stringify({ ...event, self: null }), TOKEN);
    });
});
