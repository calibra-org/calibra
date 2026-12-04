import { describe, expect, it } from "vitest";

import {
    evidencePasses,
    exclusionsOf,
    exclusionsPatch,
    headlineIn,
    priceBandState,
    sameExclusions,
    sameIds,
    shownLine,
    statusTone,
} from "./recs-controls-lib";

const GATES = { co_view_people: 3, co_cart_people: 3, co_buy_buyers: 2, significance: 10.83, also_viewed_min: 4 };

describe("recommendation controls (pure)", () => {
    it("summarizes a category's price band: off, the merchant's own threshold, or the median", () => {
        expect(priceBandState({ threshold: 5_000_000, enabled: false })).toBe("off");
        expect(priceBandState({ threshold: 5_000_000, enabled: true })).toBe("custom");
        expect(priceBandState({ threshold: null, enabled: true })).toBe("default");
        expect(priceBandState(undefined)).toBe("default");
    });

    it("compares id lists as sets, so a reorder or a duplicate never writes", () => {
        expect(sameIds([1, 2, 3], [3, 1, 2])).toBe(true);
        expect(sameIds([1, 1, 2], [2, 1])).toBe(true);
        expect(sameIds([1, 2], [1, 2, 4])).toBe(false);
        const a = { products: [1], categories: [5, 6], brands: [] };
        expect(sameExclusions(a, { products: [1], categories: [6, 5], brands: [] })).toBe(true);
        expect(sameExclusions(a, { ...a, brands: [9] })).toBe(false);
    });

    it("reads the API's lists and writes them back deduplicated", () => {
        expect(exclusionsOf(undefined)).toEqual({ products: [], categories: [], brands: [] });
        expect(exclusionsPatch({ products: [2, 2, 1], categories: [], brands: [7] })).toEqual({
            excluded_product_ids: [2, 1],
            excluded_category_ids: [],
            excluded_brand_ids: [7],
        });
    });

    it("words what a list's slot shows: itself, the fallback, another list or nothing", () => {
        expect(shownLine({ kind: "similar", shown: { kind: "similar", source: "list" } })).toEqual({ kind: "same" });
        expect(shownLine({ kind: "similar", shown: { kind: "similar", source: "fallback" } })).toEqual({ kind: "fallback" });
        expect(shownLine({ kind: "also_viewed", shown: { kind: "similar", source: "list" } })).toEqual({
            kind: "other",
            list: "similar",
        });
        expect(shownLine({ kind: "goes_with", shown: null })).toEqual({ kind: "hidden" });
    });

    it("checks a pair's people against its own relation's gate; picks and content have none", () => {
        const evidence = { co_view: 3, co_cart: 2, co_buy: 1 };
        expect(evidencePasses({ source: "co_view", evidence }, GATES)).toBe(true);
        expect(evidencePasses({ source: "co_cart", evidence }, GATES)).toBe(false);
        expect(evidencePasses({ source: "co_buy", evidence }, GATES)).toBe(false);
        expect(evidencePasses({ source: "picked", evidence }, GATES)).toBeNull();
        expect(evidencePasses({ source: "content", evidence }, GATES)).toBeNull();
    });

    it("tones statuses and reads one language of a headline", () => {
        expect(statusTone("shown")).toBe("shown");
        expect(statusTone("excluded_brand")).toBe("merchant");
        expect(statusTone("automatic_off")).toBe("merchant");
        expect(statusTone("not_showable")).toBe("muted");
        expect(headlineIn({ fa: "آماده برای ورزش" }, "fa")).toBe("آماده برای ورزش");
        expect(headlineIn({ fa: "آماده برای ورزش" }, "en")).toBe("");
    });
});
