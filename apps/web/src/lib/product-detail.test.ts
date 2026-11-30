import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { deepestCategory, groupSpecRows, reviewStats, sortReviews } from "#/lib/product-detail";

const tree = [
    { id: 1, parent_id: null },
    { id: 2, parent_id: 1 },
    { id: 3, parent_id: 2 },
    { id: 9, parent_id: null },
];

describe("deepestCategory", () => {
    it("picks the most specific linked category whatever the link order", () => {
        const linked = [{ id: 1 }, { id: 3 }, { id: 2 }];
        assert.equal(deepestCategory(linked, tree)?.id, 3);
        assert.equal(deepestCategory([...linked].reverse(), tree)?.id, 3);
    });

    it("keeps the first link when the categories are unrelated or unknown", () => {
        assert.equal(deepestCategory([{ id: 9 }, { id: 1 }], tree)?.id, 9);
        assert.equal(deepestCategory([{ id: 77 }], tree)?.id, 77);
        assert.equal(deepestCategory([], tree), undefined);
    });
});

describe("groupSpecRows", () => {
    it("groups rows in first-appearance order and puts ungrouped rows last under the fallback title", () => {
        const groups = groupSpecRows(
            [
                { label: "Size", value: "6.1", group: "Display" },
                { label: "Brand", value: "Acme" },
                { label: "Chip", value: "A18", group: "Processor" },
                { label: "Panel", value: "OLED", group: "Display" },
            ],
            "Other",
        );
        assert.deepEqual(
            groups.map((g) => [g.title, g.rows.map((r) => r.label)]),
            [
                ["Display", ["Size", "Panel"]],
                ["Processor", ["Chip"]],
                ["Other", ["Brand"]],
            ],
        );
    });

    it("stays one untitled flat table when nothing is grouped", () => {
        const groups = groupSpecRows([{ label: "Brand", value: "Acme", group: null }], "Other");
        assert.deepEqual(groups, [{ title: null, rows: [{ label: "Brand", value: "Acme", group: null }] }]);
    });
});

describe("reviewStats", () => {
    it("is empty without reviews", () => {
        assert.deepEqual(reviewStats([]), { count: 0, average: null, distribution: [0, 0, 0, 0, 0], withProsCons: 0 });
    });

    it("averages to one decimal and buckets per star (5 first)", () => {
        const stats = reviewStats([{ rating: 5, pros: ["fast"] }, { rating: 4 }, { rating: 4, cons: ["loud"] }, { rating: 9 }]);
        assert.equal(stats.average, 4.5);
        assert.deepEqual(stats.distribution, [2, 2, 0, 0, 0]);
        assert.equal(stats.withProsCons, 2);
    });
});

describe("sortReviews", () => {
    const list = [
        { id: 1, rating: 3, created_at: "2026-01-02T00:00:00Z", likes_count: 5 },
        { id: 2, rating: 5, created_at: "2026-01-01T00:00:00Z", likes_count: 0 },
        { id: 3, rating: 5, created_at: "2026-01-03T00:00:00Z", likes_count: 1 },
    ];

    it("sorts newest first without touching the input", () => {
        assert.deepEqual(
            sortReviews(list, "newest").map((r) => r.id),
            [3, 1, 2],
        );
        assert.deepEqual(
            list.map((r) => r.id),
            [1, 2, 3],
        );
    });

    it("sorts by rating with newest breaking ties", () => {
        assert.deepEqual(
            sortReviews(list, "highest").map((r) => r.id),
            [3, 2, 1],
        );
        assert.deepEqual(
            sortReviews(list, "lowest").map((r) => r.id),
            [1, 3, 2],
        );
    });

    it("sorts by likes", () => {
        assert.deepEqual(
            sortReviews(list, "helpful").map((r) => r.id),
            [1, 3, 2],
        );
    });
});
