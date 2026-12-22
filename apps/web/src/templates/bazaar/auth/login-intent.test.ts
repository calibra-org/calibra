import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { loginIntent } from "./login-intent";

describe("loginIntent", () => {
    it("reads what the shopper was doing from the destination", () => {
        assert.equal(loginIntent("/checkout"), "checkout");
        assert.equal(loginIntent("/checkout?step=payment"), "checkout");
        assert.equal(loginIntent("/account/lists"), "lists");
        assert.equal(loginIntent("/account"), "default");
        assert.equal(loginIntent("/product/checkout"), "default");
        assert.equal(loginIntent("/checkouts"), "default");
    });
});
