import { describe, expect, it } from "vitest";

import type { PostDocument } from "./model";
import { postCollectionIds, postLinks, postMediaIds, postProductIds, postProductMentions } from "./refs";
import { samplePostDocument } from "./sample";
import { postHeadingAnchor, postHeadings } from "./toc";
import { walkPost } from "./walk";

describe("references", () => {
    const doc = samplePostDocument({ media: [101, 102, 101], products: [201, 202, 201], collection: 301 });

    it("lists media, products and collections, distinct and in order", () => {
        expect(postMediaIds(doc)).toEqual([101, 102]);
        expect(postProductIds(doc)).toEqual([201, 202]);
        expect(postCollectionIds(doc)).toEqual([301]);
    });

    it("lists every product the reader meets, links included, once and in document order", () => {
        const mentions: PostDocument = {
            type: "doc",
            content: [
                {
                    type: "paragraph",
                    content: [
                        { type: "text", text: "a", marks: [{ type: "link", attrs: { link: { v: 1, kind: "product", id: 5 } } }] },
                        {
                            type: "text",
                            text: "b",
                            marks: [{ type: "link", attrs: { link: { v: 1, kind: "category", id: 6 } } }],
                        },
                    ],
                },
                { type: "productCard", attrs: { product_id: 3, layout: "horizontal" } },
                { type: "productGrid", attrs: { source: "manual", product_ids: [5, 4], columns: 3 } },
                { type: "productGrid", attrs: { source: "collection", collection_id: 9, columns: 3 } },
            ],
        } as unknown as PostDocument;
        expect(postProductMentions(mentions)).toEqual([5, 3, 4]);
        expect(postProductMentions(doc)).toEqual([201, 202]);
        expect(postProductMentions(null)).toEqual([]);
    });

    it("lists each link target once (text links and buttons)", () => {
        expect(postLinks(doc)).toEqual([
            { v: 1, kind: "product", id: 201 },
            { v: 1, kind: "url", href: "https://example.com/" },
        ]);
    });

    it("tolerates missing or malformed documents", () => {
        expect(postMediaIds(null)).toEqual([]);
        expect(postLinks({ type: "doc", content: [null, 5, { type: "paragraph" }] } as unknown as PostDocument)).toEqual([]);
        const seen: string[] = [];
        walkPost({ type: "doc" } as unknown as PostDocument, (node) => seen.push(node.type));
        expect(seen).toEqual([]);
    });
});

describe("postHeadings", () => {
    it("indexes non-empty H2 and H3 across both levels, skipping H4", () => {
        const doc: PostDocument = {
            type: "doc",
            content: [
                { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "یک" }] },
                { type: "paragraph" },
                { type: "heading", attrs: { level: 4 }, content: [{ type: "text", text: "four" }] },
                {
                    type: "heading",
                    attrs: { level: 3 },
                    content: [{ type: "text", text: " دو " }, { type: "hardBreak" }, { type: "text", text: "و" }],
                },
                { type: "heading", attrs: { level: 2 } },
                { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "سه" }] },
            ],
        };
        expect(postHeadings(doc)).toEqual([
            { level: 2, text: "یک", index: 0, block: 0 },
            { level: 3, text: "دو و", index: 1, block: 3 },
            { level: 2, text: "سه", index: 2, block: 5 },
        ]);
        expect(postHeadingAnchor(2)).toBe("h-2");
    });
});
