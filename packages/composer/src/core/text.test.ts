import { describe, expect, it } from "vitest";

import { canonicalJson, isValidId, newSectionId } from "./ids";
import { normalizeLink } from "./links";
import { checkPlainText } from "./text";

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
    ])("refuses %j", (value, code) => {
        expect(checkPlainText(value, { maxLength: 120 })).toMatchObject({ ok: false, code });
    });

    it("keeps Persian with ZWNJ, comparisons and trims spaces", () => {
        expect(checkPlainText("  می‌خواهم   ۲ < ۳  ", { maxLength: 120 })).toEqual({ ok: true, value: "می‌خواهم ۲ < ۳" });
        expect(checkPlainText("a\n\n\n\nb", { maxLength: 120, multiline: true })).toEqual({ ok: true, value: "a\n\nb" });
    });
});

describe("normalizeLink", () => {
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
