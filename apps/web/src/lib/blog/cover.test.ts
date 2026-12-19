import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { coverRatio } from "./cover";

describe("coverRatio", () => {
    test("keeps a ratio between 16:9 and 21:9", () => {
        assert.equal(coverRatio(2000, 1000), 2);
    });

    test("clamps taller pictures to 16:9 and panoramas to 21:9", () => {
        assert.equal(coverRatio(1000, 1000), 16 / 9);
        assert.equal(coverRatio(800, 1200), 16 / 9);
        assert.equal(coverRatio(4000, 1000), 21 / 9);
    });

    test("falls back to 16:9 without a usable size", () => {
        assert.equal(coverRatio(null, 900), 16 / 9);
        assert.equal(coverRatio(1600, 0), 16 / 9);
    });
});
