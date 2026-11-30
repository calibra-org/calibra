import assert from "node:assert/strict";
import { test } from "node:test";

import { applyTextLimit } from "./text-limit";

test("lets the insert through while it fits", () => {
    assert.equal(applyTextLimit("abc", "de", 0, 10), "de");
});

test("cuts the insert at the limit, counting replaced characters as free", () => {
    assert.equal(applyTextLimit("abcdefgh", "xyz", 0, 10), "xy");
    assert.equal(applyTextLimit("abcdefghij", "xyz", 3, 10), "xyz");
    assert.equal(applyTextLimit("abcdefghij", "x", 0, 10), "");
});

test("counts Persian text with ZWNJ by code point and flattens newlines", () => {
    assert.equal(applyTextLimit("می‌روم", "ا", 0, 7), "ا");
    assert.equal(applyTextLimit("می‌روم", "اب", 0, 7), "ا");
    assert.equal(applyTextLimit("", "a\nb", 0, 10), "a b");
});
