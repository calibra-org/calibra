import assert from "node:assert/strict";
import { test } from "node:test";

import { type CategoryNode, searchCategories } from "#/templates/bazaar/lib/category-tree";

function node(id: number, name: string, children: CategoryNode[] = []): CategoryNode {
    return { id, name, href: `/category/${id}`, image: null, icon: null, children };
}

const tree = [node(1, "موبایل", [node(2, "گوشی هوشمند"), node(3, "قاب گوشی")]), node(4, "لپ تاپ", [node(5, "کیف لپ تاپ")])];

test("searchCategories puts the server's matches first, then local matches, without duplicates", () => {
    const rows = searchCategories(tree, [5, 2], "گوشی", 3);
    assert.deepEqual(
        rows.map((n) => n.id),
        [5, 2, 3],
    );
});

test("searchCategories skips server ids missing from the tree and caps the list", () => {
    assert.deepEqual(
        searchCategories(tree, [99, 4], "x", 3).map((n) => n.id),
        [4],
    );
    assert.deepEqual(
        searchCategories(tree, [1, 2, 3, 4], "", 2).map((n) => n.id),
        [1, 2],
    );
});

test("searchCategories falls back to the tree alone when the server found nothing", () => {
    assert.deepEqual(
        searchCategories(tree, [], "لپ", 3).map((n) => n.id),
        [4, 5],
    );
});
