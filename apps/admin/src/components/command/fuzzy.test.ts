import { fold, match, rank, terms } from "@calibra/shared/fuzzy";
import { describe, expect, it } from "vitest";

const titles = (items: { item: { title: string } }[]) => items.map((r) => r.item.title);

describe("fold", () => {
    it("folds Arabic letter forms, digits, ZWNJ and case, keeping source indices", () => {
        const folded = fold("كيك‌ها ۱۲ ABC");
        expect(folded.text).toBe("کیک ها 12 abc");
        expect(folded.from).toHaveLength(folded.text.length);
        expect(folded.from[4]).toBe(4);
    });

    it("drops combining marks and tatweel, mapping back to the original character", () => {
        const folded = fold("كـتابٌ");
        expect(folded.text).toBe("کتاب");
        expect(folded.from).toEqual([0, 2, 3, 4]);
    });
});

describe("terms", () => {
    it("splits a query into folded words", () => {
        expect(terms("  New   Product ")).toEqual(["new", "product"]);
    });
});

describe("match", () => {
    it("marks the matched characters in the title", () => {
        expect(match({ title: "New product" }, ["np"])?.marks).toEqual([0, 4]);
    });

    it("returns null when any query word misses", () => {
        expect(match({ title: "Orders" }, ["ord", "zzz"])).toBeNull();
    });

    it("matches an alternative name without marking the title", () => {
        const found = match({ title: "محصولات", alt: ["Products"] }, ["prod"]);
        expect(found).not.toBeNull();
        expect(found?.marks).toEqual([]);
    });

    it("matches Persian typed with Arabic keyboard letters", () => {
        expect(match({ title: "مشتری‌ها" }, terms("مشتري"))).not.toBeNull();
    });

    it("scores a whole-title prefix above a scattered subsequence", () => {
        const prefix = match({ title: "Coupons" }, ["co"])?.score ?? 0;
        const scattered = match({ title: "Recent orders" }, ["co"])?.score ?? 0;
        expect(prefix).toBeGreaterThan(scattered);
    });
});

describe("rank", () => {
    const items = [{ title: "Analytics: coupons" }, { title: "Coupons" }, { title: "Customers" }, { title: "Categories" }];

    it("orders best matches first and drops misses", () => {
        expect(titles(rank(items, "coup"))).toEqual(["Coupons", "Analytics: coupons"]);
    });

    it("prefers word starts and runs over scattered letters", () => {
        expect(titles(rank(items, "cu"))[0]).toBe("Customers");
    });

    it("drops letters scattered across unrelated words", () => {
        expect(titles(rank([{ title: "Dashboard" }, { title: "New order" }], "ord"))).toEqual(["New order"]);
    });

    it("keeps input order for an empty query", () => {
        expect(titles(rank(items, ""))).toEqual(items.map((i) => i.title));
    });

    it("lets usage boost reorder matches but never revive a miss", () => {
        const boosted = rank(items, "c", (item) => (item.title === "Categories" ? 0.99 : 0));
        expect(titles(boosted)[0]).toBe("Categories");
        expect(titles(rank(items, "zz", () => 0.99))).toEqual([]);
    });
});
