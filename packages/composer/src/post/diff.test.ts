import { describe, expect, it } from "vitest";

import { diffPostBlocks, samePostDocument } from "./diff";
import type { PostBlock, PostDocument } from "./model";

function p(text: string): PostBlock {
    return { type: "paragraph", content: [{ type: "text", text }] };
}

function h(text: string): PostBlock {
    return { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text }] };
}

function docOf(...content: PostBlock[]): PostDocument {
    return { type: "doc", content };
}

function kinds(before: PostDocument, after: PostDocument): string[] {
    return diffPostBlocks(before, after).map((entry) => entry.kind);
}

describe("diffPostBlocks", () => {
    it("marks identical documents same", () => {
        expect(kinds(docOf(p("a"), p("b")), docOf(p("a"), p("b")))).toEqual(["same", "same"]);
    });

    it("finds insertions and removals", () => {
        expect(kinds(docOf(p("a"), p("c")), docOf(p("a"), p("b"), p("c")))).toEqual(["same", "added", "same"]);
        expect(kinds(docOf(p("a"), p("b"), p("c")), docOf(p("a"), p("c")))).toEqual(["same", "removed", "same"]);
    });

    it("pairs an edited block of the same type as changed", () => {
        const diff = diffPostBlocks(docOf(p("a"), p("b"), p("c")), docOf(p("a"), p("B"), p("c")));
        expect(diff.map((entry) => entry.kind)).toEqual(["same", "changed", "same"]);
        expect(diff[1]).toEqual({ kind: "changed", before: p("b"), after: p("B"), beforeIndex: 1, afterIndex: 1 });
    });

    it("does not pair blocks of different types", () => {
        expect(kinds(docOf(p("a"), p("b")), docOf(p("a"), h("b")))).toEqual(["same", "removed", "added"]);
    });

    it("handles moves and empty sides", () => {
        expect(kinds(docOf(p("a"), p("b")), docOf(p("b"), p("a")))).toEqual(["added", "same", "removed"]);
        expect(kinds(docOf(), docOf(p("a")))).toEqual(["added"]);
        expect(diffPostBlocks(null, docOf())).toEqual([]);
    });

    it("compares by canonical content, not key order", () => {
        const a: PostBlock = { type: "image", attrs: { media_id: 1, alt: "", size: "full", align: "center" } };
        const b = { attrs: { align: "center", size: "full", alt: "", media_id: 1 }, type: "image" } as PostBlock;
        expect(kinds(docOf(a), docOf(b))).toEqual(["same"]);
        expect(samePostDocument(docOf(a), docOf(b))).toBe(true);
        expect(samePostDocument(docOf(a), docOf(p("x")))).toBe(false);
    });

    it("stays fast at the block cap", () => {
        const many = Array.from({ length: 600 }, (_, index) => p(`block ${index}`));
        const edited = many.map((block, index) => (index % 50 === 0 ? p(`edited ${index}`) : block));
        const diff = diffPostBlocks(docOf(...many), docOf(...edited));
        expect(diff.filter((entry) => entry.kind === "changed")).toHaveLength(12);
        expect(diff.filter((entry) => entry.kind === "same")).toHaveLength(588);
    });
});
