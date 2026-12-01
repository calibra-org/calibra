import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { isProxyMarked, proxyMark } from "./proxy-mark";

describe("proxy mark (security review finding 10)", () => {
    it("is stable within the process and long enough to be unguessable", () => {
        const mark = proxyMark();
        assert.equal(proxyMark(), mark);
        assert.match(mark, /^[0-9a-f]{64}$/);
    });

    it("accepts only the exact mark: a browser-sent tenant header without it is not trusted", () => {
        const mark = proxyMark();
        assert.equal(isProxyMarked(mark), true);
        assert.equal(isProxyMarked(null), false);
        assert.equal(isProxyMarked(undefined), false);
        assert.equal(isProxyMarked(""), false);
        assert.equal(isProxyMarked("1"), false);
        assert.equal(isProxyMarked(`${mark.slice(0, -1)}${mark.endsWith("0") ? "1" : "0"}`), false);
        assert.equal(isProxyMarked(`${mark}0`), false);
    });
});
