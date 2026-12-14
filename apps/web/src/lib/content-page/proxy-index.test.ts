import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";

import { createIndexCache, INDEX_MAX_SHOPS, jsonBytes } from "./proxy-index";

const KEY = "__raaytiTestIndex";

/** An index whose `sizeOf` is its `bytes` field. */
type Sized = { bytes: number };

const sized = createIndexCache<Sized>(KEY, "test", { maxBytes: 100, sizeOf: (index) => index.bytes });
const counted = createIndexCache<Sized>(`${KEY}Count`, "test");

describe("index cache bounds", () => {
    beforeEach(() => {
        sized.clear();
        counted.clear();
    });

    test("drops the least recently used shops once the byte budget is passed", () => {
        sized.remember("a", { bytes: 40 }, 0);
        sized.remember("b", { bytes: 40 }, 0);
        assert.ok(sized.cached("a", 0), "a read makes a the most recently used");
        sized.remember("c", { bytes: 40 }, 0);
        assert.equal(sized.cached("b", 0), undefined);
        assert.ok(sized.cached("a", 0));
        assert.ok(sized.cached("c", 0));
    });

    test("keeps the newest index even when it alone is over budget", () => {
        sized.remember("a", { bytes: 10 }, 0);
        sized.remember("huge", { bytes: 500 }, 0);
        assert.equal(sized.cached("a", 0), undefined);
        assert.ok(sized.cached("huge", 0));
    });

    test("a re-remembered shop counts its new size only", () => {
        sized.remember("a", { bytes: 60 }, 0);
        sized.remember("a", { bytes: 20 }, 0);
        sized.remember("b", { bytes: 70 }, 0);
        assert.ok(sized.cached("a", 0));
        assert.ok(sized.cached("b", 0));
    });

    test("without a budget only the shop count binds", () => {
        for (let i = 0; i <= INDEX_MAX_SHOPS; i += 1) counted.remember(`s${i}`, { bytes: 1e9 }, 0);
        assert.equal(counted.cached("s0", 0), undefined);
        assert.ok(counted.cached(`s${INDEX_MAX_SHOPS}`, 0));
        assert.ok(counted.cached("s1", 0));
    });

    test("jsonBytes measures UTF-8", () => {
        assert.equal(jsonBytes({ a: "b" }), 9);
        assert.equal(jsonBytes("ب"), 4);
    });
});
