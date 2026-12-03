import { describe, expect, it } from "vitest";

import type { AdminOrder } from "#/lib/types";

import { emptyItemsDraft, type ItemsDraft, itemsDraftChanges, itemsEstimate, itemsOperations } from "./items-draft";

const order = {
    lineItems: [
        { id: 1, quantity: 2, unitPrice: 1000, total: 2000 },
        { id: 2, quantity: 1, unitPrice: 500, total: 500 },
    ],
    feeLines: [{ id: 5, total: 100 }],
    shippingLines: [{ id: 9, total: 300 }],
    couponLines: [{ id: 3, code: "OFF10", discount: 250 }],
    grandTotal: 2650,
    taxTotal: 0,
} as unknown as AdminOrder;

function draft(patch: Partial<ItemsDraft>): ItemsDraft {
    return { ...emptyItemsDraft(), ...patch };
}

describe("items draft", () => {
    it("an untouched draft changes nothing and writes nothing", () => {
        expect(itemsDraftChanges(order, emptyItemsDraft())).toBe(0);
        expect(itemsOperations(order, emptyItemsDraft())).toEqual([]);
        expect(itemsEstimate(order, emptyItemsDraft())).toMatchObject({ total: 2650, delta: 0 });
    });

    it("an edit back to the saved values is not a change", () => {
        const back = draft({ lines: { 1: { quantity: 2, price: 1000 } } });
        expect(itemsDraftChanges(order, back)).toBe(0);
        expect(itemsOperations(order, back)).toEqual([]);
    });

    it("estimates the new total from every change", () => {
        const next = draft({
            lines: { 1: { quantity: 3, price: 1000 } },
            removedLines: [2],
            added: [
                {
                    key: "a",
                    productId: 7,
                    variationId: null,
                    name: "x",
                    variantLabel: null,
                    sku: null,
                    imageUrl: null,
                    quantity: 1,
                    price: 400,
                    priceEdited: true,
                },
            ],
            fees: [{ key: "f", title: "Gift wrap", amount: 50 }],
            removedFees: [5],
            shipping: null,
            removedCoupons: ["OFF10"],
        });
        expect(itemsEstimate(order, next)).toMatchObject({
            itemsTotal: 3400,
            shippingTotal: 0,
            feesTotal: 50,
            discountTotal: 0,
            total: 3450,
            delta: 800,
        });
        expect(itemsDraftChanges(order, next)).toBe(7);
    });

    it("orders the writes: coupons and lines off, lines changed, added, fees, shipping, new coupons last", () => {
        const next = draft({
            lines: { 1: { quantity: 3, price: 1000 }, 2: { quantity: 1, price: 450 } },
            removedLines: [2],
            added: [
                {
                    key: "a",
                    productId: 7,
                    variationId: 70,
                    name: "x",
                    variantLabel: null,
                    sku: null,
                    imageUrl: null,
                    quantity: 2,
                    price: 400,
                    priceEdited: true,
                },
            ],
            fees: [{ key: "f", title: "Gift wrap", amount: 50 }],
            removedFees: [5],
            shipping: { methodCode: "chapar", title: "چاپار", total: 200 },
            coupons: ["NEW5"],
            removedCoupons: ["OFF10"],
        });
        expect(itemsOperations(order, next)).toEqual([
            { kind: "removeCoupon", code: "OFF10" },
            { kind: "removeLine", lineId: 2 },
            { kind: "updateLine", lineId: 1, quantity: 3, price: null },
            { kind: "addLine", productId: 7, variationId: 70, quantity: 2, price: 400 },
            { kind: "removeFee", feeId: 5 },
            { kind: "addFee", title: "Gift wrap", amount: 50 },
            { kind: "updateShipping", lineId: 9, methodCode: "chapar", title: "چاپار", total: 200 },
            { kind: "applyCoupon", code: "NEW5" },
        ]);
    });

    it("removing shipping deletes every shipping line; adding it to an order without one creates it", () => {
        expect(itemsOperations(order, draft({ shipping: null }))).toEqual([{ kind: "removeShipping", lineId: 9 }]);
        const bare = { ...order, shippingLines: [] } as unknown as AdminOrder;
        expect(itemsOperations(bare, draft({ shipping: { methodCode: "tipax", title: "تیپاکس", total: 10 } }))).toEqual([
            { kind: "addShipping", methodCode: "tipax", title: "تیپاکس", total: 10 },
        ]);
    });
});
