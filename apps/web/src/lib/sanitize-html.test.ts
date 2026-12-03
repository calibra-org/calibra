import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { htmlToText, sanitizeHtml } from "#/lib/sanitize-html";

describe("sanitizeHtml", () => {
    it("keeps allowlisted formatting", () => {
        assert.equal(
            sanitizeHtml("<p>سلام <strong>دنیا</strong></p><ul><li>a</li></ul>"),
            "<p>سلام <strong>دنیا</strong></p><ul><li>a</li></ul>",
        );
    });

    it("drops script/style content entirely", () => {
        assert.equal(sanitizeHtml("<p>ok</p><script>alert(1)</script><style>p{}</style>"), "<p>ok</p>");
    });

    it("strips event handlers and unknown attributes", () => {
        assert.equal(sanitizeHtml('<p onclick="x()" class="a" style="color:red">t</p>'), "<p>t</p>");
        assert.equal(
            sanitizeHtml('<img src="https://cdn.test/a.webp" onerror="x()">'),
            '<img src="https://cdn.test/a.webp" loading="lazy" decoding="async">',
        );
    });

    it("refuses javascript: URLs, including entity-obfuscated ones", () => {
        assert.equal(sanitizeHtml('<a href="javascript:alert(1)">x</a>'), '<a rel="nofollow noopener noreferrer">x</a>');
        assert.equal(sanitizeHtml('<a href="&#106;avascript:alert(1)">x</a>'), '<a rel="nofollow noopener noreferrer">x</a>');
        assert.equal(sanitizeHtml('<a href=" JaVaScRiPt:alert(1)">x</a>'), '<a rel="nofollow noopener noreferrer">x</a>');
        assert.equal(sanitizeHtml('<img src="data:image/svg+xml;base64,AAA">'), '<img loading="lazy" decoding="async">');
    });

    it("keeps safe links and hardens them", () => {
        assert.equal(
            sanitizeHtml('<a href="https://shop.test/p?a=1&b=2">x</a>'),
            '<a href="https://shop.test/p?a=1&amp;b=2" rel="nofollow noopener noreferrer">x</a>',
        );
    });

    it("escapes stray angle brackets and drops unknown tags but keeps their text", () => {
        assert.equal(sanitizeHtml("a < b <blink>c</blink>"), "a &lt; b c");
        assert.equal(sanitizeHtml("<!-- secret --><p>v</p>"), "<p>v</p>");
    });

    it("closes unbalanced tags and ignores stray closers", () => {
        assert.equal(sanitizeHtml("<p><strong>x</p></em>"), "<p><strong>x</strong></p>");
    });

    it("demotes h1 so the page keeps one top-level heading", () => {
        assert.equal(sanitizeHtml("<h1>T</h1>"), "<h2>T</h2>");
    });

    it("cannot be broken out of with quotes", () => {
        assert.equal(
            sanitizeHtml(`<a href='x" onmouseover="y'>z</a>`),
            '<a href="x&quot; onmouseover=&quot;y" rel="nofollow noopener noreferrer">z</a>',
        );
    });

    it("keeps the admin editor's image block with its enumerated size and place", () => {
        assert.equal(
            sanitizeHtml(
                '<figure data-size="medium" data-align="end" class="x"><img src="https://media.test/a.webp" alt="لامپ" width="1200" height="800"><figcaption>زیرنویس</figcaption></figure>',
            ),
            '<figure data-size="medium" data-align="end"><img src="https://media.test/a.webp" alt="لامپ" width="1200" height="800" loading="lazy" decoding="async"><figcaption>زیرنویس</figcaption></figure>',
        );
        assert.equal(
            sanitizeHtml(
                '<figure data-size="huge" data-align="left" data-x="1"><img src="/m/a.webp" width="12px" height="-1"></figure>',
            ),
            '<figure><img src="/m/a.webp" loading="lazy" decoding="async"></figure>',
        );
    });

    it("keeps style only as a logical text-align on paragraphs and headings", () => {
        assert.equal(sanitizeHtml('<h2 style="text-align: center">t</h2>'), '<h2 style="text-align: center">t</h2>');
        assert.equal(sanitizeHtml('<p style="text-align:end;">t</p>'), '<p style="text-align: end">t</p>');
        assert.equal(sanitizeHtml('<p style="text-align: center; color: red">t</p>'), "<p>t</p>");
        assert.equal(sanitizeHtml('<p style="background:url(javascript:alert(1))">t</p>'), "<p>t</p>");
        assert.equal(sanitizeHtml('<td style="text-align: center">t</td>'), "<td>t</td>");
        assert.equal(sanitizeHtml('<div style="text-align: center">t</div>'), "<div>t</div>");
    });

    it("wraps a table in its own sideways scroller and keeps cell spans numeric", () => {
        assert.equal(
            sanitizeHtml(
                '<table class="evil"><tbody><tr><th colspan="2">h</th></tr><tr><td rowspan="x">a</td><td>b</td></tr></tbody></table><p>after</p>',
            ),
            '<div class="rich-table"><table><tbody><tr><th colspan="2">h</th></tr><tr><td>a</td><td>b</td></tr></tbody></table></div><p>after</p>',
        );
        assert.equal(sanitizeHtml("<table><tr><td>open"), '<div class="rich-table"><table><tr><td>open</td></tr></table></div>');
        assert.equal(sanitizeHtml('<div class="rich-table">x</div>'), "<div>x</div>");
    });

    it("returns empty for empty input", () => {
        assert.equal(sanitizeHtml(null), "");
        assert.equal(sanitizeHtml(""), "");
    });
});

describe("htmlToText", () => {
    it("flattens markup into a single line", () => {
        assert.equal(htmlToText("<p>Hello&nbsp;<b>world</b></p>\n<script>x</script>"), "Hello world");
    });
});
