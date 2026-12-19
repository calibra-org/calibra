import { describe, expect, it } from "vitest";

import type { PostDocument } from "./model";
import { postPicks } from "./picks";

const card = (product_id: number, note?: string, layout: "horizontal" | "compact" = "horizontal") => ({
    type: "productCard" as const,
    attrs: { product_id, layout, ...(note === undefined ? {} : { note }) },
});

describe("postPicks", () => {
    it("lists top-level product cards with a note, in document order, with their block index", () => {
        const doc = {
            type: "doc",
            content: [
                { type: "paragraph", content: [{ type: "text", text: "intro" }] },
                card(7, "  بهترین برای بیشتر خریداران  "),
                card(8),
                card(9, "ارزان‌ترین انتخاب درست", "compact"),
            ],
        } as unknown as PostDocument;
        expect(postPicks(doc)).toEqual([
            { productId: 7, note: "بهترین برای بیشتر خریداران", layout: "horizontal", block: 1 },
            { productId: 9, note: "ارزان‌ترین انتخاب درست", layout: "compact", block: 3 },
        ]);
    });

    it("skips blank notes, keeps repeated products as separate picks", () => {
        const doc = { type: "doc", content: [card(1, "   "), card(2, "a"), card(2, "b")] } as unknown as PostDocument;
        expect(postPicks(doc).map((pick) => [pick.productId, pick.note])).toEqual([
            [2, "a"],
            [2, "b"],
        ]);
    });

    it("tolerates missing or malformed documents", () => {
        expect(postPicks(null)).toEqual([]);
        expect(postPicks({ type: "doc" } as unknown as PostDocument)).toEqual([]);
        const junk = {
            type: "doc",
            content: [null, 4, { type: "productCard" }, { type: "productCard", attrs: { product_id: "x", note: "n" } }],
        };
        expect(postPicks(junk as unknown as PostDocument)).toEqual([]);
    });
});
