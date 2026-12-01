import type { RichDoc } from "@calibra/composer";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { richDocFor, richToc } from "./rich-model";
import { RichText } from "./rich-text";

const render = (doc: RichDoc, hrefOf: (link: unknown) => string | null = () => null) =>
    renderToStaticMarkup(
        createElement(() =>
            RichText({
                doc,
                anchorPrefix: "s1-",
                hrefOf,
                renderLink: ({ href, children, key }) => createElement("a", { href, key }, children),
                classes: { p: "p" },
            }),
        ),
    );

describe("rich text renderer", () => {
    it("keeps the spaces at run edges", () => {
        const html = render({ v: 1, blocks: [{ t: "p", runs: [{ text: "Hello " }, { text: "world", marks: ["b"] }] }] });
        assert.equal(html, '<div><p class="p">Hello <strong class="font-bold">world</strong></p></div>');
    });

    it("renders markup-looking text as text, never as HTML", () => {
        const html = render({
            v: 1,
            blocks: [
                { t: "h2", text: "<img src=x onerror=alert(1)>" },
                { t: "p", runs: [{ text: "</p><script>alert(1)</script>" }] },
            ],
        });
        assert.ok(!html.includes("<img"));
        assert.ok(!html.includes("<script"));
        assert.ok(html.includes("&lt;script&gt;"));
    });

    it("links through the resolver and drops the anchor when the target is not live", () => {
        const link = { v: 1, kind: "shop_page", id: 4 };
        const doc: RichDoc = { v: 1, blocks: [{ t: "p", runs: [{ text: "terms", link: link as never }] }] };
        assert.ok(render(doc, () => "/pages/terms").includes('<a href="/pages/terms">terms</a>'));
        assert.ok(!render(doc, () => null).includes("<a"));
    });

    it("anchors headings by position and lists level-2 headings in the contents", () => {
        const doc: RichDoc = {
            v: 1,
            blocks: [
                { t: "p", runs: [{ text: "intro" }] },
                { t: "h2", text: "Returns" },
                { t: "h3", text: "Detail" },
                { t: "h2", text: "  " },
                { t: "h2", text: "Refunds" },
            ],
        };
        assert.ok(render(doc).includes('<h2 id="s1-h-1">Returns</h2>'));
        assert.deepEqual(richToc(doc, "s1-"), [
            { id: "s1-h-1", text: "Returns" },
            { id: "s1-h-4", text: "Refunds" },
        ]);
    });

    it("skips empty blocks and renders lists", () => {
        const html = render({
            v: 1,
            blocks: [
                { t: "p", runs: [{ text: " " }] },
                { t: "ol", items: [[{ text: "a" }], [{ text: "b" }]] },
            ],
        });
        assert.equal(html, "<div><ol><li>a</li><li>b</li></ol></div>");
    });

    it("falls back to the Persian document in English", () => {
        const fa: RichDoc = { v: 1, blocks: [{ t: "h2", text: "سلام" }] };
        assert.deepEqual(richDocFor({ fa }, "en"), { doc: fa, locale: "fa", fallback: true });
        assert.equal(richDocFor({ fa: { v: 1, blocks: [] } }, "fa"), null);
        assert.equal(richDocFor(null, "fa"), null);
    });
});
