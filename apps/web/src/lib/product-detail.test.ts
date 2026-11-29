import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { deepestCategory, groupSpecRows } from "#/lib/product-detail";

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
