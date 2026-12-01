import { test } from "@japa/runner";

import { resolveStorefrontUrl, type StorefrontDomainRow } from "#services/platform/storefront_url";
import env from "#start/env";

const SUBDOMAIN: StorefrontDomainRow = {
    domain: "volta.shops.example.ir",
    kind: "subdomain",
    isPrimary: true,
    tlsStatus: "active",
};

function custom(domain: string, overrides: Partial<StorefrontDomainRow> = {}): StorefrontDomainRow {
    return { domain, kind: "custom", isPrimary: false, tlsStatus: "active", ...overrides };
}

test.group("resolveStorefrontUrl", (group) => {
    let savedSuffix: string | undefined;
    group.each.setup(() => {
        savedSuffix = env.get("SHOP_DOMAIN_SUFFIX");
        env.set("SHOP_DOMAIN_SUFFIX", "shops.example.ir");
    });
    group.each.teardown(() => env.set("SHOP_DOMAIN_SUFFIX", savedSuffix ?? ""));

    test("a dev template wins and has its trailing slash trimmed", ({ assert }) => {
        const url = resolveStorefrontUrl({
            slug: "volta",
            template: "https://{slug}.web.local.calibra.localhost:13143/",
            domains: [SUBDOMAIN, custom("volta.ir", { isPrimary: true })],
        });
        assert.equal(url, "https://volta.web.local.calibra.localhost:13143");
    });

    test("a live custom domain beats the platform subdomain", ({ assert }) => {
        assert.equal(resolveStorefrontUrl({ slug: "volta", domains: [SUBDOMAIN, custom("Volta.IR")] }), "https://volta.ir");
    });

    test("the primary custom domain wins when several are live", ({ assert }) => {
        const domains = [SUBDOMAIN, custom("old-volta.ir"), custom("volta.ir", { isPrimary: true })];
        assert.equal(resolveStorefrontUrl({ slug: "volta", domains }), "https://volta.ir");
    });

    test("a custom domain whose certificate is not live yet is skipped", ({ assert }) => {
        const domains = [SUBDOMAIN, custom("volta.ir", { isPrimary: true, tlsStatus: "pending" })];
        assert.equal(resolveStorefrontUrl({ slug: "volta", domains }), "https://volta.shops.example.ir");
    });

    test("with no domain rows it falls back to the conventional host", ({ assert }) => {
        assert.equal(resolveStorefrontUrl({ slug: "mehr", domains: [], template: "" }), "https://mehr.shops.example.ir");
    });
});
