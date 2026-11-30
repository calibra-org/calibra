import { describe, expect, it } from "vitest";

import { canonicalJson, isValidId, newSectionId } from "./ids";
import { normalizeLink } from "./links";
import { checkPlainText } from "./text";
import { isBrandColor } from "./theme";

describe("checkPlainText", () => {
    it.each([
        ["<script>alert(1)</script>", "text_html"],
        ["<b>bold</b>", "text_html"],
        ["</p>", "text_html"],
        ["<!-- x -->", "text_html"],
        [`abc${String.fromCodePoint(0x202e)}def`, "text_control_chars"],
        [`abc${String.fromCodePoint(0x2066)}def`, "text_control_chars"],
        ["abc\u0007", "text_control_chars"],
        ["two\nlines", "text_control_chars"],
        ["x".repeat(121), "text_too_long"],
        ["< img src=x onerror=alert(1)>", "text_html"],
        ["\uFF1Cscript\uFF1E", "text_html"],
        ["line\u2028break", "text_control_chars"],
        ["para\u2029break", "text_control_chars"],
    ])("refuses %j", (value, code) => {
        expect(checkPlainText(value, { maxLength: 120 })).toMatchObject({ ok: false, code });
    });

    it("keeps Persian with ZWNJ, comparisons and trims spaces", () => {
        expect(checkPlainText("  می‌خواهم   ۲ < ۳  ", { maxLength: 120 })).toEqual({ ok: true, value: "می‌خواهم ۲ < ۳" });
        expect(checkPlainText("a\n\n\n\nb", { maxLength: 120, multiline: true })).toEqual({ ok: true, value: "a\n\nb" });
    });

    it("treats line / paragraph separators as newlines and strips invisible marks", () => {
        expect(checkPlainText("a\u2028b", { maxLength: 120, multiline: true })).toEqual({ ok: true, value: "a\nb" });
        expect(checkPlainText("\uFEFFsa\u00ADle\u2060", { maxLength: 120 })).toEqual({ ok: true, value: "sale" });
    });
});

describe("normalizeLink", () => {
    it.each([
        "/\u0000x",
        "/a\u0007b",
        "/a\u202Eb",
        "/a\u2066b",
        "/a\u200Fb",
        "/a\uFEFFb",
        "/a\u2028b",
        "/a\u0085b",
        "http://user:pass@evil.com",
        "https://user@evil.com/x",
    ])("refuses control, bidi, invisible characters and credentials in %j", (value) => {
        expect(normalizeLink(value)).toBeNull();
    });

    it("keeps Persian paths with ZWNJ", () => {
        expect(normalizeLink("/category/کتاب‌ها")).toBe("/category/کتاب‌ها");
    });

    it.each(["javascript:alert(1)", "//evil.com", "/\\evil.com", "data:text/html,x", "ftp://x.ir", "/a b", "https://"])(
        "refuses %j",
        (value) => {
            expect(normalizeLink(value)).toBeNull();
        },
    );

    it.each([
        ["/category/x", "/category/x"],
        ["https://x.ir", "https://x.ir/"],
        [" /products?sort=newest ", "/products?sort=newest"],
    ])("accepts %j", (value, expected) => {
        expect(normalizeLink(value)).toBe(expected);
    });
});

describe("ids + canonical JSON", () => {
    it("generates valid unique ids", () => {
        const ids = new Set(Array.from({ length: 200 }, () => newSectionId()));
        expect(ids.size).toBe(200);
        for (const id of ids) expect(isValidId(id)).toBe(true);
    });

    it("sorts keys at every level", () => {
        expect(canonicalJson({ b: 1, a: { d: [{ z: 1, y: 2 }], c: undefined } })).toBe('{"a":{"d":[{"y":2,"z":1}]},"b":1}');
    });
});

describe("isBrandColor", () => {
    it.each(["oklch(62% 0.15 190)", "oklch(0.5 0.2 360)", "#12ab9f"])("accepts %j", (value) => {
        expect(isBrandColor(value)).toBe(true);
    });

    it.each(["oklch(100% 9.9 999)", "oklch(101% 0.1 10)", "oklch(50% 0.5 10)", "oklch(50% 0.1 361)", "red"])(
        "refuses the out-of-range or unknown %j",
        (value) => {
            expect(isBrandColor(value)).toBe(false);
        },
    );
});
