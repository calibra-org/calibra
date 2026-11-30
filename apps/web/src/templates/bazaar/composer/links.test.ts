import assert from "node:assert/strict";
import { test } from "node:test";

import type { ResolvedRefs } from "#/composer/runtime/types";

import { sectionHref } from "./links";

const refs = (links: ResolvedRefs["links"]): ResolvedRefs => ({ media: {}, collections: {}, categories: {}, links });

test("a structured link opens the target's current localized slug", () => {
    const fa = refs({ "category:12": { slug: "گوشی-موبایل", label: "گوشی موبایل", published: true } });
    const en = refs({ "category:12": { slug: "mobile-phones", label: "Mobile phones", published: true } });
    const link = { v: 1, kind: "category", id: 12 };
    assert.equal(sectionHref(link, fa), `/category/${encodeURIComponent("گوشی-موبایل")}`);
    assert.equal(sectionHref(link, en), "/category/mobile-phones");
});

test("legacy string links still work, and bazaar has its own deals and brands pages", () => {
    const empty = refs({});
    assert.equal(sectionHref("/deals", empty), "/deals");
    assert.equal(sectionHref({ kind: "page", key: "brands" }, empty), "/brands");
    assert.equal(sectionHref("/about", empty), "/about");
    assert.equal(sectionHref("https://example.com/x", empty), "https://example.com/x");
    assert.equal(
        sectionHref("/category/7", refs({ "category:7": { slug: "laptops", label: "Laptops", published: true } })),
        "/category/laptops",
    );
});

test("a missing, unpublished or unsafe target renders no link", () => {
    assert.equal(sectionHref({ kind: "product", id: 9 }, refs({})), null);
    assert.equal(
        sectionHref({ kind: "product", id: 9 }, refs({ "product:9": { slug: "x", label: "X", published: false } })),
        null,
    );
    assert.equal(sectionHref("javascript:alert(1)", refs({})), null);
    assert.equal(sectionHref({ kind: "url", href: "javascript:alert(1)" }, refs({})), null);
    assert.equal(sectionHref(null, refs({})), null);
});
