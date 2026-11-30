import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { CategoryNode } from "#/templates/bazaar/lib/category-tree";
import { isCurrentPath, LEAF_CAP, menuLayout, rootForPath } from "#/templates/bazaar/lib/mega-menu";

let nextId = 1;
function node(name: string, children: CategoryNode[] = [], slug = name.toLowerCase()): CategoryNode {
    return { id: nextId++, name, href: `/category/${encodeURIComponent(slug)}`, image: null, icon: null, children };
}
function leaves(count: number, prefix = "leaf"): CategoryNode[] {
    return Array.from({ length: count }, (_, i) => node(`${prefix}-${i}`));
}

describe("menuLayout", () => {
    it("shows products for a root without sub-categories", () => {
        assert.deepEqual(menuLayout(node("Phones")), { kind: "products" });
    });

    it("tiles a root whose sub-categories are all leaves", () => {
        const kids = leaves(5);
        const layout = menuLayout(node("Consoles", kids));
        assert.equal(layout.kind, "tiles");
        assert.deepEqual(layout.kind === "tiles" ? layout.tiles : [], kids);
    });

    it("still tiles when only a small minority of sub-categories branch", () => {
        const mostlyLeaves = [node("Cleansers", leaves(1)), ...leaves(10, "care")];
        assert.equal(menuLayout(node("Skin care", mostlyLeaves)).kind, "tiles");
        const quarter = [node("Lipstick", leaves(3)), ...leaves(3, "lip")];
        assert.equal(menuLayout(node("Lips", quarter)).kind, "columns");
    });

    it("caps long level-3 lists and counts the rest", () => {
        const layout = menuLayout(node("Women", [node("Shoes", leaves(LEAF_CAP + 3)), node("Bags")]));
        assert.equal(layout.kind, "columns");
        if (layout.kind !== "columns") return;
        assert.equal(layout.sections[0]!.links.length, LEAF_CAP);
        assert.equal(layout.sections[0]!.hidden, 3);
        assert.equal(layout.sections[1]!.hidden, 0);
    });

    it("shows a single overflowing link instead of a '1 more' row", () => {
        const layout = menuLayout(node("Men", [node("Shirts", leaves(LEAF_CAP + 1))]));
        assert.equal(layout.kind === "columns" && layout.sections[0]!.links.length, LEAF_CAP + 1);
        assert.equal(layout.kind === "columns" && layout.sections[0]!.hidden, 0);
    });

    it("keeps a sparse root to two columns plus the best-seller aside", () => {
        const layout = menuLayout(node("Laptops", [node("By brand", leaves(4)), node("Gaming")]));
        assert.equal(layout.kind === "columns" && layout.columns, 2);
        assert.equal(layout.kind === "columns" && layout.aside, true);
    });

    it("never asks for more columns than sections", () => {
        const layout = menuLayout(node("Cameras", [node("Lenses", leaves(4))]));
        assert.equal(layout.kind === "columns" && layout.columns, 1);
    });

    it("gives a dense root all four columns and drops the aside", () => {
        const root = node(
            "Women",
            ["a", "b", "c", "d"].map((p) => node(p, leaves(12, p))),
        );
        const layout = menuLayout(root);
        assert.equal(layout.kind === "columns" && layout.columns, 4);
        assert.equal(layout.kind === "columns" && layout.aside, false);
    });
});

describe("rootForPath", () => {
    const deep = node("گوشی سامسونگ", [], "گوشی-سامسونگ");
    const phones = node("Phones", [node("Android", [deep])]);
    const laptops = node("Laptops");
    const tree = [laptops, phones];

    it("finds the root of a nested category page (percent-encoded slugs included)", () => {
        assert.equal(rootForPath(tree, "/category/گوشی-سامسونگ"), phones);
        assert.equal(rootForPath(tree, deep.href), phones);
    });

    it("matches the root itself and ignores a trailing slash", () => {
        assert.equal(rootForPath(tree, "/category/laptops/"), laptops);
    });

    it("returns null off category pages", () => {
        assert.equal(rootForPath(tree, "/"), null);
        assert.equal(rootForPath(tree, "/product/x"), null);
    });

    it("compares the current page loosely", () => {
        assert.equal(isCurrentPath(deep.href, "/category/گوشی-سامسونگ"), true);
        assert.equal(isCurrentPath("/category/a", "/category/b"), false);
        assert.equal(isCurrentPath("/category/%E0%A4%A", "/category/%E0%A4%A"), true);
    });
});
