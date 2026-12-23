import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { type CheckoutGapInput, checkoutGaps, recoveryFor, refusesWholeCart } from "#/lib/checkout-flow";

const READY: CheckoutGapInput = {
    scope: "all",
    addressIncomplete: false,
    emailInvalid: false,
    needsShipping: true,
    hasRate: true,
    slotRequired: true,
    slotSelected: true,
    hasMethod: true,
};

describe("checkoutGaps", () => {
    it("is empty when everything is chosen", () => {
        assert.deepEqual(checkoutGaps(READY), []);
    });

    it("stops at a bad address before judging anything else", () => {
        assert.deepEqual(checkoutGaps({ ...READY, addressIncomplete: true, hasRate: false, hasMethod: false }), ["address"]);
    });

    it("asks for a rate before a slot, and a slot only once a rate is chosen", () => {
        assert.deepEqual(checkoutGaps({ ...READY, hasRate: false, slotSelected: false }), ["shipping"]);
        assert.deepEqual(checkoutGaps({ ...READY, slotSelected: false }), ["slot"]);
        assert.deepEqual(checkoutGaps({ ...READY, slotRequired: false, slotSelected: false }), []);
    });

    it("skips shipping for orders that need none", () => {
        assert.deepEqual(checkoutGaps({ ...READY, needsShipping: false, hasRate: false, slotSelected: false }), []);
    });

    it("checks payment only for the whole order, and lists gaps in page order", () => {
        const open = { ...READY, emailInvalid: true, hasRate: false, hasMethod: false };
        assert.deepEqual(checkoutGaps({ ...open, scope: "delivery" }), ["email", "shipping"]);
        assert.deepEqual(checkoutGaps(open), ["email", "shipping", "payment"]);
    });
});

describe("recoveryFor", () => {
    it("maps refusal codes to what the page reloads", () => {
        assert.equal(recoveryFor("E_DELIVERY_SLOT_UNAVAILABLE"), "reload-slots");
        assert.equal(recoveryFor("E_DELIVERY_SLOT_REQUIRED"), "reload-slots");
        assert.equal(recoveryFor("E_PRICE_CHANGED"), "reload-cart");
        assert.equal(recoveryFor("E_OUT_OF_STOCK"), "reload-cart");
        assert.equal(recoveryFor("E_INSUFFICIENT_STOCK"), "reload-cart");
        assert.equal(recoveryFor("E_PAYMENT_GATEWAY"), null);
        assert.equal(recoveryFor(null), null);
    });
});

describe("refusesWholeCart", () => {
    const samples = [{ id: 1 }, { id: 2 }];

    it("is true only when no line would be left", () => {
        assert.equal(refusesWholeCart(samples, [{ product_id: 1 }, { product_id: 2 }, { product_id: 2 }]), true);
        assert.equal(refusesWholeCart(samples, [{ product_id: 1 }, { product_id: 9 }]), false);
    });

    it("is false when the refusal names nothing or the cart is empty", () => {
        assert.equal(refusesWholeCart(undefined, [{ product_id: 1 }]), false);
        assert.equal(refusesWholeCart([], [{ product_id: 1 }]), false);
        assert.equal(refusesWholeCart(samples, []), false);
    });
});
