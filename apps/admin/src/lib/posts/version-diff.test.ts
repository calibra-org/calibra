import { describe, expect, it } from "vitest";

import { diffRows, diffTally, SUMMARY_MAX_CHARS, summarizeBlock, wordDelta } from "./version-diff";

const p = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] });

describe("summarizeBlock", () => {
    it.each([
        [p("  سلام   دنیا "), { kind: "paragraph", text: "سلام دنیا" }],
        [
            { type: "heading", attrs: { level: 3 }, content: [{ type: "text", text: "تیتر" }] },
            { kind: "heading", level: 3, text: "تیتر" },
        ],
        [
            {
                type: "bulletList",
                content: [
                    { type: "listItem", content: [p("یک")] },
                    { type: "listItem", content: [p("دو")] },
                ],
            },
            { kind: "list", text: "یک دو" },
        ],
        [
            { type: "image", attrs: { media_id: 1, alt: "کفش", caption: "" } },
            { kind: "image", text: "کفش" },
        ],
        [
            { type: "image", attrs: { media_id: 1, alt: "کفش", caption: "زیرنویس" } },
            { kind: "image", text: "زیرنویس" },
        ],
        [
            { type: "gallery", attrs: { items: [{}, {}, {}] } },
            { kind: "gallery", text: "", count: 3 },
        ],
        [
            { type: "productGrid", attrs: { source: "manual", product_ids: [1, 2], title: "" } },
            { kind: "productGrid", text: "", count: 2 },
        ],
        [
            { type: "productGrid", attrs: { source: "collection", collection_id: 4 } },
            { kind: "productGrid", text: "" },
        ],
        [
            { type: "button", attrs: { label: "خرید" } },
            { kind: "button", text: "خرید" },
        ],
        [{ type: "horizontalRule" }, { kind: "horizontalRule", text: "" }],
        [
            { type: "callout", attrs: { tone: "tip", title: "نکته" }, content: [p("متن")] },
            { kind: "callout", text: "نکته متن" },
        ],
        [{ type: "details" }, { kind: "other", text: "" }],
    ])("%j", (block, expected) => {
        expect(summarizeBlock(block)).toEqual(expected);
    });

    it("cuts a long text with an ellipsis", () => {
        const summary = summarizeBlock(p("ا".repeat(SUMMARY_MAX_CHARS + 20)));
        expect(Array.from(summary.text)).toHaveLength(SUMMARY_MAX_CHARS);
        expect(summary.text.endsWith("…")).toBe(true);
    });

    it("tolerates a missing block", () => {
        expect(summarizeBlock(undefined)).toEqual({ kind: "other", text: "" });
    });
});

describe("diffRows", () => {
    it("collapses runs of unchanged blocks and keeps the changes in order", () => {
        const rows = diffRows([
            { kind: "same", before: p("a"), after: p("a") },
            { kind: "same", before: p("b"), after: p("b") },
            { kind: "changed", before: p("c"), after: p("c2") },
            { kind: "removed", before: p("d") },
            { kind: "same", before: p("e"), after: p("e") },
            { kind: "added", after: p("f") },
        ]);
        expect(rows).toEqual([
            { kind: "same", count: 2 },
            { kind: "changed", before: { kind: "paragraph", text: "c" }, after: { kind: "paragraph", text: "c2" } },
            { kind: "removed", block: { kind: "paragraph", text: "d" } },
            { kind: "same", count: 1 },
            { kind: "added", block: { kind: "paragraph", text: "f" } },
        ]);
    });

    it("is empty for an empty diff", () => {
        expect(diffRows([])).toEqual([]);
    });
});

describe("diffTally / wordDelta", () => {
    it("counts the kinds of change", () => {
        expect(
            diffTally([{ kind: "same" }, { kind: "added" }, { kind: "added" }, { kind: "removed" }, { kind: "changed" }]),
        ).toEqual({ added: 2, removed: 1, changed: 1 });
    });

    it("is the word difference, or null for the first version", () => {
        expect(wordDelta(120, 100)).toBe(20);
        expect(wordDelta(80, 100)).toBe(-20);
        expect(wordDelta(80, null)).toBeNull();
    });
});
