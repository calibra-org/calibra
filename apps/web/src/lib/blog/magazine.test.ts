import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { arrangeShelves, leadPost, leadRow, shelfCategories, shelfPosts } from "./magazine";

const post = (id: number, pinned = false) => ({ id, pinned });
const posts = (n: number) => Array.from({ length: n }, (_, i) => post(i + 1));
const cat = (id: number, slug: string, name: string, count: number) => ({ id, slug, name, post_count: count });
describe("leadPost", () => {
    test("the pinned list wins, then a pinned post on the page, then the newest", () => {
        assert.equal(leadPost(posts(3), [post(9, true)])?.id, 9);
        assert.equal(leadPost([post(1), post(2, true)], [])?.id, 2);
        assert.equal(leadPost(posts(3), [])?.id, 1);
        assert.equal(leadPost([], []), null);
    });
});

describe("leadRow", () => {
    test("a full page: the lead, four beside it, the rest in order, shelves on", () => {
        const row = leadRow(posts(12), post(1));
        assert.deepEqual(
            row.aside.map((p) => p.id),
            [2, 3, 4, 5],
        );
        assert.deepEqual(
            row.rest.map((p) => p.id),
            [6, 7, 8, 9, 10, 11, 12],
        );
        assert.equal(row.shelves, true);
    });

    test("the lead is never repeated, wherever it sits", () => {
        const row = leadRow(posts(8), post(5, true));
        const ids = [...row.aside, ...row.rest].map((p) => p.id);
        assert.equal(ids.includes(5), false);
        assert.equal(ids.length, 7);
    });

    test("under six posts: no side list and no shelves", () => {
        const row = leadRow(posts(5), post(1));
        assert.deepEqual(row.aside, []);
        assert.equal(row.rest.length, 4);
        assert.equal(row.shelves, false);
        assert.deepEqual(leadRow(posts(1), post(1)).rest, []);
    });
});

describe("shelfCategories", () => {
    test("three or more posts, the most first, buying guides first, at most three", () => {
        const tree = [
            cat(1, "news", "اخبار", 9),
            cat(2, "how-to", "آموزش", 3),
            cat(3, "tiny", "کوچک", 2),
            cat(4, "guides", "راهنمای خرید", 4),
            cat(5, "compare", "مقایسه", 5),
        ];
        assert.deepEqual(
            shelfCategories(tree).map((c) => c.id),
            [4, 1, 5],
        );
        assert.deepEqual(
            shelfCategories([cat(7, "buying-guide", "Guides", 3), cat(8, "x", "X", 10)]).map((c) => c.id),
            [7, 8],
        );
    });
});

describe("shelfPosts", () => {
    test("drops posts already shown and needs a full shelf", () => {
        assert.deepEqual(
            shelfPosts(posts(6), new Set([1, 3]))?.map((p) => p.id),
            [2, 4, 5],
        );
        assert.equal(shelfPosts(posts(4), new Set([1, 2])), null);
    });
});

describe("arrangeShelves", () => {
    const shown = new Set([1, 2]);

    test("shelves take only posts the page does not show, and the grid stays whole and in order", () => {
        const { shelves, rest } = arrangeShelves({
            categories: ["guides", "how-to"],
            lists: [
                [post(3), post(10), post(11), post(12)],
                [post(11), post(13), post(14), post(15)],
            ],
            shown,
            rest: [post(3), post(4), post(5)],
        });
        assert.deepEqual(
            shelves.map((shelf) => [shelf.category, shelf.posts.map((p) => p.id)]),
            [
                ["guides", [10, 11, 12]],
                ["how-to", [13, 14, 15]],
            ],
        );
        assert.deepEqual(
            rest.map((p) => p.id),
            [3, 4, 5],
        );
    });

    test("a shelf that cannot fill with unseen posts is skipped and takes nothing", () => {
        const { shelves, rest } = arrangeShelves({
            categories: ["a", "b", "c"],
            lists: [[post(7), post(8), post(9)], [post(7), post(8), post(6), post(10)], null],
            shown,
            rest: [post(3), post(6)],
        });
        assert.deepEqual(
            shelves.map((shelf) => shelf.category),
            ["a"],
        );
        assert.deepEqual(
            rest.map((p) => p.id),
            [3, 6],
        );
    });

    test("a young blog whose posts all sit on page 1 gets no shelves", () => {
        const all = [post(3), post(4), post(5)];
        const result = arrangeShelves({ categories: ["a"], lists: [[post(3), post(4), post(5)]], shown, rest: all });
        assert.deepEqual(result.shelves, []);
        assert.deepEqual(result.rest, all);
    });
});
