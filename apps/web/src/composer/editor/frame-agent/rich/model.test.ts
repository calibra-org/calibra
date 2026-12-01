import { type RichDoc, richFromProseMirror, richToProseMirror } from "@calibra/composer";
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { filterChoices, ownDoc, richCounts, sameJson, withLocaleDoc, writerOutput } from "./model";

const rule = { maxBlocks: 200, maxChars: 20_000 };
const p = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] });

/** Every node and mark the writer produces, as the stored model. */
const EVERY: RichDoc = {
    v: 1,
    blocks: [
        { t: "h2", text: "شرایط استفاده" },
        {
            t: "p",
            runs: [
                { text: "Hello " },
                { text: "bold", marks: ["b"] },
                { text: " " },
                { text: "italic", marks: ["i"] },
                { text: " " },
                { text: "both", marks: ["b", "i"] },
                { text: " " },
                { text: "a page", link: { v: 1, kind: "shop_page", id: 4 } },
                { text: " and " },
                { text: "bold link", marks: ["b"], link: { v: 1, kind: "category", id: 12 } },
            ],
        },
        { t: "h3", text: "Sub" },
        { t: "quote", runs: [{ text: "a quote " }, { text: "with bold", marks: ["b"] }] },
        { t: "ul", items: [[{ text: "one" }], [{ text: "two", marks: ["i"] }]] },
        { t: "hr" },
        { t: "ol", items: [[{ text: "first" }], [{ text: "می\u200Cخواهم" }]] },
    ],
};

describe("writer model", () => {
    it("round-trips every node and mark through the writer's JSON, edge spaces included", () => {
        const out = writerOutput(richToProseMirror(EVERY), rule);
        assert.equal(out.issue, null);
        assert.deepEqual(out.doc, EVERY);
        assert.deepEqual(richFromProseMirror(richToProseMirror(EVERY)), EVERY);
    });

    it("an empty writer is no document", () => {
        assert.deepEqual(writerOutput({ type: "doc", content: [{ type: "paragraph" }] }, rule), {
            doc: null,
            issue: null,
            counts: { chars: 0, words: 0, blocks: 0 },
        });
    });

    it("refuses what the validator refuses, and counts how far over the cap a text is", () => {
        const markup = writerOutput({ type: "doc", content: [p("<script>x</script>")] }, rule);
        assert.equal(markup.doc, null);
        assert.equal(markup.issue?.code, "text_html");

        const long = writerOutput({ type: "doc", content: [p("x".repeat(30))] }, { maxBlocks: 200, maxChars: 20 });
        assert.equal(long.doc, null);
        assert.equal(long.issue?.code, "rich_text_too_long");
        assert.equal(long.counts.chars, 30);

        const many = writerOutput({ type: "doc", content: [p("a"), p("b"), p("c")] }, { maxBlocks: 2, maxChars: 100 });
        assert.equal(many.issue?.code, "rich_text_too_long");

        const hard = writerOutput({ type: "doc", content: [p("a")] }, { maxBlocks: 9999, maxChars: 999_999 });
        assert.equal(hard.issue, null);
    });

    it("drops what has no place in the model (images, code, underline, scripted links)", () => {
        const out = writerOutput(
            {
                type: "doc",
                content: [
                    { type: "image", attrs: { src: "x" } },
                    {
                        type: "paragraph",
                        content: [
                            {
                                type: "text",
                                text: "u",
                                marks: [{ type: "underline" }, { type: "textStyle", attrs: { color: "red" } }],
                            },
                            { type: "text", text: "x", marks: [{ type: "link", attrs: { href: "javascript:alert(1)" } }] },
                        ],
                    },
                ],
            },
            rule,
        );
        assert.equal(out.issue, null);
        assert.deepEqual(out.doc, { v: 1, blocks: [{ t: "p", runs: [{ text: "ux" }] }] });
    });

    it("counts words with the ZWNJ inside a word", () => {
        const counts = richCounts({
            v: 1,
            blocks: [{ t: "p", runs: [{ text: "می\u200Cخواهم دو کتاب\u200C بخرم" }] }, { t: "hr" }],
        });
        assert.deepEqual(counts, { chars: 22, words: 4, blocks: 2 });
    });

    it("reads and writes one language of the stored value", () => {
        const fa: RichDoc = { v: 1, blocks: [{ t: "h2", text: "x" }] };
        assert.equal(ownDoc({ fa }, "en"), null);
        assert.deepEqual(ownDoc({ fa }, "fa"), fa);
        assert.deepEqual(withLocaleDoc({ fa }, "en", fa), { fa, en: fa });
        assert.equal(withLocaleDoc({ fa }, "fa", null), null);
        assert.deepEqual(withLocaleDoc(null, "en", fa), { en: fa });
    });

    it("compares JSON whatever the key order", () => {
        assert.ok(sameJson({ v: 1, blocks: [{ t: "h2", text: "a" }] }, { blocks: [{ text: "a", t: "h2" }], v: 1 }));
        assert.ok(!sameJson({ a: [1] }, { a: [1, 2] }));
    });

    it("filters slash-menu choices by label or alias", () => {
        const label = (choice: string) => ({ h2: "تیتر", ul: "فهرست" })[choice] ?? choice;
        assert.deepEqual(filterChoices("", label).length, 7);
        assert.deepEqual(filterChoices("تیت", label), ["h2"]);
        assert.deepEqual(filterChoices("list", label), ["ul"]);
        assert.deepEqual(filterChoices("h", label), ["h2", "h3", "hr"]);
    });
});
