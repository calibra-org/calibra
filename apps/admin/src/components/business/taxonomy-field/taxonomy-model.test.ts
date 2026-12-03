import { describe, expect, it } from "vitest";

import {
    ancestorsOf,
    buildTaxonomyIndex,
    canCreate,
    chipKeyAction,
    findExact,
    pathLabel,
    pickerRows,
    resolveTokens,
    searchTaxonomy,
    splitTokens,
    subtreeIds,
    type TaxonomyNode,
    toggleId,
    treeRows,
    usageRows,
} from "./taxonomy-model";

const categories: TaxonomyNode[] = [
    { id: 1, name: "کامپیوتر", parentId: null, count: 40 },
    { id: 2, name: "شبکه", parentId: 1, count: 12 },
    { id: 3, name: "مودم - روتر 3G و 4G و 5G", parentId: 2, count: 9 },
    { id: 4, name: "لوازم جانبی لپ‌تاپ", parentId: 1, count: 30 },
    { id: 5, name: "کابل", parentId: 4, count: 3 },
    { id: 6, name: "کابل و رابط", parentId: null, count: 50 },
    { id: 7, name: "یتیم", parentId: 99, count: 0 },
];

const tags: TaxonomyNode[] = [
    { id: 10, name: "پرفروش", count: 4 },
    { id: 11, name: "تخفیف‌دار", count: 25 },
    { id: 12, name: "جدید", count: 25 },
    { id: 13, name: "کیف", count: 1 },
];

const tree = buildTaxonomyIndex(categories);
const flat = buildTaxonomyIndex(tags);

describe("buildTaxonomyIndex", () => {
    it("treats a missing parent as a root and flags the tree as hierarchical", () => {
        expect(tree.hierarchical).toBe(true);
        expect(flat.hierarchical).toBe(false);
        expect(tree.children.get(null)?.map((node) => node.id)).toEqual([1, 6, 7]);
    });

    it("keeps the first of duplicated ids", () => {
        const index = buildTaxonomyIndex([
            { id: 1, name: "a" },
            { id: 1, name: "b" },
        ]);
        expect(index.nodes).toHaveLength(1);
        expect(index.byId.get(1)?.name).toBe("a");
    });

    it("survives a parent cycle without looping", () => {
        const index = buildTaxonomyIndex([
            { id: 1, name: "a", parentId: 2 },
            { id: 2, name: "b", parentId: 1 },
        ]);
        expect(ancestorsOf(index, 1).map((node) => node.id)).toEqual([2]);
        expect(pathLabel(index, 1)).toBe("b › a");
    });
});

describe("paths", () => {
    it("names a term with its parents, root first", () => {
        expect(pathLabel(tree, 3)).toBe("کامپیوتر › شبکه › مودم - روتر 3G و 4G و 5G");
        expect(ancestorsOf(tree, 3).map((node) => node.id)).toEqual([1, 2]);
        expect(pathLabel(tree, 1)).toBe("کامپیوتر");
        expect(pathLabel(tree, 404)).toBe("");
    });

    it("collects a subtree for the parent picker's exclusions", () => {
        expect([...subtreeIds(tree, 1)].toSorted()).toEqual([1, 2, 3, 4, 5]);
        expect([...subtreeIds(tree, 5)]).toEqual([5]);
    });
});

describe("browse order", () => {
    it("lists the tree in pre-order with depth and ancestors", () => {
        const rows = treeRows(tree);
        expect(rows.map((row) => [row.node.id, row.depth])).toEqual([
            [1, 0],
            [2, 1],
            [3, 2],
            [4, 1],
            [5, 2],
            [6, 0],
            [7, 0],
        ]);
        expect(rows[2]?.ancestors).toEqual(["کامپیوتر", "شبکه"]);
    });

    it("drops excluded terms and everything under them", () => {
        expect(treeRows(tree, subtreeIds(tree, 2)).map((row) => row.node.id)).toEqual([1, 4, 5, 6, 7]);
    });

    it("ranks a flat taxonomy by usage, then by name", () => {
        expect(usageRows(flat).map((row) => row.node.id)).toEqual([11, 12, 10, 13]);
    });

    it("browses a tree as a tree and a flat list by usage when the query is empty", () => {
        expect(pickerRows(tree, "  ")[0]?.depth).toBe(0);
        expect(pickerRows(tree, "").map((row) => row.node.id)).toEqual(treeRows(tree).map((row) => row.node.id));
        expect(pickerRows(flat, "").map((row) => row.node.id)).toEqual([11, 12, 10, 13]);
    });
});

