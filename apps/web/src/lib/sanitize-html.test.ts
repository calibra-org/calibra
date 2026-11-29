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
            '<img src="https://cdn.test/a.webp" loading="lazy">',
        );
    });

    it("refuses javascript: URLs, including entity-obfuscated ones", () => {
        assert.equal(sanitizeHtml('<a href="javascript:alert(1)">x</a>'), '<a rel="nofollow noopener noreferrer">x</a>');
        assert.equal(sanitizeHtml('<a href="&#106;avascript:alert(1)">x</a>'), '<a rel="nofollow noopener noreferrer">x</a>');
        assert.equal(sanitizeHtml('<a href=" JaVaScRiPt:alert(1)">x</a>'), '<a rel="nofollow noopener noreferrer">x</a>');
        assert.equal(sanitizeHtml('<img src="data:image/svg+xml;base64,AAA">'), '<img loading="lazy">');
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
