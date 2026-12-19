import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { rankOrdinal } from "./ordinal";

describe("rankOrdinal", () => {
    test("reads the first ten ranks as Persian words, then digits with «م»", () => {
        assert.equal(rankOrdinal(1, "fa"), "اول");
        assert.equal(rankOrdinal(3, "fa"), "سوم");
        assert.equal(rankOrdinal(10, "fa"), "دهم");
        assert.equal(rankOrdinal(11, "fa"), "۱۱ام");
    });

    test("is the plain number in English", () => {
        assert.equal(rankOrdinal(2, "en"), "2");
    });
});