describe("searchTaxonomy", () => {
    it("folds Arabic letters and ZWNJ", () => {
        expect(searchTaxonomy(tree, "كامپيوتر")[0]?.node.id).toBe(1);
        expect(searchTaxonomy(flat, "تخفیفدار")[0]?.node.id).toBe(11);
        expect(searchTaxonomy(tree, "۵G").map((row) => row.node.id)).toContain(3);
    });

    it("ranks an exact name before a prefix before a path-only match", () => {
        const ids = searchTaxonomy(tree, "کابل").map((row) => row.node.id);
        expect(ids[0]).toBe(5);
        expect(ids[1]).toBe(6);
    });

    it("matches a term through its parents and marks it as a hit with its path", () => {
        const rows = searchTaxonomy(tree, "کابل لپ");
        expect(rows[0]?.node.id).toBe(5);
        expect(rows[0]?.hit).toBe(true);
        expect(rows[0]?.ancestors).toEqual(["کامپیوتر", "لوازم جانبی لپ‌تاپ"]);
    });

    it("breaks ties by usage", () => {
        expect(searchTaxonomy(flat, "ج")[0]?.node.id).toBe(12);
    });

    it("returns nothing for gibberish or an empty query, and skips excluded ids", () => {
        expect(searchTaxonomy(tree, "zzzz")).toEqual([]);
        expect(searchTaxonomy(tree, " ")).toEqual([]);
        expect(searchTaxonomy(tree, "کابل", new Set([5])).map((row) => row.node.id)).not.toContain(5);
    });
});

describe("create and free entry", () => {
    it("offers create only when no term has the folded name", () => {
        expect(canCreate(flat, "جديد")).toBe(false);
        expect(canCreate(flat, "جدیدتر")).toBe(true);
        expect(canCreate(flat, "   ")).toBe(false);
        expect(findExact(flat, " پرفروش ")?.id).toBe(10);
    });

    it("splits a pasted list on Latin and Persian commas, semicolons and lines, without duplicates", () => {
        expect(splitTokens("قرمز، آبی,  سبز ;\nقرمز,,  ")).toEqual(["قرمز", "آبی", "سبز"]);
        expect(splitTokens("كيف,کیف")).toEqual(["كيف"]);
        expect(splitTokens("")).toEqual([]);
    });

    it("resolves tokens to existing ids (once, not already chosen) and names to create", () => {
        expect(resolveTokens(flat, ["پرفروش", "جدید", "نو", "پرفروش"], [12])).toEqual({ add: [10], create: ["نو"] });
    });

    it("toggles an id in place", () => {
        expect(toggleId([1, 2, 3], 2)).toEqual([1, 3]);
        expect(toggleId([1, 3], 2)).toEqual([1, 3, 2]);
    });
});

describe("chipKeyAction", () => {
    it.each([
        ["ArrowLeft", "rtl", 1, { type: "focus", index: 2 }],
        ["ArrowRight", "rtl", 1, { type: "focus", index: 0 }],
        ["ArrowRight", "ltr", 1, { type: "focus", index: 2 }],
        ["ArrowLeft", "ltr", 0, { type: "none" }],
        ["ArrowLeft", "rtl", 3, { type: "none" }],
        ["Home", "rtl", 2, { type: "focus", index: 0 }],
        ["End", "rtl", 0, { type: "focus", index: 3 }],
        ["Backspace", "rtl", 2, { type: "remove", index: 2, focus: 1 }],
        ["Backspace", "rtl", 0, { type: "remove", index: 0, focus: 0 }],
        ["Delete", "ltr", 2, { type: "remove", index: 2, focus: 2 }],
        ["a", "ltr", 2, { type: "none" }],
    ] as const)("%s (%s) on chip %i", (key, dir, index, expected) => {
        expect(chipKeyAction(key, index, 4, dir)).toEqual(expected);
    });

    it("ignores an out-of-range chip", () => {
        expect(chipKeyAction("Delete", 4, 4, "rtl")).toEqual({ type: "none" });
        expect(chipKeyAction("Delete", 0, 0, "rtl")).toEqual({ type: "none" });
    });
});
