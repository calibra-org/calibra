import { describe, expect, it } from "vitest";

import { RICH_TEXT_ATTRIBUTES, RICH_TEXT_TAGS, sanitizeRichText } from "./sanitize";

describe("sanitizeRichText: the allow-list", () => {
    it("is exactly the documented tag and attribute set", () => {
        expect([...RICH_TEXT_TAGS].sort()).toEqual(
            [
                "a",
                "blockquote",
                "br",
                "code",
                "em",
                "figcaption",
                "figure",
                "h2",
                "h3",
                "h4",
                "hr",
                "img",
                "li",
                "ol",
                "p",
                "pre",
                "s",
                "strong",
                "table",
                "tbody",
                "td",
                "th",
                "thead",
                "tr",
                "u",
                "ul",
            ].sort(),
        );
        expect(Object.keys(RICH_TEXT_ATTRIBUTES).sort()).toEqual(
            [
                "alt",
                "colspan",
                "data-align",
                "data-size",
                "height",
                "href",
                "rel",
                "rowspan",
                "src",
                "style",
                "target",
                "width",
            ].sort(),
        );
    });

    it("keeps the editor's own output unchanged", () => {
        const html = [
            '<h2 style="text-align: center">عنوان</h2>',
            "<p><strong>a</strong> <em>b</em> <u>c</u> <s>d</s> <code>e</code></p>",
            '<figure data-size="medium" data-align="end"><img src="https://media.test/a.webp" alt="لامپ" width="1200" height="800"><figcaption>زیرنویس</figcaption></figure>',
            '<table><tbody><tr><th colspan="2"><p>h</p></th></tr><tr><td><p>1</p></td><td><p>2</p></td></tr></tbody></table>',
            "<hr>",
            '<p><a target="_blank" rel="noopener nofollow" href="/category/12">x</a></p>',
        ].join("");
        expect(sanitizeRichText(html)).toBe(html);
    });

    it("drops script, event handlers, classes and unknown attributes", () => {
        expect(sanitizeRichText('<p class="x" onclick="y()" id="z">t</p><script>alert(1)</script>')).toBe("<p>t</p>");
        expect(sanitizeRichText('<p data-evil="1" aria-label="x">t</p>')).toBe("<p>t</p>");
    });

    it("keeps style only as an allowed text-align on paragraphs and headings", () => {
        expect(sanitizeRichText('<p style="color:red; text-align: end">t</p>')).toBe('<p style="text-align: end">t</p>');
        expect(sanitizeRichText('<p style="text-align: left">t</p>')).toBe("<p>t</p>");
        expect(sanitizeRichText('<p style="text-align: start">t</p>')).toBe("<p>t</p>");
        expect(sanitizeRichText('<p style="background:url(javascript:x)">t</p>')).toBe("<p>t</p>");
        expect(sanitizeRichText('<td style="text-align: center">t</td>')).not.toContain("style");
        expect(sanitizeRichText('<table style="min-width: 75px"><tbody><tr><td>t</td></tr></tbody></table>')).toBe(
            "<table><tbody><tr><td>t</td></tr></tbody></table>",
        );
    });

    it("refuses data:, blob:, javascript: and protocol-relative image sources, and the figure with them", () => {
        for (const src of [
            "data:image/png;base64,AAAA",
            "blob:https://admin.test/1",
            "javascript:alert(1)",
            "//evil.test/a.png",
        ]) {
            expect(sanitizeRichText(`<figure data-size="full" data-align="center"><img src="${src}" alt="a"></figure>`)).toBe("");
        }
        expect(sanitizeRichText('<p>a</p><img src="data:image/png;base64,AAAA">')).toBe("<p>a</p>");
    });

    it("checks enumerations and numbers", () => {
        expect(
            sanitizeRichText(
                '<figure data-size="huge" data-align="left"><img src="/m/a.webp" alt="" width="12px" height="-3"></figure>',
            ),
        ).toBe('<figure><img src="/m/a.webp" alt=""></figure>');
        expect(sanitizeRichText('<table><tbody><tr><td colspan="1" rowspan="999">t</td></tr></tbody></table>')).toBe(
            "<table><tbody><tr><td>t</td></tr></tbody></table>",
        );
    });

    it("drops colgroup, attributes on the wrong tag and empty captions", () => {
        expect(
            sanitizeRichText('<table><colgroup><col style="width:9px"></colgroup><tbody><tr><td>t</td></tr></tbody></table>'),
        ).toBe("<table><tbody><tr><td>t</td></tr></tbody></table>");
        expect(sanitizeRichText('<p src="https://x.test/a.png" width="3">t</p>')).toBe("<p>t</p>");
        expect(sanitizeRichText('<figure><img src="/a.webp" alt="x"><figcaption>  </figcaption></figure>')).toBe(
            '<figure><img src="/a.webp" alt="x"></figure>',
        );
    });

    it("keeps link schemes in step with the link field", () => {
        expect(sanitizeRichText('<a href="javascript:alert(1)">x</a>')).toBe("<a>x</a>");
        expect(sanitizeRichText('<a href="tel:+98912" target="_top">x</a>')).toBe('<a href="tel:+98912">x</a>');
    });

    it("returns an empty string for an empty document", () => {
        expect(sanitizeRichText("")).toBe("");
        expect(sanitizeRichText("  ")).toBe("");
    });
});
