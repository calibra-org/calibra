import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { nextFromSearch, safeNext } from "#/lib/safe-next";

describe("safeNext", () => {
    it("keeps same-site paths", () => {
        assert.equal(safeNext("/checkout"), "/checkout");
        assert.equal(safeNext(["/account/orders", "/x"]), "/account/orders");
    });

    it("refuses anything that could leave the site", () => {
        for (const raw of ["https://evil.test", "//evil.test", "/\\evil.test", "javascript:alert(1)", "", undefined]) {
            assert.equal(safeNext(raw), "/account", String(raw));
        }
    });
});

describe("nextFromSearch", () => {
    it("reads and decodes `next` from a query string", () => {
        assert.equal(nextFromSearch("?next=%2Faccount%2Forders%3Ftab%3Ddelivered"), "/account/orders?tab=delivered");
        assert.equal(nextFromSearch("next=/checkout&x=1"), "/checkout");
    });

    it("falls back without one, and refuses an off-site destination", () => {
        assert.equal(nextFromSearch(""), "/account");
        assert.equal(nextFromSearch("?next=https%3A%2F%2Fevil.test"), "/account");
        assert.equal(nextFromSearch("?next=%2F%2Fevil.test", "/"), "/");
    });
});
