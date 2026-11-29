import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { previewSpecGroups, sharePercent, splitFeature, starFills } from "#/templates/bazaar/lib/pdp";

describe("previewSpecGroups", () => {
    const groups = [
        { title: "General", rows: ["a", "b", "c"] },
        { title: "Screen", rows: ["d", "e"] },
        { title: null, rows: ["f"] },
    ];

    it("keeps the first rows across groups and drops groups left empty", () => {
        assert.deepEqual(previewSpecGroups(groups, 4), [
            { title: "General", rows: ["a", "b", "c"] },
            { title: "Screen", rows: ["d"] },
        ]);
    });

    it("returns everything when the limit is larger", () => {
        assert.deepEqual(previewSpecGroups(groups, 50), groups);
    });

    it("returns nothing for a zero limit", () => {
        assert.deepEqual(previewSpecGroups(groups, 0), []);
    });
});

describe("starFills", () => {
    it("fills whole and partial stars", () => {
        assert.deepEqual(
            starFills(3.4).map((v) => Math.round(v * 10) / 10),
            [1, 1, 1, 0.4, 0],
        );
    });

    it("clamps out-of-range and non-finite values", () => {
        assert.deepEqual(starFills(7), [1, 1, 1, 1, 1]);
        assert.deepEqual(starFills(-1), [0, 0, 0, 0, 0]);
        assert.deepEqual(starFills(Number.NaN), [0, 0, 0, 0, 0]);
    });
});

describe("sharePercent", () => {
    it("is a rounded percentage, 0 without a total", () => {
        assert.equal(sharePercent(1, 3), 33);
        assert.equal(sharePercent(5, 0), 0);
        assert.equal(sharePercent(9, 4), 100);
    });
});

describe("splitFeature", () => {
    it("splits on the first colon", () => {
        assert.deepEqual(splitFeature("Screen: AMOLED: 120Hz"), { label: "Screen", value: "AMOLED: 120Hz" });
    });

    it("keeps text without a usable colon whole", () => {
        assert.deepEqual(splitFeature("Water resistant"), { label: null, value: "Water resistant" });
        assert.deepEqual(splitFeature(": odd"), { label: null, value: ": odd" });
        assert.deepEqual(splitFeature("Trailing:"), { label: null, value: "Trailing:" });
    });
});
