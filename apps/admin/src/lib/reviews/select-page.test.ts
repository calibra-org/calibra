import { describe, expect, it } from "vitest";

import { type ReviewListEnvelope, type SelectReviewsPageOptions, selectReviewsPage } from "./select-page";

type WireReview = ReviewListEnvelope["data"][number];

function wire(id: number, overrides: Partial<WireReview> = {}): WireReview {
    return {
        id,
        product_id: 10,
        reviewer_name: `Reviewer ${id}`,
        reviewer_email: `r${id}@example.com`,
        rating: 4,
        body: `Body ${id}`,
        status: "approved",
        verified: false,
        created_at: `2026-01-0${id}T00:00:00.000Z`,
        reply: null,
        ...overrides,
    } as WireReview;
}

const BASE: SelectReviewsPageOptions = {
    products: undefined,
    tab: "any",
    search: undefined,
    sortSpec: undefined,
    page: 2,
    limit: 5,
};

describe("selectReviewsPage", () => {
    it("hides trashed rows on the All tab only", () => {
        const payload = { data: [wire(1), wire(2, { status: "trash" })] };
        expect(selectReviewsPage(payload, BASE).data.map((r) => r.id)).toEqual([1]);
        expect(selectReviewsPage(payload, { ...BASE, tab: "trash" }).data.map((r) => r.id)).toEqual([1, 2]);
    });

    it("filters by a trimmed, case-insensitive search term across reviewer, email and body", () => {
        const payload = { data: [wire(1, { reviewer_name: "Sara" }), wire(2, { body: "great SOUND" }), wire(3)] };
        expect(selectReviewsPage(payload, { ...BASE, search: "  sara " }).data.map((r) => r.id)).toEqual([1]);
        expect(selectReviewsPage(payload, { ...BASE, search: "sound" }).data.map((r) => r.id)).toEqual([2]);
        expect(selectReviewsPage(payload, { ...BASE, search: "r3@example" }).data.map((r) => r.id)).toEqual([3]);
    });

    it("sorts by the spec, descending with a leading dash", () => {
        const payload = { data: [wire(1, { rating: 2 }), wire(2, { rating: 5 }), wire(3, { rating: 3 })] };
        expect(selectReviewsPage(payload, { ...BASE, sortSpec: "rating" }).data.map((r) => r.id)).toEqual([1, 3, 2]);
        expect(selectReviewsPage(payload, { ...BASE, sortSpec: "-rating" }).data.map((r) => r.id)).toEqual([2, 3, 1]);
    });

    it("keeps the server meta, else synthesises one from page/limit and the filtered count", () => {
        const meta = { page: 3, limit: 25, total: 90, lastPage: 4 };
        expect(selectReviewsPage({ data: [wire(1)], meta }, BASE).meta).toEqual(meta);
        expect(selectReviewsPage({ data: [wire(1), wire(2, { status: "trash" })] }, BASE).meta).toEqual({
            page: 2,
            limit: 5,
            total: 1,
            lastPage: 1,
        });
    });

    it("joins product names from the lookup", () => {
        const products = new Map([[10, { name: { fa: "محصول", en: "Product" }, slug: { fa: "p", en: "p" } }]]);
        expect(selectReviewsPage({ data: [wire(1)] }, { ...BASE, products }).data[0]?.productName.en).toBe("Product");
    });

    it("reads the product each row embeds, ahead of the lookup", () => {
        const products = new Map([[10, { name: { fa: "قدیمی", en: "Old" }, slug: { fa: "o", en: "o" } }]]);
        const row = wire(1, {
            product: {
                id: 10,
                translations: [
                    { locale: "fa", name: "گوشی", slug: "گوشی" },
                    { locale: "en", name: "Phone", slug: "phone" },
                ],
                image_url: "https://cdn.example/t.webp",
            },
        });
        const [view] = selectReviewsPage({ data: [row] }, { ...BASE, products }).data;
        expect(view?.productName).toEqual({ fa: "گوشی", en: "Phone" });
        expect(view?.productSlug).toEqual({ fa: "گوشی", en: "phone" });
        expect(view?.productImage).toBe("https://cdn.example/t.webp");
    });
});
