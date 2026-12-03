import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";

import { buildFilterChips } from "./empty-filters";

const FACETS = [
    {
        paramKey: "stock",
        label: "Stock",
        options: [
            { value: "in", label: "In stock" },
            { value: "out", label: "Out of stock" },
        ],
    },
];
const TOGGLES = [
    { paramKey: "fav", label: "Favourites" },
    { paramKey: "sale", label: "On sale" },
];

describe("buildFilterChips", () => {
    it("names search, each selected facet option and each active toggle, in that order", () => {
        const chips = buildFilterChips({
            q: "lamp",
            onQChange: () => undefined,
            facets: FACETS,
            facetValues: { stock: ["out", "in"] },
            toggles: TOGGLES,
            toggleValues: { fav: false, sale: true },
        });
        expect(chips.map((chip) => chip.key)).toEqual(["q", "stock:out", "stock:in", "toggle:sale"]);
        expect(chips[0].label).toEqual(createElement("bdi", null, "“lamp”"));
        expect(chips[3].label).toBe("On sale");
    });

    it("removes exactly the one filter its chip names", () => {
        const onQChange = vi.fn();
        const onFacetValuesChange = vi.fn();
        const onToggleChange = vi.fn();
        const chips = buildFilterChips({
            q: "lamp",
            onQChange,
            facets: FACETS,
            facetValues: { stock: ["out", "in"] },
            onFacetValuesChange,
            toggles: TOGGLES,
            toggleValues: { sale: true },
            onToggleChange,
        });
        chips[0].onRemove();
        chips[1].onRemove();
        chips[3].onRemove();
        expect(onQChange).toHaveBeenCalledWith("");
        expect(onFacetValuesChange).toHaveBeenCalledWith("stock", ["in"]);
        expect(onToggleChange).toHaveBeenCalledWith("sale", false);
    });

    it("skips search without a setter and falls back to the raw value for an unknown option", () => {
        const chips = buildFilterChips({ q: "lamp", facets: FACETS, facetValues: { stock: ["gone"] } });
        expect(chips.map((chip) => chip.key)).toEqual(["stock:gone"]);
    });

    it("is empty with nothing active", () => {
        expect(buildFilterChips({ q: "", facets: FACETS, facetValues: {}, toggles: TOGGLES, toggleValues: {} })).toEqual([]);
    });
});
