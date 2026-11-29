import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { safeNext } from "#/lib/safe-next";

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
