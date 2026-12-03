import { describe, expect, it } from "vitest";

import {
    activeFilterCount,
    DEFAULT_PICKER_FILTERS,
    hasVersions,
    highlightParts,
    highlightRanges,
    MAX_PICKER_RECENTS,
    pickerQuery,
    pushPickerRecent,
    readPickerRecents,
    toggleId,
    toPickerProduct,
} from "./product-picker";

function memoryStorage(initial?: string) {
    const store = new Map<string, string>();
    if (initial !== undefined) store.set("raayti.admin.product-picker.recents", initial);
    return {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => void store.set(key, value),
    };
}

const marked = (text: string, query: string) =>
    highlightParts(text, highlightRanges(text, query))
        .map((part) => (part.hit ? `[${part.text}]` : part.text))
        .join("");

describe("highlightRanges", () => {
    it("marks every query word where it appears", () => {
        expect(marked("دسته بازی پلی استیشن 5", "پلی 5")).toBe("دسته بازی [پلی] استیشن [5]");
    });

    it("folds Arabic letters, Persian digits and case like the search does", () => {
        expect(marked("دسته پلی استیشن ۵ مدل DualSense", "پلي استيشن 5 dualsense")).toBe(
            "دسته [پلی] [استیشن] [۵] مدل [DualSense]",
        );
        expect(marked("کیف", "كيف")).toBe("[کیف]");
    });

    it("maps across a ZWNJ inside the original text", () => {
        expect(marked("میلی‌متری", "میلیمتری")).toBe("[میلی‌متری]");
    });

    it("merges overlapping words and ignores an empty query", () => {
        expect(highlightRanges("samsung", "sam samsung")).toEqual([[0, 7]]);
        expect(highlightRanges("samsung", "  ")).toEqual([]);
        expect(marked("DK-4033272", "4033")).toBe("DK-[4033]272");
    });
});

describe("pickerQuery", () => {
    it("sends only what is set", () => {
        expect(pickerQuery("  ", DEFAULT_PICKER_FILTERS, 1)).toEqual({ page: 1, limit: 20 });
        expect(pickerQuery(" پلی ", { status: "publish", inStock: true, categoryId: 7 }, 3)).toEqual({
            page: 3,
            limit: 20,
            q: "پلی",
            status: "publish",
            in_stock: true,
            category: 7,
        });
    });

    it("counts active filters", () => {
        expect(activeFilterCount(DEFAULT_PICKER_FILTERS)).toBe(0);
        expect(activeFilterCount({ status: "publish", inStock: true, categoryId: null })).toBe(2);
    });
});

describe("recents", () => {
    it("keeps the newest first, unique, capped", () => {
        const storage = memoryStorage();
        for (let id = 1; id <= MAX_PICKER_RECENTS + 2; id += 1) pushPickerRecent(storage, id);
        pushPickerRecent(storage, 5);
        const recents = readPickerRecents(storage);
        expect(recents[0]).toBe(5);
        expect(recents).toHaveLength(MAX_PICKER_RECENTS);
        expect(new Set(recents).size).toBe(recents.length);
    });

    it("drops anything unreadable", () => {
        expect(readPickerRecents(memoryStorage("not json"))).toEqual([]);
        expect(readPickerRecents(memoryStorage('{"a":1}'))).toEqual([]);
        expect(readPickerRecents(memoryStorage('[3, "x", -1, 4.5, 9]'))).toEqual([3, 9]);
        expect(readPickerRecents(null)).toEqual([]);
    });
});

describe("rows", () => {
    const row = {
        id: 12,
        type: "variable",
        status: "publish",
        deleted: false,
        name: "گوشی",
        name_secondary: "Phone",
        sku: "PH-1",
        gtin: null,
        thumbnail_url: null,
        regular_price: 100,
        sale_price: null,
        price: 90,
        price_max: 120,
        stock_status: "on_backorder",
        stock_quantity: null,
        variation_count: 2,
        brand: null,
        category: null,
        match: "variation",
        matched_variation: { id: 3, sku: "PH-1-B" },
    } as const;

    it("adapts the wire row and knows when versions can be picked", () => {
        const product = toPickerProduct(row as never);
        expect(product).toMatchObject({
            id: 12,
            nameSecondary: "Phone",
            stock: "on_backorder",
            priceMax: 120,
            match: "variation",
        });
        expect(hasVersions(product)).toBe(true);
        expect(hasVersions({ ...product, variationCount: 0 })).toBe(false);
        expect(hasVersions({ ...product, type: "simple" })).toBe(false);
    });

    it("toggles ids keeping order", () => {
        expect(toggleId([1, 2, 3], 2)).toEqual([1, 3]);
        expect(toggleId([1, 3], 2)).toEqual([1, 3, 2]);
    });
});
