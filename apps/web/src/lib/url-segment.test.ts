import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { pathSegment } from "./url-segment";

describe("pathSegment", () => {
    it("keeps Persian letters, digits and the ZWNJ, and leaves ASCII as encodeURIComponent does", () => {
        const slug = "گوشی-موبایل-redmi-note-14-۲۵۶-گیگ‌ها";
        assert.equal(pathSegment(slug), slug);
        assert.equal(pathSegment("plain-ascii_1.2~x"), "plain-ascii_1.2~x");
    });

    it("encodes what would change the URL's meaning or is invisible", () => {
        assert.equal(pathSegment("a/b?c#d%e f"), "a%2Fb%3Fc%23d%25e%20f");
        assert.equal(pathSegment("x‏y z"), "x%E2%80%8Fy%C2%A0z");
        assert.equal(pathSegment('"<x>"'), "%22%3Cx%3E%22");
    });

    it("resolves to the same request path as encodeURIComponent", () => {
        const slug = "تبلت-و-کتاب‌خوان (۲۰۲۶)/new";
        const raw = new URL(`/category/${pathSegment(slug)}`, "https://shop.example").pathname;
        const encoded = new URL(`/category/${encodeURIComponent(slug)}`, "https://shop.example").pathname;
        assert.equal(raw, encoded);
    });
});
