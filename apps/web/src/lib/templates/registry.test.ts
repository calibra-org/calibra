import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
    allowedTemplates,
    isTemplateKey,
    previewRequest,
    RESERVED_SEGMENTS,
    resolveTemplate,
    selectTemplate,
    TEMPLATES,
    templatePathname,
} from "#/lib/templates/registry";
import { buildTemplateRewrite } from "#/lib/templates/rewrite";

const ALL = allowedTemplates(undefined);
const LOCALES = ["fa", "en"] as const;

describe("template registry", () => {
    it("resolves registered keys and rejects anything else", () => {
        assert.equal(resolveTemplate("default"), TEMPLATES.default);
        assert.equal(resolveTemplate("bazaar"), TEMPLATES.bazaar);
        for (const key of ["", "Bazaar", "constructor", "__proto__", null, undefined]) {
            assert.equal(resolveTemplate(key), null, String(key));
        }
        assert.equal(isTemplateKey("toString"), false);
    });

    it("reserves the first segment of every non-empty route prefix", () => {
        assert.deepEqual([...RESERVED_SEGMENTS], ["bazaar"]);
    });

    it("allows every template unless the deployment narrows the list", () => {
        assert.deepEqual([...ALL].sort(), ["bazaar", "default"]);
        assert.deepEqual([...allowedTemplates("default")], ["default"]);
        assert.deepEqual([...allowedTemplates(" bazaar , nope ")], ["bazaar"]);
        assert.deepEqual([...allowedTemplates("nope")], ["default"]);
        assert.deepEqual([...allowedTemplates(" , ")].sort(), ["bazaar", "default"]);
    });

    it("selects the shop's template, a valid preview first, null when not served", () => {
        assert.equal(selectTemplate({ tenantKey: "default", allowed: ALL }), TEMPLATES.default);
        assert.equal(selectTemplate({ tenantKey: "bazaar", allowed: ALL }), TEMPLATES.bazaar);
        assert.equal(selectTemplate({ tenantKey: "default", previewKey: "bazaar", allowed: ALL }), TEMPLATES.bazaar);
        assert.equal(selectTemplate({ tenantKey: "bazaar", previewKey: "junk", allowed: ALL }), TEMPLATES.bazaar);
        assert.equal(selectTemplate({ tenantKey: "unknown", allowed: ALL }), null);
        assert.equal(selectTemplate({ tenantKey: "bazaar", allowed: allowedTemplates("default") }), null);
        assert.equal(
            selectTemplate({ tenantKey: "default", previewKey: "bazaar", allowed: allowedTemplates("default") }),
            TEMPLATES.default,
        );
    });

    it("reads preview changes from the query string", () => {
        assert.equal(previewRequest(new URLSearchParams("")), null);
        assert.equal(previewRequest(new URLSearchParams("template=bazaar")), "bazaar");
        assert.equal(previewRequest(new URLSearchParams("template=")), "");
        assert.equal(previewRequest(new URLSearchParams("template=evil")), "");
    });
});

describe("templatePathname", () => {
    it("leaves default-template paths untouched", () => {
        assert.equal(templatePathname(TEMPLATES.default, "/fa/product/x", "fa"), "/fa/product/x");
        assert.equal(templatePathname(TEMPLATES.default, "/en", "en"), "/en");
    });

    it("prefixes a template's tree", () => {
        assert.equal(templatePathname(TEMPLATES.bazaar, "/fa", "fa", "electro"), "/bazaar/electro/fa");
        assert.equal(templatePathname(TEMPLATES.bazaar, "/fa/product/x", "fa", "electro"), "/bazaar/electro/fa/product/x");
        assert.equal(templatePathname(TEMPLATES.bazaar, "/", "fa", "electro"), "/bazaar/electro");
    });

    it("puts the shop slug into a per-tenant tree, and never an invalid one", () => {
        assert.equal(templatePathname(TEMPLATES.bazaar, "/en/cart", "en", "aurora"), "/bazaar/aurora/en/cart");
        assert.equal(templatePathname(TEMPLATES.bazaar, "/fa/cart", "fa", null), "/bazaar/_reserved/fa/cart");
        assert.equal(templatePathname(TEMPLATES.bazaar, "/fa/cart", "fa", "../aurora"), "/bazaar/_reserved/fa/cart");
        assert.equal(templatePathname(TEMPLATES.bazaar, "/fa/cart", "fa", "__shell__"), "/bazaar/_reserved/fa/cart");
    });

    it("never lets a public path address an internal tree", () => {
        assert.equal(templatePathname(TEMPLATES.bazaar, "/fa/bazaar/fa/cart", "fa", "electro"), "/bazaar/electro/fa/_reserved");
        assert.equal(templatePathname(TEMPLATES.default, "/en/bazaar/en", "en"), "/en/_reserved");
    });
});

describe("buildTemplateRewrite", () => {
    const base = { locales: LOCALES, defaultLocale: "fa" };

    it("needs no extra rewrite for the default template", () => {
        assert.equal(
            buildTemplateRewrite({
                ...base,
                requestUrl: "https://shop.test/product/x",
                intlRewrite: "https://shop.test/fa/product/x",
                template: TEMPLATES.default,
            }),
            null,
        );
        assert.equal(
            buildTemplateRewrite({
                ...base,
                requestUrl: "https://shop.test/en/cart",
                intlRewrite: null,
                template: TEMPLATES.default,
            }),
            null,
        );
    });

    it("prefixes next-intl's rewrite and keeps the query string", () => {
        assert.equal(
            buildTemplateRewrite({
                ...base,
                requestUrl: "https://shop.test/product/x?ref=1",
                intlRewrite: "https://shop.test/fa/product/x?ref=1",
                template: TEMPLATES.bazaar,
                tenantSlug: "electro",
            }),
            "https://shop.test/bazaar/electro/fa/product/x?ref=1",
        );
    });

    it("prefixes a pass-through (already-prefixed locale) request", () => {
        assert.equal(
            buildTemplateRewrite({
                ...base,
                requestUrl: "https://shop.test/en/cart",
                intlRewrite: null,
                template: TEMPLATES.bazaar,
                tenantSlug: "electro",
            }),
            "https://shop.test/bazaar/electro/en/cart",
        );
        assert.equal(
            buildTemplateRewrite({
                ...base,
                requestUrl: "https://shop.test/",
                intlRewrite: "/fa",
                template: TEMPLATES.bazaar,
                tenantSlug: "electro",
            }),
            "https://shop.test/bazaar/electro/fa",
        );
    });

    it("sends direct requests for an internal tree to not-found", () => {
        assert.equal(
            buildTemplateRewrite({
                ...base,
                requestUrl: "https://shop.test/bazaar/fa/cart",
                intlRewrite: "https://shop.test/fa/bazaar/fa/cart",
                template: TEMPLATES.bazaar,
                tenantSlug: "electro",
            }),
            "https://shop.test/bazaar/electro/fa/_reserved",
        );
        assert.equal(
            buildTemplateRewrite({
                ...base,
                requestUrl: "https://shop.test/bazaar",
                intlRewrite: "https://shop.test/fa/bazaar",
                template: TEMPLATES.default,
            }),
            "https://shop.test/fa/_reserved",
        );
    });
});
