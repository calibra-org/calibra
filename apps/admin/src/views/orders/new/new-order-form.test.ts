import { describe, expect, it } from "vitest";

import {
    EMPTY_ADDRESS,
    type NewOrderLine,
    type NewOrderState,
    newOrderBlocker,
    newOrderBody,
    newOrderEstimate,
    newOrderFollowUps,
} from "./new-order-form";

const LINE: NewOrderLine = {
    key: "a",
    productId: 873,
    variationId: null,
    hasVariations: false,
    quantity: 2,
    label: "Phone",
    unitPriceMinor: 1_000_000,
};

function state(overrides: Partial<NewOrderState> = {}): NewOrderState {
    return {
        customerId: 7,
        guest: false,
        contact: { first_name: "Sara", last_name: "Karimi", phone: "09121234567", email: "sara@example.test" },
        lines: [LINE],
        shipping: { ...EMPTY_ADDRESS, address_line_1: "Vali-Asr 1", city: "Tehran" },
        billingDiffers: false,
        billing: { ...EMPTY_ADDRESS },
        paymentGatewayId: 2,
        shippingMethodCode: null,
        shippingTotalMinor: 0,
        couponCode: "",
        customerNote: "",
        internalNote: "",
        ...overrides,
    };
}

describe("newOrderBlocker", () => {
    it("is clear for a complete order", () => {
        expect(newOrderBlocker(state())).toBeNull();
    });

    it("asks for items, versions, a customer, an address and a payment method, in reading order", () => {
        expect(newOrderBlocker(state({ lines: [] }))).toBe("noItems");
        expect(newOrderBlocker(state({ lines: [{ ...LINE, hasVariations: true }] }))).toBe("pickVersion");
        expect(newOrderBlocker(state({ customerId: null }))).toBe("noCustomer");
        expect(
            newOrderBlocker(
                state({ customerId: null, guest: true, contact: { first_name: "Ali", last_name: "", phone: "", email: "" } }),
            ),
        ).toBe("noCustomer");
        expect(newOrderBlocker(state({ shipping: { ...EMPTY_ADDRESS, city: "Tehran" } }))).toBe("noAddress");
        expect(newOrderBlocker(state({ paymentGatewayId: null }))).toBe("noPayment");
    });

    it("lets a guest with a name and phone through, the recipient defaulting to them", () => {
        const guest = state({
            customerId: null,
            guest: true,
            contact: { first_name: "Ali", last_name: "", phone: "0912", email: "" },
        });
        expect(newOrderBlocker(guest)).toBeNull();
    });

    it("needs only items and a payment method for a draft", () => {
        expect(newOrderBlocker(state({ customerId: null, shipping: { ...EMPTY_ADDRESS } }), "draft")).toBeNull();
        expect(newOrderBlocker(state({ lines: [] }), "draft")).toBe("noItems");
    });
});

describe("newOrderBody", () => {
    it("ships to the address, bills the same place with the contact's email, and sends the version", () => {
        const body = newOrderBody(state({ lines: [{ ...LINE, variationId: 981, hasVariations: true }], customerNote: " hi " }));
        expect(body.customer_id).toBe(7);
        expect(body.shipping_address?.first_name).toBe("Sara");
        expect(body.shipping_address?.email).toBeNull();
        expect(body.billing_address.email).toBe("sara@example.test");
        expect(body.billing_address.address_line_1).toBe("Vali-Asr 1");
        expect(body.lines).toEqual([{ product_id: 873, variation_id: 981, quantity: 2 }]);
        expect(body.customer_note).toBe("hi");
    });

    it("never sends the internal note to the customer and drops the customer id for a guest", () => {
        const body = newOrderBody(state({ guest: true, internalNote: "fragile" }));
        expect(body.customer_id).toBeNull();
        expect(JSON.stringify(body)).not.toContain("fragile");
    });

    it("uses the separate billing address when it differs", () => {
        const body = newOrderBody(
            state({ billingDiffers: true, billing: { ...EMPTY_ADDRESS, address_line_1: "Office", city: "Shiraz" } }),
        );
        expect(body.billing_address.city).toBe("Shiraz");
        expect(body.shipping_address?.city).toBe("Tehran");
    });
});

describe("newOrderEstimate / newOrderFollowUps", () => {
    it("sums items at their price and adds shipping only when a method is picked", () => {
        expect(newOrderEstimate(state({ shippingTotalMinor: 500_000 }))).toMatchObject({
            itemsMinor: 2_000_000,
            shippingMinor: 0,
            totalMinor: 2_000_000,
        });
        expect(newOrderEstimate(state({ shippingMethodCode: "tipax", shippingTotalMinor: 500_000 })).totalMinor).toBe(2_500_000);
        expect(newOrderEstimate(state({ lines: [{ ...LINE, unitPriceMinor: null }] })).complete).toBe(false);
    });

    it("runs shipping, coupon, recalculate, pending, then the internal note; a draft stops before pending", () => {
        const full = state({ shippingMethodCode: "tipax", couponCode: "OFF20", internalNote: "call first" });
        expect(newOrderFollowUps(full, "place")).toEqual(["shipping", "coupon", "recalculate", "pending", "note"]);
        expect(newOrderFollowUps(full, "draft")).toEqual(["shipping", "coupon", "recalculate", "note"]);
        expect(newOrderFollowUps(state(), "place")).toEqual(["pending"]);
    });
});
